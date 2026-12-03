import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "rolldown";

const THUMBNAIL_TEMPLATE = "src/lib/image/templates/thumbnail.eta";
const PREVIEW_CSS = "src/preview/client/preview.css";
// article-renderer の dist（article.css と、それが読み込む CSS・daisyUI のテーマ）
const ARTICLE_RENDERER_DIST = path.dirname(
	fileURLToPath(
		import.meta.resolve("@kanaru0928/article-renderer/article.css"),
	),
);
const ARTICLE_RENDERER_STYLES = readdirSync(ARTICLE_RENDERER_DIST).filter(
	(file) => file.endsWith(".css") || file.startsWith("catppuccin-"),
);

/**
 * 実行時に読み込むファイルを dist に配置する
 *
 * - dist/templates: サムネイルのテンプレート
 * - dist/preview/styles: プレビューの CSS（利用側の Vite で Tailwind CSS が処理する）
 */
function copyAssets(): Plugin {
	const assets: Record<string, string> = {
		"templates/thumbnail.eta": THUMBNAIL_TEMPLATE,
		"preview/styles/preview.css": PREVIEW_CSS,
		...Object.fromEntries(
			ARTICLE_RENDERER_STYLES.map((file) => [
				`preview/styles/${file}`,
				path.join(ARTICLE_RENDERER_DIST, file),
			]),
		),
	};

	return {
		name: "copy-assets",
		buildStart() {
			for (const source of Object.values(assets)) {
				this.addWatchFile(source);
			}
		},
		generateBundle() {
			for (const [fileName, source] of Object.entries(assets)) {
				this.emitFile({
					type: "asset",
					fileName,
					source: readFileSync(source, "utf-8"),
				});
			}
		},
	};
}

/**
 * article-renderer は publish 後も単体で動くようバンドルに含め、それ以外の依存は dependencies から読み込む
 */
function isExternal(id: string): boolean {
	return (
		/^[^./]/.test(id) &&
		!path.isAbsolute(id) &&
		!id.startsWith("@kanaru0928/article-renderer")
	);
}

export default defineConfig([
	// CLI と Vite プラグイン（Node.js）
	{
		input: {
			cli: "cli.ts",
			vite: "src/vite.ts",
		},
		platform: "node",
		external: isExternal,
		output: {
			dir: "dist",
			format: "esm",
			banner: (chunk) =>
				chunk.isEntry && chunk.name === "cli" ? "#!/usr/bin/env node" : "",
		},
		plugins: [copyAssets()],
	},
	// プレビューのクライアント（ブラウザ）。利用側の Vite で依存を解決しなくてよいよう、React なども含める
	{
		input: {
			index: "src/preview/client/main.tsx",
		},
		platform: "browser",
		onLog(level, log, handler) {
			// lucide-react などの "use client" はブラウザ向けのバンドルでは不要
			if (log.code === "MODULE_LEVEL_DIRECTIVE") return;
			handler(level, log);
		},
		transform: {
			jsx: "react-jsx",
			// ハイドレーションの不一致などを警告させるため、React の開発用ビルドを使う
			define: { "process.env.NODE_ENV": JSON.stringify("development") },
		},
		output: {
			dir: "dist/preview",
			format: "esm",
			entryFileNames: "client/[name].js",
			// preview.css の @source（../client）で React 本体を走査しないよう分ける
			chunkFileNames: "vendor/[name]-[hash].js",
			codeSplitting: {
				groups: [
					{
						name: "react",
						test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
					},
				],
			},
		},
	},
]);
