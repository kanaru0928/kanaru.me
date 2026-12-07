import { defineConfig } from "rolldown";

export default defineConfig({
	input: "src/index.ts",
	// 依存パッケージは利用側（web の SSR ビルドや Lambda のバンドル）で解決するため、バンドルに含めない
	external: [/^@aws-sdk\//, /^node:/],
	platform: "node",
	output: {
		dir: "dist",
		format: "esm",
	},
});
