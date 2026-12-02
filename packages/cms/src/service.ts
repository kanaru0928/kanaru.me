/**
 * ドメイン/サービス API（Go の article.Service / thumbnail.Service とハンドラーの処理に対応する）
 */
import { createHash } from "node:crypto";
import { ContentRepository } from "./content.ts";
import { CmsNotFoundError, CmsValidationError } from "./errors.ts";
import { type ArticleRecord, MetadataRepository } from "./metadata.ts";
import { ThumbnailRepository } from "./thumbnail.ts";
import type {
	ArticleDetail,
	ArticleMetadata,
	ArticleWithContentUrl,
	CmsConfig,
	CreateThumbnailUploadUrlInput,
	DeleteArticleInput,
	GetArticleInput,
	ListArticlesInput,
	ThumbnailUploadUrl,
	UpsertArticleInput,
	UpsertArticleOutput,
} from "./types.ts";
import {
	formatTimestamp,
	normalizeCreatedAt,
	validateContentPrefix,
	validateListArticles,
	validatePutArticle,
	validateSlug,
	validateTextContent,
} from "./validation.ts";

/** 本文の事前署名 URL の有効期限（秒） */
const contentUrlExpires = 5 * 60;

// CloudFront の /thumbnails/* と揃える
const thumbnailKeyPrefix = "thumbnails/";
const thumbnailExtensions = new Map([["image/webp", "webp"]]);

export interface Cms {
	/** 記事の一覧（更新日時順） */
	listArticles(input?: ListArticlesInput): Promise<ArticleMetadata[]>;
	/** 記事の詳細（本文を含む） */
	getArticle(input: GetArticleInput): Promise<ArticleDetail>;
	/** 記事のメタデータと、本文を取得する事前署名 URL */
	getArticleWithContentUrl(
		input: GetArticleInput,
	): Promise<ArticleWithContentUrl>;
	/** 記事が存在しない場合は作成し、存在する場合は全体を更新する */
	upsertArticle(input: UpsertArticleInput): Promise<UpsertArticleOutput>;
	/** 記事（本文の全バージョンとタグアイテムを含む）を削除する */
	deleteArticle(input: DeleteArticleInput): Promise<void>;
	createThumbnailUploadUrl(
		input: CreateThumbnailUploadUrlInput,
	): Promise<ThumbnailUploadUrl>;
}

function toMetadata(record: ArticleRecord): ArticleMetadata {
	return {
		slug: record.slug,
		title: record.title,
		source: record.source,
		status: record.status,
		pv: record.pv,
		createdAt: record.createdAt,
		updatedAt: record.updatedAt,
		tags: record.tags,
		thumbnailUrl: record.thumbnailUrl,
	};
}

function contentPrefix(slug: string): string {
	return `articles/${slug}/`;
}

/**
 * 設定（クライアント・テーブル・バケット）を受け取り、サービス API を作る。環境変数は読まない
 */
export function createCms(config: CmsConfig): Cms {
	const metadata = new MetadataRepository(config.dynamodb, config.tableName);
	const content = new ContentRepository(
		config.s3,
		config.contentBucket,
		config.contentPrefix,
	);
	const thumbnail = new ThumbnailRepository(config.s3, config.thumbnailBucket);

	/** 公開範囲を考慮して記事のメタデータを取得する */
	const getVisibleArticle = async ({
		slug,
		includeUnpublished = false,
	}: GetArticleInput): Promise<ArticleRecord> => {
		validateSlug(slug);
		const article = await metadata.getArticle(slug);
		// 非公開記事の存在を隠すため、記事が存在しない場合と同じエラーにする
		if (!includeUnpublished && article.status === "unpublished") {
			throw new CmsNotFoundError("Article", slug);
		}
		return article;
	};

	return {
		async listArticles({
			tag = "",
			status = "published",
			limit = 10,
			order = "desc",
		} = {}) {
			validateListArticles({ limit, status, order });
			const articles = await metadata.listArticles({
				tag,
				status,
				limit,
				order,
			});
			return articles.map(toMetadata);
		},

		async getArticle(input) {
			const article = await getVisibleArticle(input);
			return {
				...toMetadata(article),
				content: await content.getTextContent(article.contentKey),
			};
		},

		async getArticleWithContentUrl(input) {
			const article = await getVisibleArticle(input);
			return {
				...toMetadata(article),
				contentUrl: await content.presignGetTextContent(
					article.contentKey,
					contentUrlExpires,
				),
			};
		},

		async upsertArticle(input) {
			const contentHash = createHash("md5")
				.update(input.contentBody, "utf8")
				.digest("hex");
			const contentKey = `articles/${input.slug}/${contentHash}.md`;

			// 書き込み前に全ての入力を検証する
			validateTextContent(contentKey, input.contentBody);
			validatePutArticle({
				slug: input.slug,
				title: input.title,
				source: input.source,
				contentKey,
				status: input.status,
				tags: input.tags,
				thumbnailUrl: input.thumbnailUrl,
			});
			const createdAt =
				input.createdAt === undefined
					? undefined
					: normalizeCreatedAt(input.createdAt);

			await content.putTextContent(contentKey, input.contentBody);

			const created = await metadata.putArticle({
				slug: input.slug,
				title: input.title,
				source: input.source,
				contentKey,
				status: input.status,
				tags: input.tags,
				thumbnailUrl: input.thumbnailUrl,
				createdAt,
				now: formatTimestamp(new Date()),
			});

			// 作成日時や PV はリポジトリ側で決まるため、書き込み後に取得し直す
			const article = await metadata.getArticle(input.slug);
			return { created, article: toMetadata(article) };
		},

		async deleteArticle({ slug }) {
			// 削除前に全ての入力を検証する
			validateSlug(slug);
			const prefix = contentPrefix(slug);
			validateContentPrefix(prefix);

			// メタデータを先に消すと、本文の削除に失敗した場合に再実行しても 404 となり本文が残るため、本文から削除する
			await content.deleteContentsByPrefix(prefix);
			await metadata.deleteArticle(slug);
		},

		async createThumbnailUploadUrl({ contentType, md5 }) {
			const extension = thumbnailExtensions.get(contentType);
			if (extension === undefined) {
				throw new CmsValidationError(
					`unsupported content type: ${contentType}`,
				);
			}
			// Go の hex.DecodeString と同じく、大文字の 16 進数も受け付ける
			if (!/^[0-9a-fA-F]{32}$/.test(md5)) {
				throw new CmsValidationError("md5 must be a 32-character hex string");
			}
			const sum = Buffer.from(md5, "hex");
			const key = `${thumbnailKeyPrefix}${sum.toString("hex")}.${extension}`;

			const uploadUrl = await thumbnail.presignPutThumbnail({
				key,
				contentType,
				// S3 に本文と MD5 の一致を検証させ、キーと異なる画像のアップロードを拒否する
				contentMd5: sum.toString("base64"),
			});
			return { uploadUrl, url: `/${key}` };
		},
	};
}
