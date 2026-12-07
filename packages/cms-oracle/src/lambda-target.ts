/**
 * cms-api（functions/cms-api）の Lambda ハンドラーを API Gateway HTTP API（ペイロード形式 2.0）のイベントで直接呼ぶアダプタ
 *
 * cms-api は JWT authorizer を通った（認証済みの）リクエストのみを受けるため、未認証の一覧・詳細は操作層を直接呼ぶ
 */
import {
	type CmsApiHandler,
	createDeleteArticleHandler,
	createListArticlesHandler,
	createReadArticleHandler,
	createThumbnailUploadUrlHandler,
	createUpsertArticleHandler,
} from "../../../functions/cms-api/src/handlers.ts";
import type { Target, TargetFactory, TargetResponse } from "./target.ts";
import {
	createTsOperations,
	createTsTarget,
	embedContent,
} from "./ts-target.ts";

/** API Gateway HTTP API（ペイロード形式 2.0）のイベント */
type Event = Parameters<CmsApiHandler>[0];

interface Request {
	method: string;
	/** ルートのパス（例: /articles/{slug}） */
	route: string;
	slug?: string;
	query?: Record<string, string>;
	body?: unknown;
}

/** API Gateway と同じく、パスパラメーターとクエリ文字列はデコード済みの値を渡す */
function toEvent({ method, route, slug, query, body }: Request): Event {
	const rawPath =
		slug === undefined
			? route
			: route.replace("{slug}", encodeURIComponent(slug));
	const rawQueryString = new URLSearchParams(query).toString();
	return {
		version: "2.0",
		routeKey: `${method} ${route}`,
		rawPath,
		rawQueryString,
		headers: body === undefined ? {} : { "content-type": "application/json" },
		queryStringParameters: rawQueryString === "" ? undefined : { ...query },
		pathParameters: slug === undefined ? undefined : { slug },
		body: body === undefined ? undefined : JSON.stringify(body),
		isBase64Encoded: false,
		requestContext: {
			accountId: "000000000000",
			apiId: "cms-oracle",
			domainName: "cms-oracle.localhost",
			domainPrefix: "cms-oracle",
			http: {
				method,
				path: rawPath,
				protocol: "HTTP/1.1",
				sourceIp: "127.0.0.1",
				userAgent: "cms-oracle",
			},
			requestId: "cms-oracle",
			routeKey: `${method} ${route}`,
			stage: "$default",
			time: new Date().toISOString(),
			timeEpoch: Date.now(),
		},
	};
}

export const createLambdaTarget: TargetFactory = async (env) => {
	const operations = createTsOperations(env);
	// 未認証の操作は cms-api の対象外のため、TS 実装のアダプタで呼ぶ
	const unauthenticated = await createTsTarget(env);

	const handlers = {
		listArticles: createListArticlesHandler(operations),
		readArticle: createReadArticleHandler(operations),
		upsertArticle: createUpsertArticleHandler(operations),
		deleteArticle: createDeleteArticleHandler(operations),
		createThumbnailUploadUrl: createThumbnailUploadUrlHandler(operations),
	};

	const invoke = async (
		handler: CmsApiHandler,
		request: Request,
	): Promise<TargetResponse> => {
		const result = await handler(toEvent(request));
		return {
			status: result.statusCode ?? 200,
			body: result.body === undefined ? undefined : JSON.parse(result.body),
			cacheControl: result.headers?.["Cache-Control"]?.toString() ?? null,
		};
	};

	const target: Target = {
		listArticles: async ({ authenticated, query }) =>
			authenticated
				? invoke(handlers.listArticles, {
						method: "GET",
						route: "/articles",
						query,
					})
				: unauthenticated.listArticles({ authenticated, query }),
		readArticle: async ({ authenticated, slug }) =>
			authenticated
				? embedContent(
						await invoke(handlers.readArticle, {
							method: "GET",
							route: "/articles/{slug}",
							slug,
						}),
					)
				: unauthenticated.readArticle({ authenticated, slug }),
		upsertArticle: async ({ slug, body }) =>
			invoke(handlers.upsertArticle, {
				method: "PUT",
				route: "/articles/{slug}",
				slug,
				body,
			}),
		deleteArticle: async ({ slug }) =>
			invoke(handlers.deleteArticle, {
				method: "DELETE",
				route: "/articles/{slug}",
				slug,
			}),
		createThumbnailUploadUrl: async ({ body }) =>
			invoke(handlers.createThumbnailUploadUrl, {
				method: "POST",
				route: "/thumbnails/upload-url",
				body,
			}),
		close: async () => {
			await unauthenticated.close();
		},
	};
	return target;
};
