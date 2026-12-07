import {
	applyPendingHighlights,
	highlightHtmlCodeBlocksAsync,
} from "@ox-content/napi";
import { bundledLanguages, codeToHtml } from "shiki";

/**
 * コードブロックをハイライトする
 *
 * ox-content 内蔵の tree-sitter でハイライトし、対応していない言語のブロックは
 * shiki（catppuccin-mocha）で補う。どちらも対応していない言語はそのまま残す
 */
export async function highlightCodeBlocks(html: string): Promise<string> {
	// 読み取れない要素があった場合（skipped）は何もハイライトされずに返る
	const document = await highlightHtmlCodeBlocksAsync(html);
	if (document.pending.length === 0) return document.html;

	const replacements = await Promise.all(
		document.pending.map(({ language, source }) =>
			language in bundledLanguages
				? codeToHtml(source.replace(/\n$/, ""), {
						lang: language,
						theme: "catppuccin-mocha",
					})
				: "",
		),
	);
	return applyPendingHighlights(document.html, replacements);
}
