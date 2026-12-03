import { unwrapIslandProps } from "@ox-content/islands";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArticleBody } from "../components/ArticleBody.tsx";
import { articleComponents, createIslandElement } from "../islands/registry.ts";
import { decodeAttr } from "./html.ts";
import { renderArticle } from "./render.ts";

const SSR_ISLAND =
	/<div class="ox-island" data-ox-island="([^"]+)"(?: data-ox-props="([^"]*)")? data-ox-ssr="true"(?: data-ox-content='([^']*)')?>/g;

describe("ハイドレーション", () => {
	it("クライアントが data 属性から作る要素の描画結果がサーバーの出力と一致する", async () => {
		const { html } = await renderArticle(
			'<Alert type="error">\nエラー\n</Alert>\n\n<Collapse summary="s">\n- a\n- b\n</Collapse>\n\nhttps://example.com\n',
			{ fetchOgp: async (url) => ({ url, title: "T" }) },
		);
		const islands = Array.from(html.matchAll(SSR_ISLAND));
		expect(islands.map((match) => match[1])).toEqual([
			"Alert",
			"Collapse",
			"LinkCard",
		]);

		for (const match of islands) {
			const [openTag, name, propsAttr, contentAttr] = match;
			// initIslands と同じく data-ox-props を解釈し、ArticleBody と同じく data-ox-content を slot にする
			const props = propsAttr
				? unwrapIslandProps(JSON.parse(decodeAttr(propsAttr)))
				: {};
			const slotHtml = contentAttr ? decodeAttr(contentAttr) : "";
			const clientHtml = renderToString(
				createIslandElement(articleComponents[name], props, slotHtml),
			);
			const start = match.index + openTag.length;
			expect(html.slice(start, start + clientHtml.length)).toBe(clientHtml);
			expect(html.slice(start + clientHtml.length)).toMatch(/^<\/div>/);
		}
	});

	it("ArticleBody はサーバーでは HTML をそのまま描画する", () => {
		const output = renderToString(
			<ArticleBody html="<p>本文</p>" className="prose" />,
		);
		expect(output).toMatch(
			/^<div data-article-body="[^"]+" class="prose"><p>本文<\/p><\/div>$/,
		);
	});
});
