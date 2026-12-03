/**
 * プレビュー用の JS モジュールのコード生成
 *
 * vite-plugin-ox-content-react の generateReactModule と同じく、記事ファイルを
 * 「変換済みの HTML と frontmatter を export するモジュール」にする。
 * React コンポーネントは export せず、表示はプレビューのクライアント（ArticleBody）が受け持つ。
 * 各モジュールは自身を HMR で受け入れ、新しい内容を window のイベントでクライアントに渡す
 */
import type { PreviewArticleMeta } from "./articles.js";

/** 記事モジュールの更新を通知するイベント（detail は PreviewArticle） */
export const ARTICLE_UPDATE_EVENT = "cms-preview:article";
/** 記事一覧モジュールの更新を通知するイベント（detail は PreviewArticleEntry[]） */
export const ARTICLES_UPDATE_EVENT = "cms-preview:articles";

/** 記事モジュールが export する `article` */
export interface PreviewArticle extends PreviewArticleMeta {
	/** renderArticle が返した HTML（ArticleBody に渡す） */
	html: string;
	/** 本文の frontmatter（renderArticle が返したもの） */
	frontmatter: Record<string, unknown>;
	/** 本文に含まれる island（コンポーネント）の名前 */
	islands: string[];
	/** 登録されていないため描画しなかったコンポーネントの名前 */
	unknownComponents: string[];
	/** ox-content が報告したパース・描画のエラー */
	errors: string[];
}

/** 記事一覧モジュールが export する `articles` の要素 */
export interface PreviewArticleEntry extends PreviewArticleMeta {
	/** 記事モジュールを読み込む */
	load: () => Promise<{ article: PreviewArticle }>;
}

function acceptHot(exportName: string, eventName: string): string {
	return `
if (import.meta.hot) {
	import.meta.hot.accept((mod) => {
		if (mod) {
			window.dispatchEvent(new CustomEvent(${JSON.stringify(eventName)}, { detail: mod.${exportName} }));
		}
	});
}
`;
}

/** 記事ファイルを変換したモジュール */
export function generateArticleModule(article: PreviewArticle): string {
	return `export const article = ${JSON.stringify(article)};
${acceptHot("article", ARTICLE_UPDATE_EVENT)}`;
}

/**
 * 記事一覧のモジュール。記事本文は動的 import で必要になったときに読み込む
 *
 * @param articles メタデータと記事モジュールの import 先（ファイルの絶対パス）
 */
export function generateArticlesModule(
	articles: { meta: PreviewArticleMeta; importPath: string }[],
): string {
	const entries = articles
		.map(
			({ meta, importPath }) =>
				`\t{ ...${JSON.stringify(meta)}, load: () => import(${JSON.stringify(importPath)}) },`,
		)
		.join("\n");
	return `export const articles = [
${entries}
];
${acceptHot("articles", ARTICLES_UPDATE_EVENT)}`;
}

/** プレビューのエントリ。CSS とクライアントを読み込み、記事一覧を渡して描画する */
export function generateEntryModule(paths: {
	css: string;
	client: string;
	articles: string;
}): string {
	return `import ${JSON.stringify(paths.css)};
import { articles } from ${JSON.stringify(paths.articles)};
import { mount } from ${JSON.stringify(paths.client)};

mount(document.getElementById("root"), articles);
`;
}

/** 本文 HTML に含まれる island の名前 */
export function findIslands(html: string): string[] {
	const names = new Set<string>();
	for (const match of html.matchAll(/data-ox-island="([^"]+)"/g)) {
		names.add(match[1]);
	}
	return [...names];
}
