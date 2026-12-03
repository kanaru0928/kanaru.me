import { decodeAttr, escapeAttr } from "./html.ts";
import type { OGPData } from "./ogp.ts";

/** リンク 1 つだけの段落 */
const LINK_ONLY_PARAGRAPH =
	/<p><a\b[^>]*\bhref="([^"]*)"[^>]*>(?:(?!<\/a>)[\s\S])*<\/a><\/p>/g;

/**
 * リンク 1 つだけの段落を LinkCard の island に置き換える
 *
 * リンクのテキストは使わず、URL の OGP 情報をカードに表示する
 */
export async function applyLinkCards(
	html: string,
	fetchOgp: (url: string) => Promise<OGPData>,
): Promise<string> {
	const urls = new Set(
		Array.from(html.matchAll(LINK_ONLY_PARAGRAPH), (match) =>
			decodeAttr(match[1] ?? ""),
		),
	);
	if (urls.size === 0) return html;

	const ogpMap = new Map(
		await Promise.all(
			Array.from(urls, async (url) => [url, await fetchOgp(url)] as const),
		),
	);

	return html.replace(LINK_ONLY_PARAGRAPH, (_, href: string) => {
		const url = decodeAttr(href);
		const props = { ...ogpMap.get(url), url };
		return `<div class="ox-island" data-ox-island="LinkCard" data-ox-props="${escapeAttr(JSON.stringify(props))}"></div>`;
	});
}
