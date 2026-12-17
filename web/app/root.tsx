import { MDXProvider } from "@mdx-js/react";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLocation,
  useNavigation,
} from "react-router";
import type { Route } from "./+types/root";
import "katex/dist/katex.min.css";
import "./app.css";
import { mdxComponents } from "./features/mdx/mdx-components";
import { NavbarProvider } from "./features/navbar/components/NavbarProvider";
import { useTypekit } from "./hooks/useTypekit";
import "devicon/devicon.min.css";
import { GlobalNavigating } from "./features/global/components/GlobalNavigating";

export function Layout({ children }: { children: React.ReactNode }) {
  useTypekit();

  const location = useLocation();

  return (
    <html lang="ja" prefix="og: https://ogp.me/ns#">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:site" content="@kanaru0928" />
        <meta name="twitter:creator" content="@kanaru0928" />
        <meta property="og:site_name" content="kanaru.me" />
        <meta
          property="og:url"
          content={`${import.meta.env.VITE_BASE_URL}${location.pathname}`}
        />
        <Meta />
        <link
          rel="apple-touch-icon"
          sizes="180x180"
          href="/apple-touch-icon.png"
        />
        <link
          rel="icon"
          type="image/png"
          sizes="32x32"
          href="/favicon-32x32.png"
        />
        <link
          rel="icon"
          type="image/png"
          sizes="16x16"
          href="/favicon-16x16.png"
        />
        <link rel="manifest" href="/site.webmanifest" />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  const location = useLocation();
  const navigation = useNavigation();
  const drawerDefaultOpen = location.pathname !== "/";

  return (
    <NavbarProvider defaultOpen={drawerDefaultOpen}>
      <MDXProvider components={mdxComponents}>
        {Boolean(navigation.location) && <GlobalNavigating />}
        <Outlet />
      </MDXProvider>
    </NavbarProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  let message = "Oops!";
  let details = "An unexpected error occurred.";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "404" : "Error";
    details =
      error.status === 404
        ? "The requested page could not be found."
        : error.statusText || details;
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="container mx-auto p-4 pt-16">
      <h1>{message}</h1>
      <p>{details}</p>
      {stack && (
        <pre className="w-full overflow-x-auto p-4">
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
}
