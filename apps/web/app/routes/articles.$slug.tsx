import { ArticleBody, ArticleMeta } from "@kanaru0928/article-renderer";
import { renderArticle } from "@kanaru0928/article-renderer/server";
import { CmsNotFoundError, CmsValidationError } from "@kanaru0928/cms";
import { data } from "react-router";
import { ARTICLE_CACHE_CONTROL } from "~/lib/cache-control";
import { cms } from "~/lib/cms.server";
import type { Route } from "./+types/articles.$slug";

export async function loader({ params }: Route.LoaderArgs) {
  const { slug } = params;

  const article = await cms
    .getArticle({ slug, includeUnpublished: false })
    .catch((error) => {
      if (
        error instanceof CmsNotFoundError ||
        error instanceof CmsValidationError
      ) {
        throw new Response("Article not found", { status: 404 });
      }
      throw error;
    });

  const { html } = await renderArticle(article.content);

  return data(
    { article, html },
    { headers: { "Cache-Control": ARTICLE_CACHE_CONTROL } },
  );
}

export function headers({ loaderHeaders, errorHeaders }: Route.HeadersArgs) {
  return errorHeaders ?? loaderHeaders;
}

export default function ArticlesSlugRoute({
  loaderData,
}: Route.ComponentProps) {
  const { article, html } = loaderData;

  return (
    <>
      <title>{article.title}</title>
      <meta property="og:title" content={article.title} />
      <meta
        property="og:image"
        content={`${import.meta.env.VITE_BASE_URL}${article.thumbnailUrl}`}
      />
      <meta property="og:type" content="article" />
      <meta property="og:description" content={"kanaru.me の投稿記事"} />
      <ArticleMeta
        createdAt={article.createdAt}
        updatedAt={article.updatedAt}
        pv={article.pv}
        tags={article.tags}
      />
      {/* 本文は div で包まれるため、prose の「最後の子要素の下マージンを 0 にする」指定を本文の最後の要素にも適用する */}
      <ArticleBody html={html} className="*:last:mb-0" />
    </>
  );
}
