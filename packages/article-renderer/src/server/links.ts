const ANCHOR_OPEN_TAG = /<a\b([^>]*)>/g;

/**
 * 相対リンクも含めて全リンクを新しいタブで開くようにする
 */
export function applyLinkTargets(html: string): string {
	return html.replace(ANCHOR_OPEN_TAG, (tag, attrs: string) => {
		let added = "";
		if (!/\starget=/.test(attrs)) added += ' target="_blank"';
		if (!/\srel=/.test(attrs)) added += ' rel="noopener noreferrer"';
		return added ? `<a${attrs}${added}>` : tag;
	});
}
