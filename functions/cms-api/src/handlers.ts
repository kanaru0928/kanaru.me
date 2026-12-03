/**
 * API Gateway HTTP API（ペイロード形式 2.0）のイベントを操作層の入出力に変換するハンドラー
 *
 * - 認証は API Gateway の JWT authorizer で完結するため、操作層は常に認証済み（authenticated: true）として呼ぶ
 * - パスパラメーターとクエリ文字列は API Gateway が URL デコードしてから渡すため、ここではデコードしない
 * - 想定外のエラーは詳細を返さず 500 にする
 */

import type { CmsOperations, OperationResponse } from "@kanaru0928/cms";
import type {
	APIGatewayProxyEventV2,
	APIGatewayProxyStructuredResultV2,
} from "aws-lambda";

export type CmsApiHandler = (
	event: APIGatewayProxyEventV2,
) => Promise<APIGatewayProxyStructuredResultV2>;

function toResult(
	response: OperationResponse,
): APIGatewayProxyStructuredResultV2 {
	return {
		statusCode: response.status,
		headers: response.headers,
		body: JSON.stringify(response.body),
	};
}

const internalServerError: APIGatewayProxyStructuredResultV2 = {
	statusCode: 500,
	headers: {
		"Content-Type": "application/json",
		"Cache-Control": "private, no-store",
	},
	body: JSON.stringify({ error: "internal server error" }),
};

function createHandler(
	operation: (event: APIGatewayProxyEventV2) => Promise<OperationResponse>,
): CmsApiHandler {
	return async (event) => {
		try {
			return toResult(await operation(event));
		} catch (error) {
			console.error(error);
			return internalServerError;
		}
	};
}

function slug(event: APIGatewayProxyEventV2): string {
	return event.pathParameters?.slug ?? "";
}

/** API Gateway はテキスト以外の本文を Base64 で渡すため、元の文字列に戻す */
function body(event: APIGatewayProxyEventV2): string | undefined {
	if (event.body === undefined || !event.isBase64Encoded) {
		return event.body;
	}
	return Buffer.from(event.body, "base64").toString("utf-8");
}

/** GET /articles */
export function createListArticlesHandler(
	operations: CmsOperations,
): CmsApiHandler {
	return createHandler((event) =>
		operations.listArticles({
			authenticated: true,
			query: event.queryStringParameters ?? {},
		}),
	);
}

/** GET /articles/{slug} */
export function createReadArticleHandler(
	operations: CmsOperations,
): CmsApiHandler {
	return createHandler((event) =>
		operations.readArticle({ authenticated: true, slug: slug(event) }),
	);
}

/** PUT /articles/{slug} */
export function createUpsertArticleHandler(
	operations: CmsOperations,
): CmsApiHandler {
	return createHandler((event) =>
		operations.upsertArticle({ slug: slug(event), body: body(event) }),
	);
}

/** DELETE /articles/{slug} */
export function createDeleteArticleHandler(
	operations: CmsOperations,
): CmsApiHandler {
	return createHandler((event) =>
		operations.deleteArticle({ slug: slug(event) }),
	);
}

/** POST /thumbnails/upload-url */
export function createThumbnailUploadUrlHandler(
	operations: CmsOperations,
): CmsApiHandler {
	return createHandler((event) =>
		operations.createThumbnailUploadUrl({ body: body(event) }),
	);
}
