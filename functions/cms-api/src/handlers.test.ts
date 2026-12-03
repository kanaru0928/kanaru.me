import type { CmsOperations, OperationResponse } from "@kanaru0928/cms";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { describe, expect, it, vi } from "vitest";
import {
	createDeleteArticleHandler,
	createListArticlesHandler,
	createReadArticleHandler,
	createThumbnailUploadUrlHandler,
	createUpsertArticleHandler,
} from "./handlers.ts";

const ok: OperationResponse = {
	status: 200,
	body: { message: "ok" },
	headers: {
		"Content-Type": "application/json",
		"Cache-Control": "private, no-store",
	},
};

function fakeOperations(response: () => Promise<OperationResponse>) {
	return {
		listArticles: vi.fn(response),
		readArticle: vi.fn(response),
		upsertArticle: vi.fn(response),
		deleteArticle: vi.fn(response),
		createThumbnailUploadUrl: vi.fn(response),
	} satisfies CmsOperations;
}

/** テストで使うフィールドのみを持つ API Gateway HTTP API（ペイロード形式 2.0）のイベント */
function event(
	fields: Partial<APIGatewayProxyEventV2>,
): APIGatewayProxyEventV2 {
	return {
		version: "2.0",
		routeKey: "$default",
		rawPath: "/",
		rawQueryString: "",
		headers: {},
		isBase64Encoded: false,
		...fields,
	} as APIGatewayProxyEventV2;
}

describe("handlers", () => {
	it("操作層のレスポンスを status / headers / JSON の本文に変換する", async () => {
		const operations = fakeOperations(async () => ({
			...ok,
			status: 201,
			body: { slug: "a" },
		}));
		const result = await createUpsertArticleHandler(operations)(
			event({ pathParameters: { slug: "a" }, body: '{"title":"t"}' }),
		);
		expect(result).toEqual({
			statusCode: 201,
			headers: ok.headers,
			body: '{"slug":"a"}',
		});
	});

	it("一覧はクエリ文字列を渡し、認証済みとして呼ぶ", async () => {
		const operations = fakeOperations(async () => ok);
		await createListArticlesHandler(operations)(
			event({ queryStringParameters: { tag: "日本語", limit: "5" } }),
		);
		expect(operations.listArticles).toHaveBeenCalledWith({
			authenticated: true,
			query: { tag: "日本語", limit: "5" },
		});

		await createListArticlesHandler(operations)(event({}));
		expect(operations.listArticles).toHaveBeenLastCalledWith({
			authenticated: true,
			query: {},
		});
	});

	it("詳細は認証済みとして、パスパラメーターの slug をそのまま渡す", async () => {
		const operations = fakeOperations(async () => ok);
		// API Gateway はデコード済みの値を渡すため、% を含む値を再度デコードしない
		await createReadArticleHandler(operations)(
			event({
				rawPath: "/articles/100%25%E8%A8%98%E4%BA%8B",
				pathParameters: { slug: "100%記事" },
			}),
		);
		expect(operations.readArticle).toHaveBeenCalledWith({
			authenticated: true,
			slug: "100%記事",
		});
	});

	it("削除は slug を渡す", async () => {
		const operations = fakeOperations(async () => ok);
		await createDeleteArticleHandler(operations)(
			event({ pathParameters: { slug: "a" } }),
		);
		expect(operations.deleteArticle).toHaveBeenCalledWith({ slug: "a" });
	});

	it("Base64 でエンコードされた本文は元の文字列に戻して渡す", async () => {
		const operations = fakeOperations(async () => ok);
		const body = '{"contentType":"image/webp","md5":"日本語"}';
		await createThumbnailUploadUrlHandler(operations)(
			event({
				body: Buffer.from(body, "utf-8").toString("base64"),
				isBase64Encoded: true,
			}),
		);
		expect(operations.createThumbnailUploadUrl).toHaveBeenCalledWith({ body });

		await createUpsertArticleHandler(operations)(
			event({ pathParameters: { slug: "a" } }),
		);
		expect(operations.upsertArticle).toHaveBeenLastCalledWith({
			slug: "a",
			body: undefined,
		});
	});

	it("想定外のエラーは詳細を返さず 500 にする", async () => {
		const operations = fakeOperations(async () => {
			throw new Error("secret detail");
		});
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});
		const result = await createReadArticleHandler(operations)(
			event({ pathParameters: { slug: "a" } }),
		);
		expect(result).toEqual({
			statusCode: 500,
			headers: {
				"Content-Type": "application/json",
				"Cache-Control": "private, no-store",
			},
			body: '{"error":"internal server error"}',
		});
		expect(consoleError).toHaveBeenCalled();
		consoleError.mockRestore();
	});
});
