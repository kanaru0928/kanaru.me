import { unwrapIslandProps } from "@ox-content/islands";
import { renderToString } from "react-dom/server";
import {
	type ArticleComponents,
	createIslandElement,
} from "../islands/registry.ts";
import { decodeAttr } from "./html.ts";

/**
 * ox-content が出力した island をサーバーで描画する
 *
 * `@ox-content/vite-plugin` の `applyIslandSsrHtml` と同じく、子の Markdown HTML（slot）を
 * `data-ox-content` に退避して中身をコンポーネントの描画結果に置き換え、`data-ox-ssr="true"` を付ける。
 * クライアントで wrapper を `hydrateRoot` のコンテナにするため、props の `<script>` は残さない
 * （props は `data-ox-props` から読む）。登録されていないコンポーネントはそのまま残す
 */
export function renderIslands(
	html: string,
	components: ArticleComponents,
): { html: string; unknownComponents: string[] } {
	const unknownComponents = new Set<string>();
	const islands = findIslandRanges(html);
	let output = html;

	// 内側（後ろ）の island から描画し、外側の slot に描画結果が含まれるようにする
	for (let i = islands.length - 1; i >= 0; i--) {
		const island = islands[i];
		const Component = components[island.name];
		if (!Component) {
			unknownComponents.add(island.name);
			continue;
		}
		const inner = output.slice(island.innerStart, island.closeStart);
		const script = inner.match(PAYLOAD_SCRIPT)?.[0] ?? "";
		const rawSlotHtml = inner.slice(script.length);
		// 空白だけの slot はクライアントで子なしとして扱われるため揃える
		const slotHtml = rawSlotHtml.trim() ? rawSlotHtml : "";
		const props = parseIslandProps(island.propsAttr, script);
		const replacement =
			markIslandServerRendered(
				output.slice(island.openStart, island.openEnd),
				slotHtml,
			) + renderToString(createIslandElement(Component, props, slotHtml));
		output =
			output.slice(0, island.openStart) +
			replacement +
			output.slice(island.closeStart);

		// 置き換えた island を含む外側の island は閉じタグの位置がずれる
		// （@ox-content/vite-plugin の実装は入れ子を考慮していないため追加した）
		const delta = replacement.length - (island.closeStart - island.openStart);
		for (let j = 0; j < i; j++) {
			if (islands[j].closeStart >= island.closeStart) {
				islands[j].closeStart += delta;
			}
		}
	}

	return { html: output, unknownComponents: [...unknownComponents] };
}

// 以下は @ox-content/vite-plugin の island-ssr.ts を移植したもの

const PAYLOAD_SCRIPT =
	/^\s*<script type="application\/json">[\s\S]*?<\/script>/;

interface IslandRange {
	name: string;
	openStart: number;
	openEnd: number;
	innerStart: number;
	closeStart: number;
	propsAttr?: string;
}

function findIslandRanges(html: string): IslandRange[] {
	const ranges: IslandRange[] = [];
	const openRe = /<(div|span)\b([^>]*\bdata-ox-island="([^"]+)"[^>]*)>/gi;
	for (const match of html.matchAll(openRe)) {
		const tag = match[1];
		const name = decodeAttr(match[3] ?? "");
		if (!tag || !name) continue;
		const innerStart = match.index + match[0].length;
		ranges.push({
			name,
			openStart: match.index,
			openEnd: innerStart,
			innerStart,
			closeStart: findMatchingClose(html, innerStart, tag),
			propsAttr: matchAttr(match[2] ?? "", "data-ox-props"),
		});
	}
	return ranges;
}

function findMatchingClose(html: string, from: number, tag: string): number {
	const openNeedle = `<${tag}`;
	const closeNeedle = `</${tag}>`;
	let depth = 1;
	let cursor = from;
	while (cursor < html.length) {
		const nextOpen = indexOfTagOpen(html, openNeedle, cursor);
		const nextClose = html.indexOf(closeNeedle, cursor);
		if (nextClose === -1) return html.length;
		if (nextOpen !== -1 && nextOpen < nextClose) {
			depth += 1;
			cursor = nextOpen + openNeedle.length;
		} else {
			depth -= 1;
			if (depth === 0) return nextClose;
			cursor = nextClose + closeNeedle.length;
		}
	}
	return html.length;
}

function indexOfTagOpen(
	html: string,
	openNeedle: string,
	from: number,
): number {
	let cursor = from;
	while (cursor < html.length) {
		const index = html.indexOf(openNeedle, cursor);
		if (index === -1) return -1;
		const next = html[index + openNeedle.length];
		if (
			next === " " ||
			next === ">" ||
			next === "\t" ||
			next === "\n" ||
			next === "/"
		) {
			return index;
		}
		cursor = index + openNeedle.length;
	}
	return -1;
}

function matchAttr(attrs: string, name: string): string | undefined {
	const match = new RegExp(`\\b${name}="([^"]*)"`, "i").exec(attrs);
	return match?.[1] === undefined ? undefined : decodeAttr(match[1]);
}

function markIslandServerRendered(openTag: string, slotHtml: string): string {
	const attrs = ['data-ox-ssr="true"'];
	if (slotHtml.trim()) {
		attrs.push(`data-ox-content='${escapeSingleQuotedAttr(slotHtml)}'`);
	}
	return openTag.replace(/>$/, ` ${attrs.join(" ")}>`);
}

function escapeSingleQuotedAttr(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("'", "&#39;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;");
}

function parseIslandProps(
	propsAttr: string | undefined,
	script: string,
): Record<string, unknown> {
	const fromAttr = propsAttr ? tryParseJson(propsAttr) : undefined;
	if (fromAttr) return unwrapIslandProps(fromAttr);
	const scriptBody = script.match(
		/<script type="application\/json">([\s\S]*?)<\/script>/i,
	)?.[1];
	return scriptBody ? unwrapIslandProps(tryParseJson(scriptBody) ?? {}) : {};
}

function tryParseJson(value: string): unknown {
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}
