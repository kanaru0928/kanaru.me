import { describe, expect, it, vi } from "vitest";
import type { OGPData } from "./ogp.ts";
import { renderArticle } from "./render.ts";

/** OGP 取得をネットワークに出さずに差し替える */
function fakeFetchOgp(map: Record<string, Omit<OGPData, "url">> = {}) {
	return vi.fn(async (url: string): Promise<OGPData> => ({ url, ...map[url] }));
}

describe("renderArticle", () => {
	it("frontmatter を本文から取り除き、値を返す", async () => {
		const { html, frontmatter } = await renderArticle(
			"---\ntitle: タイトル\ntags: [a, b]\n---\n\n# 見出し\n\n本文\n",
			{ fetchOgp: fakeFetchOgp() },
		);
		expect(html).not.toContain("title:");
		expect(html).not.toContain("---");
		expect(html).toContain('<h1 id="見出し">見出し</h1>');
		expect(frontmatter).toEqual({ title: "タイトル", tags: ["a", "b"] });
	});

	it("GFM の表を変換する", async () => {
		const { html } = await renderArticle(
			"| a | b |\n|---|---|\n| 1 | ~~2~~ |\n",
			{ fetchOgp: fakeFetchOgp() },
		);
		expect(html).toContain("<table>");
		expect(html).toContain("<th>a</th>");
		expect(html).toContain("<td><del>2</del></td>");
	});

	it("tree-sitter 対応言語のコードブロックをハイライトする", async () => {
		const { html } = await renderArticle("```ts\nconst a = 1;\n```\n", {
			fetchOgp: fakeFetchOgp(),
		});
		expect(html).toContain('<pre class="ox-highlight css-variables"');
		expect(html).toContain(
			'<span style="color:var(--octc-syntax-token-keyword, #ff7b72)">const</span>',
		);
	});

	it("tree-sitter 非対応の言語は shiki の catppuccin-mocha で補う", async () => {
		const { html } = await renderArticle("```ocaml\nlet x = 1\n```\n", {
			fetchOgp: fakeFetchOgp(),
		});
		expect(html).toContain('<pre class="shiki catppuccin-mocha"');
		expect(html).not.toContain('<span class="line"></span>');
	});

	it("どちらも対応していない言語はそのまま残す", async () => {
		const { html } = await renderArticle("```unknownlang\nfoo\n```\n", {
			fetchOgp: fakeFetchOgp(),
		});
		expect(html).toContain(
			'<pre data-language="unknownlang"><code class="language-unknownlang" data-language="unknownlang">foo\n</code></pre>',
		);
	});

	it("Alert をサーバーで描画し、子の HTML を data-ox-content に退避する", async () => {
		const { html } = await renderArticle(
			'<Alert type="warning">\n注意 **強調**\n</Alert>\n',
			{ fetchOgp: fakeFetchOgp() },
		);
		expect(html).toContain('data-ox-island="Alert"');
		expect(html).toContain('data-ox-ssr="true"');
		expect(html).toContain(
			"data-ox-content='&lt;p&gt;注意 &lt;strong&gt;強調&lt;/strong&gt;&lt;/p&gt;\n'",
		);
		expect(html).toContain("bg-warning/10");
		expect(html).toContain("lucide-triangle-alert");
		expect(html).toContain("<p>注意 <strong>強調</strong></p>");
		// hydrateRoot のコンテナにするため props の script は残さない
		expect(html).not.toContain('<script type="application/json">');
	});

	it("Collapse の summary を描画する", async () => {
		const { html } = await renderArticle(
			'<Collapse summary="詳細">\n中身\n</Collapse>\n',
			{ fetchOgp: fakeFetchOgp() },
		);
		expect(html).toContain('data-ox-island="Collapse"');
		expect(html).toMatch(/<summary [^>]*>詳細<\/summary>/);
		expect(html).toContain("<p>中身</p>");
	});

	it("入れ子の island も描画する", async () => {
		const { html } = await renderArticle(
			'<Collapse summary="外">\n<Alert type="info">\n内\n</Alert>\n</Collapse>\n\n後ろ\n',
			{ fetchOgp: fakeFetchOgp() },
		);
		expect(html.match(/data-ox-ssr="true"/g)).toHaveLength(
			// 外側の data-ox-content 内にも内側の描画結果が入る
			3,
		);
		expect(html).toMatch(/<summary [^>]*>外<\/summary>/);
		expect(html).toContain("bg-info/10");
		expect(html).toMatch(/<\/details><\/div>\n<p>後ろ<\/p>/);
	});

	it("リンク 1 つだけの段落を OGP 付きの LinkCard にする", async () => {
		const fetchOgp = fakeFetchOgp({
			"https://example.com/a": {
				title: "Example A",
				image: "https://example.com/a.png",
				siteName: "Example",
			},
		});
		const { html } = await renderArticle(
			"https://example.com/a\n\n[テキスト](https://example.com/b)\n\n文中の [リンク](https://example.com/c) はそのまま\n",
			{ fetchOgp },
		);
		expect(fetchOgp).toHaveBeenCalledTimes(2);
		expect(fetchOgp).toHaveBeenCalledWith("https://example.com/a");
		expect(fetchOgp).toHaveBeenCalledWith("https://example.com/b");
		expect(html.match(/data-ox-island="LinkCard"/g)).toHaveLength(2);
		expect(html).toContain("Example A");
		expect(html).toContain('src="https://example.com/a.png"');
		// 取得できなかったカードは URL を表示する
		expect(html).toMatch(/<h3 [^>]*>https:\/\/example\.com\/b<\/h3>/);
		expect(html).not.toContain(">テキスト<");
		expect(html).toContain(">リンク</a>");
	});

	it("相対リンクも含めて全リンクを新しいタブで開く", async () => {
		const { html } = await renderArticle(
			"[外部](https://example.com) と [相対](/articles/x) と [ページ内](#a)\n",
			{ fetchOgp: fakeFetchOgp() },
		);
		const anchors = html.match(/<a\b[^>]*>/g) ?? [];
		expect(anchors).toHaveLength(3);
		for (const anchor of anchors) {
			expect(anchor).toContain('target="_blank"');
			expect(anchor).toContain('rel="noopener noreferrer"');
		}
	});

	it("SpeakerDeck をサーバーで描画する", async () => {
		const { html, unknownComponents } = await renderArticle(
			'<SpeakerDeck id="abc" title="スライド" />\n',
			{ fetchOgp: fakeFetchOgp() },
		);
		expect(unknownComponents).toEqual([]);
		expect(html).toContain('src="https://speakerdeck.com/player/abc"');
		expect(html).toContain('title="スライド"');
	});

	it("登録されていないコンポーネントは描画せずに名前を返す", async () => {
		const { html, unknownComponents } = await renderArticle(
			'<UnknownWidget id="abc" />\n',
			{ fetchOgp: fakeFetchOgp() },
		);
		expect(unknownComponents).toEqual(["UnknownWidget"]);
		expect(html).toContain('data-ox-island="UnknownWidget"');
		expect(html).not.toContain("data-ox-ssr");
	});
});
