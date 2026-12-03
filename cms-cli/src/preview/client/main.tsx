/**
 * プレビューのクライアント（記事一覧と記事詳細）
 *
 * 記事一覧・記事のモジュールは cms-preview プラグインが生成し、HMR で更新されると
 * window のイベントで新しい内容を受け取って再描画する
 */
import {
	ArticleBody,
	ArticleCard,
	type ArticleCardLinkComponent,
	ArticleLayout,
	ArticleMeta,
} from "@kanaru0928/article-renderer";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
	ARTICLE_UPDATE_EVENT,
	ARTICLES_UPDATE_EVENT,
	type PreviewArticle,
	type PreviewArticleEntry,
} from "../modules.js";

const ARTICLE_PATH_PREFIX = "/articles/";

function navigate(to: string) {
	window.history.pushState(null, "", to);
	window.dispatchEvent(new PopStateEvent("popstate"));
	window.scrollTo(0, 0);
}

function usePathname(): string {
	const [pathname, setPathname] = useState(window.location.pathname);
	useEffect(() => {
		const update = () => setPathname(window.location.pathname);
		window.addEventListener("popstate", update);
		return () => window.removeEventListener("popstate", update);
	}, []);
	return pathname;
}

/** HMR で送られてくる値を購読する */
function useHotValue<T>(
	eventName: string,
	initial: T,
): [T, (value: T) => void] {
	const [value, setValue] = useState(initial);
	useEffect(() => {
		const update = (event: Event) => setValue((event as CustomEvent<T>).detail);
		window.addEventListener(eventName, update);
		return () => window.removeEventListener(eventName, update);
	}, [eventName]);
	return [value, setValue];
}

const PreviewLink: ArticleCardLinkComponent = ({ to, children }) => (
	<a
		href={to}
		onClick={(event) => {
			if (event.metaKey || event.ctrlKey || event.shiftKey) return;
			event.preventDefault();
			navigate(to);
		}}
	>
		{children({ isPending: false })}
	</a>
);

function App({ initialArticles }: { initialArticles: PreviewArticleEntry[] }) {
	const pathname = usePathname();
	const [articles] = useHotValue(ARTICLES_UPDATE_EVENT, initialArticles);

	const slug = pathname.startsWith(ARTICLE_PATH_PREFIX)
		? decodeURIComponent(pathname.slice(ARTICLE_PATH_PREFIX.length))
		: undefined;

	return (
		<div className="flex min-h-screen flex-col">
			<nav className="navbar bg-base-300/30 sticky top-0 z-40 px-4 shadow-sm backdrop-blur-md">
				<PreviewLink to="/">
					{() => (
						<span className="btn btn-ghost text-xl normal-case">
							cms-cli preview
						</span>
					)}
				</PreviewLink>
			</nav>
			<div className="flex-1">
				{slug === undefined ? (
					<ArticleList articles={articles} />
				) : (
					<ArticlePage
						entry={articles.find((article) => article.slug === slug)}
					/>
				)}
			</div>
		</div>
	);
}

function ArticleList({ articles }: { articles: PreviewArticleEntry[] }) {
	useEffect(() => {
		document.title = "cms-cli preview";
	}, []);

	if (articles.length === 0) {
		return <p className="p-6">記事ファイル（.md / .mdx）がありません</p>;
	}

	return (
		<div className="grid grid-cols-[repeat(auto-fit,minmax(18em,1fr))] gap-4 p-6">
			{articles.map((article) => (
				<ArticleCard
					key={article.file}
					title={article.title}
					tags={article.tags}
					createdAt={article.createdAt}
					updatedAt={article.updatedAt}
					linkTo={`${ARTICLE_PATH_PREFIX}${encodeURIComponent(article.slug)}`}
					LinkComponent={PreviewLink}
				/>
			))}
		</div>
	);
}

function ArticlePage({ entry }: { entry: PreviewArticleEntry | undefined }) {
	const [article, setArticle] = useHotValue<PreviewArticle | undefined>(
		ARTICLE_UPDATE_EVENT,
		undefined,
	);
	const [error, setError] = useState<string>();

	// 記事モジュールは表示するときに読み込む。以降の変更は HMR のイベントで受け取る
	const file = entry?.file;
	const load = entry?.load;
	// biome-ignore lint/correctness/useExhaustiveDependencies: load は一覧の更新で作り直されるため、ファイルが変わったときだけ読み込む
	useEffect(() => {
		if (!load) return;
		let cancelled = false;
		setError(undefined);
		load()
			.then((mod) => {
				if (!cancelled) setArticle(mod.article);
			})
			.catch((reason: unknown) => {
				if (!cancelled) setError(String(reason));
			});
		return () => {
			cancelled = true;
		};
	}, [file]);

	useEffect(() => {
		if (article && article.file === file) document.title = article.title;
	}, [article, file]);

	if (!entry) {
		return <p className="p-6">記事が見つかりません</p>;
	}
	if (error) {
		return <p className="text-error p-6">{error}</p>;
	}
	// 別の記事の HMR 更新は無視する
	if (!article || article.file !== entry.file) {
		return null;
	}

	const warnings = [
		...article.errors,
		...article.unknownComponents.map(
			(name) => `登録されていないコンポーネント: ${name}`,
		),
	];

	return (
		<ArticleLayout>
			{warnings.length > 0 && (
				<div role="alert" className="alert alert-warning not-prose mb-8">
					<ul>
						{warnings.map((warning) => (
							<li key={warning}>{warning}</li>
						))}
					</ul>
				</div>
			)}
			<ArticleMeta
				createdAt={article.createdAt}
				updatedAt={article.updatedAt}
				pv={0}
				tags={article.tags}
			/>
			{/* web の記事ページと同じく、本文の最後の要素の下マージンを 0 にする */}
			<ArticleBody html={article.html} className="*:last:mb-0" />
		</ArticleLayout>
	);
}

export function mount(
	container: HTMLElement,
	initialArticles: PreviewArticleEntry[],
) {
	createRoot(container).render(
		<StrictMode>
			<App initialArticles={initialArticles} />
		</StrictMode>,
	);
}
