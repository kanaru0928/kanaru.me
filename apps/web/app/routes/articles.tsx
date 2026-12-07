import { ArticleLayout } from "@kanaru0928/article-renderer";
import { Outlet } from "react-router";

export default function ArticlesRoute() {
  return (
    <ArticleLayout>
      <Outlet />
    </ArticleLayout>
  );
}
