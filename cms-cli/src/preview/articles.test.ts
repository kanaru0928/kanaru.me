import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	isArticleFile,
	listArticleFiles,
	readArticleMeta,
} from "./articles.js";

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(path.join(tmpdir(), "cms-preview-"));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

describe("listArticleFiles", () => {
	it("直下の .md / .mdx をファイル名順に返す", async () => {
		await writeFile(path.join(dir, "b.mdx"), "");
		await writeFile(path.join(dir, "a.md"), "");
		await writeFile(path.join(dir, "c.txt"), "");
		expect(await listArticleFiles(dir)).toEqual([
			path.join(dir, "a.md"),
			path.join(dir, "b.mdx"),
		]);
	});

	it("ディレクトリが無ければ空", async () => {
		expect(await listArticleFiles(path.join(dir, "missing"))).toEqual([]);
	});
});

describe("isArticleFile", () => {
	it("記事ディレクトリ直下の .md / .mdx だけを対象にする", () => {
		expect(isArticleFile(path.join(dir, "a.md"), dir)).toBe(true);
		expect(isArticleFile(path.join(dir, "sub", "a.md"), dir)).toBe(false);
		expect(isArticleFile(path.join(dir, "a.ts"), dir)).toBe(false);
	});
});

describe("readArticleMeta", () => {
	it("frontmatter のタイトル・タグ・slug・作成日を使い、更新日はファイルの更新日時にする", async () => {
		const file = path.join(dir, "file-name.md");
		const content =
			'---\ntitle: タイトル\nslug: custom\ntags: [a, b]\ncreatedAt: "2025-12-01T00:00:00Z"\n---\n本文';
		await writeFile(file, content);
		const mtime = new Date("2026-01-02T03:04:05Z");
		await utimes(file, mtime, mtime);

		expect(await readArticleMeta(file, content, dir)).toEqual({
			file: "file-name.md",
			slug: "custom",
			title: "タイトル",
			tags: ["a", "b"],
			createdAt: "2025-12-01T00:00:00Z",
			updatedAt: "2026-01-02T03:04:05.000Z",
		});
	});

	it("slug・タイトルはファイル名、作成日はファイルの更新日時で補う", async () => {
		const file = path.join(dir, "file-name.mdx");
		await writeFile(file, "本文");
		const mtime = new Date("2026-01-02T03:04:05Z");
		await utimes(file, mtime, mtime);

		expect(await readArticleMeta(file, "本文", dir)).toMatchObject({
			slug: "file-name",
			title: "file-name",
			tags: [],
			createdAt: "2026-01-02T03:04:05.000Z",
		});
	});
});
