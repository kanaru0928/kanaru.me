import { ArticleCard } from "article-renderer";
import { Suspense } from "react";
import { Await, NavLink } from "react-router";
import { cms } from "~/lib/cms.server";
import type { Route } from "./+types/articles_._index";

export async function loader() {
  const articles = cms.listArticles().catch(() => {
    throw new Response("Failed to load articles", { status: 500 });
  });

  return { articles };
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
