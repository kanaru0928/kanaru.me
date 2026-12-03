/**
 * previewコマンド - 記事のプレビュー
 */
import { createServer } from "vite";
import { cmsPreview } from "../preview/plugin.js";

export interface PreviewCommandOptions {
	dir: string;
	port?: number;
}

/**
 * Vite の開発サーバーを起動して記事をプレビューする（利用側の vite.config は読み込まない）
 */
export async function previewCommand(options: PreviewCommandOptions) {
	const server = await createServer({
		configFile: false,
		root: process.cwd(),
		appType: "custom",
		plugins: [cmsPreview({ articlesDir: options.dir })],
		// プレビューのクライアントはビルド済みのため、依存の事前バンドルは不要
		optimizeDeps: { entries: [], noDiscovery: true },
		server: { port: options.port },
	});

	await server.listen();
	server.printUrls();
	server.bindCLIShortcuts({ print: true });
}
