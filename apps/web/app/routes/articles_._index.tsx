import { ArticleCard } from "@kanaru0928/article-renderer";
import { Suspense } from "react";
import { Await, data, NavLink } from "react-router";
import { ARTICLE_LIST_CACHE_CONTROL } from "~/lib/cache-control";
import { cms } from "~/lib/cms.server";
import type { Route } from "./+types/articles_._index";

export async function loader() {
  // CloudFront にキャッシュさせるため、取得の失敗が 200 のレスポンスに含まれないよう取得を待ってから返す
  const articles = await cms.listArticles().catch(() => {
    throw new Response("Failed to load articles", { status: 500 });
  });

  return data(
    { articles },
    { headers: { "Cache-Control": ARTICLE_LIST_CACHE_CONTROL } },
  );
}

export function headers({ loaderHeaders, errorHeaders }: Route.HeadersArgs) {
  return errorHeaders ?? loaderHeaders;
}

export default function Articles({ loaderData }: Route.ComponentProps) {
  const { articles } = loaderData;

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(18em,1fr))] gap-4 p-6">
      <Suspense
        fallback={
          <>
            <ArticleCard skeleton />
            <ArticleCard skeleton />
            <ArticleCard skeleton />
          </>
        }
      >
        <Await resolve={articles}>
          {(resolved) =>
            resolved.map((article) => (
              <ArticleCard
                key={article.slug}
                title={article.title}
                tags={article.tags}
                createdAt={article.createdAt}
                updatedAt={article.updatedAt}
                linkTo={`/articles/${article.slug}`}
                LinkComponent={NavLink}
              />
            ))
          }
        </Await>
      </Suspense>
    </div>
  );
}
