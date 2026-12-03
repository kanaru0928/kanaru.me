import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderArticle } from "./render.ts";

/**
 * 本番記事の変換テスト。記事はリポジトリに含めないため、ARTICLES_DIR を指定した場合だけ実行する
 *
 * ARTICLES_DIR=/path/to/articles pnpm test
 */
const articlesDir = process.env.ARTICLES_DIR;

const files = articlesDir
	? (await readdir(articlesDir)).filter((file) => /\.mdx?$/.test(file))
	: [];

/** コードブロック・インラインコードと、island の props・slot を除いた本文 */
function proseOf(html: string): string {
	return html
		.replace(/<script type="application\/json">[\s\S]*?<\/script>/g, "")
		.replace(/<pre\b[\s\S]*?<\/pre>/g, "")
		.replace(/<code\b[\s\S]*?<\/code>/g, "")
		.replace(/\sdata-ox-(?:props|content)=("[^"]*"|'[^']*')/g, "");
}

describe.skipIf(!articlesDir)("本番記事", () => {
	it("記事が見つかる", () => {
		expect(files.length).toBeGreaterThan(0);
	});

	describe.each(files)("%s", (file) => {
		it("エラーなく変換され、JSX や式が本文に漏れない", async () => {
			const markdown = await readFile(join(articlesDir ?? "", file), "utf8");
			const { html, errors } = await renderArticle(markdown, {
				fetchOgp: async (url) => ({ url }),
			});
			expect(errors).toEqual([]);
			expect(html).not.toMatch(/^---$/m);

			const prose = proseOf(html);
			expect(prose).not.toMatch(/&lt;\/?[A-Z]/);
			expect(prose).not.toMatch(/<\/?[A-Z]/);
			expect(prose).not.toContain("{");
			expect(prose).not.toContain("}");

			for (const name of ["Alert", "Collapse"]) {
				const used = new RegExp(`^<${name}\\b`, "m").test(markdown);
				if (used) {
					expect(html).toMatch(
						new RegExp(`data-ox-island="${name}"[^>]*data-ox-ssr="true"`),
					);
				}
			}
		});
	});
});
