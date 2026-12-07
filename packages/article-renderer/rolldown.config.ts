import { catppuccin } from "@ox-content/theme-color-catppuccin";
import { defineConfig } from "rolldown";

/**
 * コードブロックの配色。ox-content のハイライトが参照する `--octc-syntax-*` に Catppuccin Mocha を割り当てる
 */
function highlightCss(): string {
	const tokens = {
		...catppuccin.darkTokens,
		// 移行前（shiki の catppuccin-mocha）と同じ背景色（Mocha の base）にする。テーマの既定は crust（#11111b）
		"syntax-background": "#1e1e2e",
	};
	const declarations = Object.entries(tokens)
		.filter(([name]) => name.startsWith("syntax-"))
		.map(([name, value]) => `\t--octc-${name}: ${value};`)
		.join("\n");
	return `.ox-highlight {\n${declarations}\n}\n`;
}

export default defineConfig({
	input: {
		index: "src/index.ts",
		server: "src/server.ts",
	},
	// 依存パッケージは利用側で解決するため、バンドルに含めない（napi の .node も含む）
	external: [/^[^./]/],
	platform: "neutral",
	transform: {
		jsx: "react-jsx",
	},
	output: {
		dir: "dist",
		format: "esm",
	},
	plugins: [
		{
			name: "article-renderer-style",
			generateBundle() {
				this.emitFile({
					type: "asset",
					fileName: "style.css",
					source: highlightCss(),
				});
			},
		},
	],
});
