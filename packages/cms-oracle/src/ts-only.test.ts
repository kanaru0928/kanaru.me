/**
 * TS 実装で Go から意図的に変更した振る舞いのシナリオ（Go のゴールデンはなく、期待値を明示してアサートする）
 *
 * CMS_ORACLE_TARGET=ts の場合のみ実行する
 */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { oracleEnvironment } from "./environment.ts";
import { createInfra, resetInfra, setupInfra, snapshotInfra } from "./infra.ts";
import { resolveTargetFactory } from "./targets.ts";
import { createTsOperations } from "./ts-target.ts";

const infra = createInfra(oracleEnvironment);
const operations = createTsOperations(oracleEnvironment);

interface Article {
	slug: string;
	createdAt: string;
	updatedAt: string;
	tags: string[];
	contentUrl?: string;
	content?: string;
}

function article(overrides: Record<string, unknown> = {}): string {
	return JSON.stringify({
		title: "テスト記事",
		contentBody: "# 見出し\n\n本文です。\n",
		source: "www.kanaru.me",
		status: "published",
		tags: ["common"],
		thumbnailUrl: "/thumbnails/0123456789abcdef0123456789abcdef.webp",
		...overrides,
	});
}

async function upsert(slug: string, overrides: Record<string, unknown> = {}) {
	return operations.upsertArticle({ slug, body: article(overrides) });
}

function sleep(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** 日時は秒精度のため、秒が変わるまで待つ */
async function waitForNextSecond(): Promise<void> {
	await sleep(1000 - (Date.now() % 1000) + 20);
}

async function dynamodbItem(slug: string, itemType: string) {
	const state = await snapshotInfra(infra);
	return state.dynamodb.find(
		(item) =>
			(item.slug as { S: string }).S === slug &&
			(item.item_type as { S: string }).S === itemType,
	) as Record<string, { S?: string }> | undefined;
}

const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

describe.skipIf(resolveTargetFactory().name !== "ts")("ts only", () => {
	beforeAll(async () => {
		await setupInfra(infra);
	});

	beforeEach(async () => {
		await resetInfra(infra);
	});

	describe("createdAt の指定", () => {
		it("新規作成で指定した作成日時を保存し、タグアイテムは書き込み時刻のままにする", async () => {
			const response = await upsert("article", {
				createdAt: "2020-01-02T03:04:05Z",
			});
			expect(response.status).toBe(201);
			const body = response.body as Article;
			expect(body.createdAt).toBe("2020-01-02T03:04:05Z");
			expect(body.updatedAt).toMatch(timestampPattern);
			expect(body.updatedAt).not.toBe(body.createdAt);

			const base = await dynamodbItem("article", "ARTICLE");
			expect(base?.created_at).toEqual({ S: "2020-01-02T03:04:05Z" });
			const tag = await dynamodbItem("article", "TAG#common");
			expect(tag?.created_at).toEqual({ S: body.updatedAt });
		});

		it("新規作成で省略すると現在時刻、更新で省略すると既存の値を保持し、指定すると上書きする", async () => {
			const created = await upsert("article");
			expect(created.status).toBe(201);
			const createdBody = created.body as Article;
			expect(createdBody.createdAt).toMatch(timestampPattern);
			expect(createdBody.createdAt).toBe(createdBody.updatedAt);

			await waitForNextSecond();
			const kept = await upsert("article", { title: "更新" });
			expect(kept.status).toBe(200);
			const keptBody = kept.body as Article;
			expect(keptBody.createdAt).toBe(createdBody.createdAt);
			expect(keptBody.updatedAt).not.toBe(createdBody.updatedAt);

			const overwritten = await upsert("article", {
				createdAt: "2021-06-07T08:09:10Z",
			});
			expect(overwritten.status).toBe(200);
			expect((overwritten.body as Article).createdAt).toBe(
				"2021-06-07T08:09:10Z",
			);

			const keptAfterOverwrite = await upsert("article", { title: "再更新" });
			expect((keptAfterOverwrite.body as Article).createdAt).toBe(
				"2021-06-07T08:09:10Z",
			);
		});

		it.each([
			["2024-05-06T07:08:09.987+09:00", "2024-05-05T22:08:09Z"],
			["2024-05-06T07:08:09-05:30", "2024-05-06T12:38:09Z"],
			["2024-05-06T07:08:09.5Z", "2024-05-06T07:08:09Z"],
			["2024-12-31t23:59:59z", "2024-12-31T23:59:59Z"],
			["2000-01-01T00:30:00+01:00", "1999-12-31T23:30:00Z"],
			["2999-01-01T00:00:00Z", "2999-01-01T00:00:00Z"],
		])("%s は %s に正規化して保存する", async (createdAt, expected) => {
			const response = await upsert("article", { createdAt });
			expect(response.status).toBe(201);
			expect((response.body as Article).createdAt).toBe(expected);
			const base = await dynamodbItem("article", "ARTICLE");
			expect(base?.created_at).toEqual({ S: expected });
		});

		it.each([
			"not a date",
			"2024-01-01",
			"2024-01-01T00:00:00",
			"2024-01-01 00:00:00Z",
			"2024-02-30T00:00:00Z",
			"2024-13-01T00:00:00Z",
			"2024-01-01T24:00:00Z",
			"2024-01-01T00:00:00+24:00",
			"",
		])("解釈できない %j は 422 で、書き込まない", async (createdAt) => {
			await upsert("existing");
			const before = await snapshotInfra(infra);

			for (const slug of ["existing", "new"]) {
				const response = await upsert(slug, {
					createdAt,
					contentBody: "新しい本文",
				});
				expect(response).toEqual({
					status: 422,
					body: { error: "createdAt must be a valid RFC3339 date-time" },
					headers: {
						"Content-Type": "application/json",
						"Cache-Control": "private, no-store",
					},
				});
			}
			expect(await snapshotInfra(infra)).toEqual(before);
		});

		it("文字列でない createdAt は 400", async () => {
			const response = await upsert("article", { createdAt: 1700000000 });
			expect(response.status).toBe(400);
			expect(response.body).toEqual({ message: expect.any(String) });
		});
	});

	it("後から付けたタグで絞り込んだ一覧でも記事の作成日時を返す", async () => {
		await upsert("article", {
			tags: ["first"],
			createdAt: "2020-01-02T03:04:05Z",
		});
		await waitForNextSecond();
		const updated = await upsert("article", { tags: ["first", "added"] });
		const updatedBody = updated.body as Article;

		// タグアイテムには付けた時刻が記録されている
		const tag = await dynamodbItem("article", "TAG#added");
		expect(tag?.created_at).toEqual({ S: updatedBody.updatedAt });

		for (const authenticated of [false, true]) {
			const listed = await operations.listArticles({
				authenticated,
				query: { tag: "added" },
			});
			expect(listed.status).toBe(200);
			expect(listed.body).toMatchObject([
				{ slug: "article", createdAt: "2020-01-02T03:04:05Z" },
			]);
		}
	});

	describe("slug に / を含む場合は 422", () => {
		const slashError = {
			status: 422,
			body: { error: "slug must not contain '/'" },
		};

		it.each(["a/b", "/a", "a/", "日本語/記事"])("%s", async (slug) => {
			await upsert("a");
			const before = await snapshotInfra(infra);

			expect(await upsert(slug)).toMatchObject(slashError);
			for (const authenticated of [false, true]) {
				expect(
					await operations.readArticle({ authenticated, slug }),
				).toMatchObject(slashError);
			}
			expect(await operations.deleteArticle({ slug })).toMatchObject(
				slashError,
			);
			expect(await snapshotInfra(infra)).toEqual(before);
		});

		it("100 バイトを超える場合は長さのエラーを優先する", async () => {
			const response = await operations.readArticle({
				authenticated: true,
				slug: `a/${"a".repeat(100)}`,
			});
			expect(response).toMatchObject({
				status: 422,
				body: { error: "slug must be between 1 and 100 characters" },
			});
		});
	});

	describe("重複したタグは 422", () => {
		it.each([
			[["a", "a"], 1],
			[["a", "b", "c", "b"], 3],
		])("%j", async (tags, index) => {
			await upsert("existing", { tags: ["a"] });
			const before = await snapshotInfra(infra);

			for (const slug of ["existing", "new"]) {
				// 本文を変えても、本文のオブジェクトを書き込まない
				const response = await upsert(slug, {
					tags,
					contentBody: "新しい本文",
				});
				expect(response).toMatchObject({
					status: 422,
					body: {
						error: `each tag must be unique, but tag at index ${index} is duplicated`,
					},
				});
			}
			expect(await snapshotInfra(infra)).toEqual(before);
		});

		it("空のタグがある場合は空のタグのエラーを優先する", async () => {
			const response = await upsert("article", { tags: ["a", "a", ""] });
			expect(response).toMatchObject({
				status: 422,
				body: {
					error:
						"each tag must be between 1 and 50 characters, but tag at index 2 is invalid",
				},
			});
		});
	});

	describe("詳細取得の contentUrl", () => {
		it("本文を含めず、GET のみの事前署名 URL（300 秒）を返す", async () => {
			await upsert("article", { contentBody: "# 本文\n\n日本語\n" });
			const before = await snapshotInfra(infra);

			const response = await operations.readArticle({
				authenticated: true,
				slug: "article",
			});
			expect(response.status).toBe(200);
			expect(response.headers["Cache-Control"]).toBe("private, no-store");
			const body = response.body as Article;
			expect(body).not.toHaveProperty("content");
			expect(typeof body.contentUrl).toBe("string");

			const url = new URL(body.contentUrl ?? "");
			expect(decodeURIComponent(url.pathname)).toBe(
				`/${oracleEnvironment.contentBucket}/${before.s3.content[0].key}`,
			);
			expect(url.searchParams.get("X-Amz-Expires")).toBe("300");

			const got = await fetch(url);
			expect(got.status).toBe(200);
			expect(await got.text()).toBe("# 本文\n\n日本語\n");

			// 同じ URL で書き込み・削除はできない
			for (const method of ["PUT", "DELETE"]) {
				const rejected = await fetch(url, {
					method,
					body: method === "PUT" ? "改ざん" : undefined,
				});
				await rejected.arrayBuffer();
				expect(rejected.status).toBe(403);
			}
			expect(await snapshotInfra(infra)).toEqual(before);
		});
	});
});
