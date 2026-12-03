import { layout, type RouteConfig, route } from "@react-router/dev/routes";
import { flatRoutes } from "@react-router/fs-routes";

export default [
  ...(await flatRoutes({
    ignoredRouteFiles: ["**/articles.tsx", "**/articles.$slug.tsx"],
  })),
  layout("./routes/articles.tsx", [
    route("/articles/:slug", "./routes/articles.$slug.tsx"),
  ]),
] satisfies RouteConfig;
