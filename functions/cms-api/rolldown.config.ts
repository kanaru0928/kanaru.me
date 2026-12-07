import { defineConfig, type RolldownOptions } from "rolldown";

/** 1 操作 1 Lambda。infrastructure は dist/<操作名> をそれぞれの Lambda のコードとして参照する */
const operations = [
	"list-articles",
	"read-article",
	"upsert-article",
	"delete-article",
	"create-thumbnail-upload-url",
];

export default defineConfig(
	operations.map(
		(operation): RolldownOptions => ({
			input: `src/entries/${operation}.ts`,
			// Lambda のランタイムに同梱された AWS SDK はバージョンを固定できないため、cms と AWS SDK を含めてバンドルする
			platform: "node",
			output: {
				file: `dist/${operation}/index.mjs`,
				format: "esm",
				// Lambda には 1 ファイルで配置するため、AWS SDK の動的 import（認証情報プロバイダーなど）も 1 つにまとめる
				codeSplitting: false,
			},
		}),
	),
);
