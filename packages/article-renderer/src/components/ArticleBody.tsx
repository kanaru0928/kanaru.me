import { initIslands } from "@ox-content/islands";
import { useEffect, useId } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import {
	type ArticleComponents,
	articleComponents,
	createIslandElement,
} from "../islands/registry.ts";

export type ArticleBodyProps = {
	/** `renderArticle` が返した HTML */
	html: string;
	/** 追加で登録するコンポーネント。`renderArticle` に渡したものと揃える */
	components?: ArticleComponents;
	className?: string;
};

/** ハイドレート済みの island。StrictMode で effect が再実行されても二重にハイドレートしないために使う */
const hydratedRoots = new Map<HTMLElement, Root>();

/**
 * 記事本文を表示し、埋め込まれたコンポーネント（island）だけをハイドレートする
 */
export function ArticleBody({ html, components, className }: ArticleBodyProps) {
	const id = useId();

	useEffect(() => {
		if (!html) return;
		const registry = { ...articleComponents, ...components };

		const controller = initIslands(
			(element, props) => {
				if (hydratedRoots.has(element)) return;
				const Component = registry[element.dataset.oxIsland ?? ""];
				// 未登録のコンポーネントはサーバーの出力のまま残す
				if (!Component) return;

				// サーバーで描画済みの island は子の HTML を data-ox-content に退避している
				const slotHtml = element.dataset.oxContent ?? "";
				hydratedRoots.set(
					element,
					hydrateRoot(element, createIslandElement(Component, props, slotHtml)),
				);
			},
			{
				selector: `[data-article-body="${id}"] [data-ox-island][data-ox-ssr="true"]`,
			},
		);

		return () => {
			controller.destroy();
			// 親の commit 中に同期的に unmount すると React が警告するため遅らせ、
			// 本文の差し替えやアンマウントで DOM から外れた island だけを片付ける
			setTimeout(() => {
				for (const [element, root] of hydratedRoots) {
					if (element.isConnected) continue;
					root.unmount();
					hydratedRoots.delete(element);
				}
			});
		};
	}, [html, components, id]);

	return (
		<div
			data-article-body={id}
			className={className}
			// biome-ignore lint/security/noDangerouslySetInnerHtml: renderArticle が生成した HTML を表示する
			dangerouslySetInnerHTML={{ __html: html }}
		/>
	);
}
