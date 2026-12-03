import { describe, expect, it } from "vitest";
import { parseMarkdown } from "./parser.js";

describe("parseMarkdown", () => {
	it("createdAt の文字列をそのまま返す", () => {
		const { frontmatter } = parseMarkdown(
			'---\ntitle: a\ncreatedAt: "2025-12-01T09:00:00+09:00"\n---\n本文',
		);
		expect(frontmatter.createdAt).toBe("2025-12-01T09:00:00+09:00");
	});

	it("YAML の日付として書いた createdAt を RFC3339 の文字列にする", () => {
		const { frontmatter } = parseMarkdown(
			"---\ntitle: a\ncreatedAt: 2025-12-01T00:00:00Z\n---\n本文",
		);
		expect(frontmatter.createdAt).toBe("2025-12-01T00:00:00.000Z");
	});

	it("createdAt が無ければ undefined", () => {
		const { frontmatter } = parseMarkdown("---\ntitle: a\n---\n本文");
		expect(frontmatter.createdAt).toBeUndefined();
	});
});
