import { transform } from "@ox-content/napi";
import {
	type ArticleComponents,
	articleComponents,
} from "../islands/registry.ts";
import { highlightCodeBlocks } from "./highlight.ts";
import { renderIslands } from "./islands.ts";
import { applyLinkCards } from "./link-card.ts";
import { applyLinkTargets } from "./links.ts";
import { fetchOGPData, type OGPData } from "./ogp.ts";

export type RenderArticleOptions = {
	/** 追加で登録するコンポーネント。`ArticleBody` に渡すものと揃える */
	components?: ArticleComponents;
	/** OGP 情報の取得方法（テスト用）。既定では open-graph-scraper で取得する */
	fetchOgp?: (url: string) => Promise<OGPData>;
};

export type RenderArticleResult = {
	/** `ArticleBody` に渡す HTML */
	html: string;
	/** 本文の frontmatter */
	frontmatter: Record<string, unknown>;
	/** 登録されていないため描画しなかったコンポーネントの名前 */
	unknownComponents: string[];
	/** ox-content が報告したパース・描画のエラー */
	errors: string[];
};

/**
 * 記事本文（Markdown / MDX）を HTML に変換し、埋め込まれたコンポーネントをサーバーで描画する
 */
export async function renderArticle(
	markdown: string,
	options: RenderArticleOptions = {},
): Promise<RenderArticleResult> {
	const components = { ...articleComponents, ...options.components };
	const transformed = transform(markdown, {
		mdx: true,
		gfm: true,
		frontmatter: true,
	});

	let html = await applyLinkCards(
		transformed.html,
		options.fetchOgp ?? fetchOGPData,
	);
	html = applyLinkTargets(html);
	html = await highlightCodeBlocks(html);
	const rendered = renderIslands(html, components);

	return {
		html: rendered.html,
		frontmatter: JSON.parse(transformed.frontmatter || "{}"),
		unknownComponents: rendered.unknownComponents,
		errors: transformed.errors,
	};
}
