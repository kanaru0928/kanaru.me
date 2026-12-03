import { ArticleBody, ArticleMeta } from "article-renderer";
import { renderArticle } from "article-renderer/server";
import { CmsNotFoundError, CmsValidationError } from "cms";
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

  return { article, html };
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
      <ArticleBody html={html} />
    </>
  );
}
