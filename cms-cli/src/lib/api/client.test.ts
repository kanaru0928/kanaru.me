import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "./client.js";

const BASE_URL = "https://api.example.com";

function metadata(slug: string, status: string, updatedAt: string) {
	return {
		slug,
		title: slug,
		source: "kanaru.me",
		status,
		pv: 0,
		createdAt: "2026-01-01T00:00:00Z",
		updatedAt,
		tags: ["tag"],
		thumbnailUrl: "/thumbnails/a.webp",
	};
}

function jsonResponse(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

function setup(handler: (url: URL, init?: RequestInit) => Response) {
	const fetchMock = vi.fn(async (input: string | URL, init?: RequestInit) =>
		handler(new URL(input), init),
	);
	vi.stubGlobal("fetch", fetchMock);
	const client = createApiClient({
		baseUrl: `${BASE_URL}/`,
		authManager: { getToken: async () => "token" },
	});
	return { client, fetchMock };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("createApiClient", () => {
	it("一覧は公開・非公開を status で明示して取得し、更新日時の新しい順に結合する", async () => {
		const { client, fetchMock } = setup((url) =>
			url.searchParams.get("status") === "published"
				? jsonResponse([metadata("a", "published", "2026-01-01T00:00:00Z")])
				: jsonResponse([metadata("b", "unpublished", "2026-02-01T00:00:00Z")]),
		);

		const articles = await client.getArticles();

		expect(articles.map((article) => article.slug)).toEqual(["b", "a"]);
		const urls = fetchMock.mock.calls.map(([input]) => String(input));
		expect(urls).toEqual([
			`${BASE_URL}/articles?status=published&limit=100`,
			`${BASE_URL}/articles?status=unpublished&limit=100`,
		]);
		for (const [, init] of fetchMock.mock.calls) {
			expect(init?.headers).toEqual({ Authorization: "Bearer token" });
		}
	});

	it("詳細は contentUrl から認証ヘッダーなしで本文を取得する", async () => {
		const contentUrl =
			"https://bucket.example.com/contents/a?X-Amz-Signature=x";
		const { client, fetchMock } = setup((url) =>
			url.href === contentUrl
				? new Response("# 本文")
				: jsonResponse({
						...metadata("a b", "published", "2026-01-01T00:00:00Z"),
						contentUrl,
					}),
		);

		const article = await client.getArticle("a b");

		expect(article.content).toBe("# 本文");
		expect(article).not.toHaveProperty("contentUrl");
		expect(String(fetchMock.mock.calls[0][0])).toBe(
			`${BASE_URL}/articles/a%20b`,
		);
		expect(fetchMock.mock.calls[0][1]?.headers).toEqual({
			Authorization: "Bearer token",
		});
		expect(String(fetchMock.mock.calls[1][0])).toBe(contentUrl);
		expect(fetchMock.mock.calls[1][1]).toBeUndefined();
	});

	it("投稿は PUT /articles/{slug} に createdAt を含めて送る", async () => {
		const { client, fetchMock } = setup(() =>
			jsonResponse(metadata("a", "published", "2026-01-01T00:00:00Z"), 201),
		);
		const body = {
			title: "a",
			contentBody: "# a",
			source: "kanaru.me",
			status: "published" as const,
			tags: ["tag"],
			thumbnailUrl: "/thumbnails/a.webp",
			createdAt: "2025-12-01T00:00:00Z",
		};

		await client.postArticle("a", body);

		const [input, init] = fetchMock.mock.calls[0];
		expect(String(input)).toBe(`${BASE_URL}/articles/a`);
		expect(init?.method).toBe("PUT");
		expect(init?.headers).toEqual({
			Authorization: "Bearer token",
			"Content-Type": "application/json",
		});
		expect(JSON.parse(String(init?.body))).toEqual(body);
	});

	it("サムネイルのアップロード URL を POST /thumbnails/upload-url で発行する", async () => {
		const { client, fetchMock } = setup(() =>
			jsonResponse({ uploadUrl: "https://upload", url: "/thumbnails/x.webp" }),
		);

		const result = await client.createThumbnailUploadUrl("0".repeat(32));

		expect(result.url).toBe("/thumbnails/x.webp");
		const [input, init] = fetchMock.mock.calls[0];
		expect(String(input)).toBe(`${BASE_URL}/thumbnails/upload-url`);
		expect(init?.method).toBe("POST");
		expect(JSON.parse(String(init?.body))).toEqual({
			contentType: "image/webp",
			md5: "0".repeat(32),
		});
	});

	it("失敗したレスポンスはステータスと本文を含めて投げる", async () => {
		const { client } = setup(() =>
			jsonResponse({ error: "article not found" }, 404),
		);

		await expect(client.getArticle("missing")).rejects.toThrow(
			'記事詳細取得に失敗しました (404): {"error":"article not found"}',
		);
	});
});
