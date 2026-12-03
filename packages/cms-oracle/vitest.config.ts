import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		// ターゲットのビルド・起動と、日時を秒単位でずらすための待機があるため長めにする
		testTimeout: 180_000,
		hookTimeout: 300_000,
	},
});
