/**
 * 記事をプレビューする Vite プラグイン
 *
 * - 記事ファイル（.md / .mdx）を renderArticle で変換し、HTML とメタデータを export するモジュールにする
 * - 記事一覧を仮想モジュール（virtual:cms-preview/articles）として提供する
 * - 記事の変更は該当モジュールと一覧の HMR 更新で反映し、追加・削除は一覧の HMR 更新で反映する（フルリロードしない）
 * - `/` と `/articles/*` へのページ遷移にプレビューの HTML を返す
 *
 * HMR の扱いは vite-plugin-ox-content の hotUpdate を参考にしている
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderArticle } from "@kanaru0928/article-renderer/server";
import tailwindcss from "@tailwindcss/vite";
import {
	type EnvironmentModuleNode,
	type Plugin,
	searchForWorkspaceRoot,
} from "vite";
import { logger } from "../lib/utils/logger.js";
import {
	isArticleFile,
	listArticleFiles,
	readArticleMeta,
} from "./articles.js";
import {
	findIslands,
	generateArticleModule,
	generateArticlesModule,
	generateEntryModule,
} from "./modules.js";

export interface CmsPreviewOptions {
	/** 記事ファイル（.md / .mdx）を置くディレクトリ。Vite の root からの相対パス。既定は `articles` */
	articlesDir?: string;
}

const ENTRY_ID = "virtual:cms-preview/entry";
const ARTICLES_ID = "virtual:cms-preview/articles";
const RESOLVED_ENTRY_ID = `\0${ENTRY_ID}`;
const RESOLVED_ARTICLES_ID = `\0${ARTICLES_ID}`;

// ビルド後の dist/preview（rolldown.config.ts が配置する）
const PREVIEW_DIR = fileURLToPath(new URL("./preview/", import.meta.url));
const CLIENT_PATH = path.join(PREVIEW_DIR, "client/index.js");
const CSS_PATH = path.join(PREVIEW_DIR, "styles/preview.css");

const INDEX_HTML = `<!doctype html>
<html lang="ja">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<title>cms-cli preview</title>
		<link rel="icon" href="data:," />
	</head>
	<body>
		<div id="root"></div>
		<script type="module" src="/@id/${ENTRY_ID}"></script>
	</body>
</html>
`;

/**
 * 記事のプレビュー。Tailwind CSS（記事の CSS の処理に使う）のプラグインを含む
 */
export function cmsPreview(options: CmsPreviewOptions = {}): Plugin[] {
	return [...tailwindcss(), previewPlugin(options)];
}

function previewPlugin(options: CmsPreviewOptions): Plugin {
	let articlesDir = "";

	return {
		name: "cms-preview",

		config(config) {
			const root = path.resolve(config.root ?? process.cwd());
			return {
				server: {
					fs: {
						// 既定の許可範囲に、プレビューのクライアントと記事ディレクトリを加える
						allow: [
							searchForWorkspaceRoot(root),
							PREVIEW_DIR,
							path.resolve(root, options.articlesDir ?? "articles"),
						],
					},
				},
			};
		},

		configResolved(config) {
			articlesDir = path.resolve(
				config.root,
				options.articlesDir ?? "articles",
			);
		},

		configureServer(server) {
			// root の外を指定された場合も変更を検知する
			server.watcher.add(articlesDir);

			server.middlewares.use(async (req, res, next) => {
				const url = new URL(req.url ?? "/", "http://localhost");
				const isPage =
					url.pathname === "/" || url.pathname.startsWith("/articles/");
				if (
					req.method !== "GET" ||
					!isPage ||
					!req.headers.accept?.includes("text/html")
				) {
					return next();
				}
				try {
					const html = await server.transformIndexHtml(
						req.url ?? "/",
						INDEX_HTML,
					);
					res.setHeader("Content-Type", "text/html; charset=utf-8");
					res.end(html);
				} catch (error) {
					next(error);
				}
			});
		},

		resolveId(id) {
			if (id === ENTRY_ID) return RESOLVED_ENTRY_ID;
			if (id === ARTICLES_ID) return RESOLVED_ARTICLES_ID;
			return null;
		},

		async load(id) {
			if (id === RESOLVED_ENTRY_ID) {
				return generateEntryModule({
					css: CSS_PATH,
					client: CLIENT_PATH,
					articles: ARTICLES_ID,
				});
			}
			if (id === RESOLVED_ARTICLES_ID) {
				const files = await listArticleFiles(articlesDir);
				const articles = await Promise.all(
					files.map(async (file) => ({
						meta: await readArticleMeta(
							file,
							await readFile(file, "utf-8"),
							articlesDir,
						),
						importPath: file,
					})),
				);
				warnDuplicateSlugs(articles.map(({ meta }) => meta));
				return generateArticlesModule(articles);
			}
			return null;
		},

		async transform(code, id) {
			const file = id.split("?")[0];
			if (!isArticleFile(file, articlesDir)) return null;

			const [meta, rendered] = await Promise.all([
				readArticleMeta(file, code, articlesDir),
				renderArticle(code),
			]);
			for (const error of rendered.errors) {
				this.warn(`${meta.file}: ${error}`);
			}

			return {
				code: generateArticleModule({
					...meta,
					html: rendered.html,
					frontmatter: rendered.frontmatter,
					islands: findIslands(rendered.html),
					unknownComponents: rendered.unknownComponents,
					errors: rendered.errors,
				}),
				map: null,
			};
		},

		hotUpdate({ type, file, modules }) {
			if (this.environment.name !== "client") return;
			if (!isArticleFile(file, articlesDir)) return;

			// 一覧はメタデータ（タイトル・タグ・日付）とファイルの追加・削除に追従させる
			const updated: EnvironmentModuleNode[] = [];
			const articlesModule =
				this.environment.moduleGraph.getModuleById(RESOLVED_ARTICLES_ID);
			if (articlesModule) {
				this.environment.moduleGraph.invalidateModule(articlesModule);
				updated.push(articlesModule);
			}

			// 削除されたファイルのモジュールは再読み込みできないため、一覧だけを更新する
			return type === "delete" ? updated : [...modules, ...updated];
		},
	};
}

function warnDuplicateSlugs(articles: { slug: string; file: string }[]) {
	const files = new Map<string, string[]>();
	for (const { slug, file } of articles) {
		files.set(slug, [...(files.get(slug) ?? []), file]);
	}
	for (const [slug, duplicated] of files) {
		if (duplicated.length > 1) {
			logger.warn(
				`slug "${slug}" が重複しています（${duplicated.join(", ")}）。プレビューでは ${duplicated[0]} を表示します`,
			);
		}
	}
}
