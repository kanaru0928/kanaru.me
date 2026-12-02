/**
 * フレームワーク非依存の操作層。生のパス・クエリ・本文を受け取り、HTTP レスポンス相当を返す
 *
 * - スキーマ（cms-schema）に反するリクエストは 400 `{ message }`
 * - ドメインの検証に反するリクエストは 422 `{ error }`、存在しない記事は 404 `{ error }`
 * - 認証は呼び出し側（API Gateway の JWT authorizer など）で完結させ、結果のみ `authenticated` で受け取る
 * - 想定外のエラーはそのまま投げる（呼び出し側で 500 にする）
 */
import { CmsNotFoundError, CmsValidationError } from "./errors.ts";
import type { Cms } from "./service.ts";
import type { ArticleStatus, SortOrder, UpsertArticleInput } from "./types.ts";
import { isArticleStatus, isSortOrder } from "./validation.ts";

export interface OperationResponse {
	status: number;
	/** JSON にシリアライズして返す本文 */
	body: unknown;
	headers: Record<string, string>;
}

export interface ListArticlesOperationInput {
	/** 認証済みかどうか。false の場合は非公開記事の一覧を拒否する */
	authenticated: boolean;
	/** クエリ文字列（tag / status / limit / order） */
	query: Record<string, string | undefined>;
}

export interface ReadArticleOperationInput {
	/** 認証済みかどうか。false の場合は非公開記事を存在しない記事として扱う */
	authenticated: boolean;
	/** パスの slug（URL デコード済み） */
	slug: string;
}

export interface UpsertArticleOperationInput {
	slug: string;
	/** リクエスト本文（JSON 文字列） */
	body: string | undefined;
}

export interface DeleteArticleOperationInput {
	slug: string;
}

export interface CreateThumbnailUploadUrlOperationInput {
	/** リクエスト本文（JSON 文字列） */
	body: string | undefined;
}

/** 認証付きの 5 操作（一覧と詳細は未認証でも呼べる） */
export interface CmsOperations {
	/** 成功時は 200 で ArticleMetadata[] */
	listArticles(input: ListArticlesOperationInput): Promise<OperationResponse>;
	/** 成功時は 200 で ArticleMetadata と本文の事前署名 URL（contentUrl） */
	readArticle(input: ReadArticleOperationInput): Promise<OperationResponse>;
	/** 作成時は 201、更新時は 200 で ArticleMetadata */
	upsertArticle(input: UpsertArticleOperationInput): Promise<OperationResponse>;
	/** 成功時は 200 で `{ message }` */
	deleteArticle(input: DeleteArticleOperationInput): Promise<OperationResponse>;
	/** 成功時は 200 で `{ uploadUrl, url }` */
	createThumbnailUploadUrl(
		input: CreateThumbnailUploadUrlOperationInput,
	): Promise<OperationResponse>;
}

const privateCacheControl = "private, no-store";
// 未認証の読み取りは公開記事のみを返すため、共有キャッシュに保存させる（Go と同じ）
const publicCacheControl =
	"public, max-age=0, s-maxage=30, stale-while-revalidate=60";

/** スキーマ違反（400） */
class SchemaError extends Error {}

function json(
	status: number,
	body: unknown,
	cacheControl = privateCacheControl,
): OperationResponse {
	return {
		status,
		body,
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": cacheControl,
		},
	};
}

/** 型付きのエラーをレスポンスに変換する。それ以外のエラーはそのまま投げる */
function toErrorResponse(error: unknown): OperationResponse {
	if (error instanceof SchemaError) {
		return json(400, { message: error.message });
	}
	if (error instanceof CmsValidationError) {
		return json(422, { error: error.message });
	}
	if (error instanceof CmsNotFoundError) {
		return json(404, { error: error.message });
	}
	throw error;
}

async function handle(
	operation: () => Promise<OperationResponse>,
): Promise<OperationResponse> {
	try {
		return await operation();
	} catch (error) {
		return toErrorResponse(error);
	}
}

/** スキーマの文字列長（コードポイント数） */
function characterLength(value: string): number {
	return [...value].length;
}

function parseJsonObject(
	body: string | undefined,
	schemaName: string,
): Record<string, unknown> {
	if (body === undefined || body === "") {
		throw new SchemaError("request body is required");
	}
	let parsed: unknown;
	try {
		parsed = JSON.parse(body);
	} catch {
		throw new SchemaError("request body is not valid JSON");
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new SchemaError(`request body must be ${schemaName} object`);
	}
	return parsed as Record<string, unknown>;
}

function requireString(
	body: Record<string, unknown>,
	field: string,
	{ minLength, maxLength }: { minLength?: number; maxLength?: number } = {},
): string {
	const value = body[field];
	if (value === undefined) {
		throw new SchemaError(`property "${field}" is missing`);
	}
	if (typeof value !== "string") {
		throw new SchemaError(`"${field}" must be a string`);
	}
	if (minLength !== undefined && characterLength(value) < minLength) {
		throw new SchemaError(
			`"${field}" must be at least ${minLength} characters`,
		);
	}
	if (maxLength !== undefined && characterLength(value) > maxLength) {
		throw new SchemaError(`"${field}" must be at most ${maxLength} characters`);
	}
	return value;
}

/** UpsertTextArticle（cms-schema）に createdAt（任意）を加えたもの */
function parseUpsertBody(
	slug: string,
	body: string | undefined,
): UpsertArticleInput {
	const parsed = parseJsonObject(body, "UpsertTextArticle");
	const title = requireString(parsed, "title", {
		minLength: 1,
		maxLength: 200,
	});
	const contentBody = requireString(parsed, "contentBody", { minLength: 1 });
	const source = requireString(parsed, "source", {
		minLength: 1,
		maxLength: 100,
	});
	const status = parsed.status;
	if (!isArticleStatus(status)) {
		throw new SchemaError(
			`"status" must be one of the allowed values ["published","unpublished"]`,
		);
	}
	const tags = parsed.tags;
	if (!Array.isArray(tags)) {
		throw new SchemaError(`"tags" must be an array`);
	}
	if (tags.length < 1) {
		throw new SchemaError(`"tags" must have at least 1 item`);
	}
	if (!tags.every((tag) => typeof tag === "string")) {
		throw new SchemaError(`"tags" must be an array of strings`);
	}
	const thumbnailUrl = requireString(parsed, "thumbnailUrl", {
		minLength: 1,
		maxLength: 2000,
	});
	const createdAt = parsed.createdAt;
	if (createdAt !== undefined && typeof createdAt !== "string") {
		throw new SchemaError(`"createdAt" must be a string`);
	}
	return {
		slug,
		title,
		contentBody,
		source,
		status,
		tags,
		thumbnailUrl,
		createdAt,
	};
}

interface ListQuery {
	tag: string;
	status: ArticleStatus | undefined;
	limit: number;
	order: SortOrder;
}

function parseListQuery(query: Record<string, string | undefined>): ListQuery {
	const { tag = "", status, limit, order } = query;
	if (status !== undefined && !isArticleStatus(status)) {
		throw new SchemaError(
			`parameter "status" must be one of the allowed values ["published","unpublished"]`,
		);
	}
	let parsedLimit = 10;
	if (limit !== undefined) {
		if (!/^[+-]?\d+$/.test(limit)) {
			throw new SchemaError(`parameter "limit" must be an integer`);
		}
		parsedLimit = Number(limit);
		if (parsedLimit < 1 || parsedLimit > 100) {
			throw new SchemaError(`parameter "limit" must be between 1 and 100`);
		}
	}
	if (order !== undefined && !isSortOrder(order)) {
		throw new SchemaError(
			`parameter "order" must be one of the allowed values ["asc","desc"]`,
		);
	}
	return { tag, status, limit: parsedLimit, order: order ?? "desc" };
}

function requireSlug(slug: string): void {
	if (slug.length < 1) {
		throw new SchemaError(`parameter "slug" must be at least 1 character`);
	}
}

/** サービス API を HTTP レスポンス相当の入出力で呼ぶ操作層を作る */
export function createOperations(cms: Cms): CmsOperations {
	return {
		listArticles: ({ authenticated, query }) =>
			handle(async () => {
				const { tag, status, limit, order } = parseListQuery(query);
				if (!authenticated && status === "unpublished") {
					return json(401, {
						error: "unauthorized to access unpublished articles",
					});
				}
				const articles = await cms.listArticles({
					tag,
					// 認証ありでも、status を指定しなければ公開記事のみ返す
					status: status ?? "published",
					limit,
					order,
				});
				return json(
					200,
					articles,
					authenticated ? privateCacheControl : publicCacheControl,
				);
			}),

		readArticle: ({ authenticated, slug }) =>
			handle(async () => {
				requireSlug(slug);
				const article = await cms.getArticleWithContentUrl({
					slug,
					includeUnpublished: authenticated,
				});
				return json(
					200,
					article,
					authenticated ? privateCacheControl : publicCacheControl,
				);
			}),

		upsertArticle: ({ slug, body }) =>
			handle(async () => {
				requireSlug(slug);
				const output = await cms.upsertArticle(parseUpsertBody(slug, body));
				return json(output.created ? 201 : 200, output.article);
			}),

		deleteArticle: ({ slug }) =>
			handle(async () => {
				requireSlug(slug);
				await cms.deleteArticle({ slug });
				return json(200, { message: "article deleted" });
			}),

		createThumbnailUploadUrl: ({ body }) =>
			handle(async () => {
				const parsed = parseJsonObject(body, "CreateThumbnailUploadUrl");
				const contentType = parsed.contentType;
				if (contentType === undefined) {
					throw new SchemaError(`property "contentType" is missing`);
				}
				if (contentType !== "image/webp") {
					throw new SchemaError(
						`"contentType" must be one of the allowed values ["image/webp"]`,
					);
				}
				const md5 = requireString(parsed, "md5");
				if (!/^[0-9a-f]{32}$/.test(md5)) {
					throw new SchemaError(
						`"md5" must match the regular expression "^[0-9a-f]{32}$"`,
					);
				}
				return json(
					200,
					await cms.createThumbnailUploadUrl({ contentType, md5 }),
				);
			}),
	};
}
