import { type ComponentType, createElement, type ReactElement } from "react";
import { Alert } from "../components/Alert.tsx";
import { Collapse } from "../components/Collapse.tsx";
import { LinkCard } from "../components/LinkCard.tsx";
import { SpeakerDeck } from "../components/SpeakerDeck.tsx";

/**
 * 記事本文に埋め込めるコンポーネント（island）の名前と実装の対応
 *
 * サーバーの描画とクライアントのハイドレーションで同じものを使う必要がある
 */
// biome-ignore lint/suspicious/noExplicitAny: props は記事本文から渡されるため型を付けられない
export type ArticleComponents = Record<string, ComponentType<any>>;

export const articleComponents: ArticleComponents = {
	Alert,
	Collapse,
	LinkCard,
	SpeakerDeck,
};

/**
 * island として描画する React 要素を作る
 *
 * 子の Markdown HTML（slot）は ox-content の React アダプタと同じく
 * `dangerouslySetInnerHTML` を持つ div で包んで children に渡す
 */
export function createIslandElement(
	// biome-ignore lint/suspicious/noExplicitAny: ArticleComponents と同じ
	Component: ComponentType<any>,
	props: Record<string, unknown>,
	slotHtml: string,
): ReactElement {
	return slotHtml
		? createElement(
				Component,
				props,
				createElement("div", {
					// biome-ignore lint/security/noDangerouslySetInnerHtml: ox-content が変換した記事本文の HTML を表示する
					dangerouslySetInnerHTML: { __html: slotHtml },
				}),
			)
		: createElement(Component, props);
}
