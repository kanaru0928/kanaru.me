import mdx from "@mdx-js/rollup";
import { reactRouter } from "@react-router/dev/vite";
import rehypeShiki from "@shikijs/rehype";
import tailwindcss from "@tailwindcss/vite";
import rehypeKatex from "rehype-katex";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { defineConfig } from "vite";
import { remarkLinkCard } from "./app/features/mdx/plugins/remark-link-card.ts";

export default defineConfig(({ command }) => ({
  environments: {
    ssr: {
      build: {
        rolldownOptions: { input: "./server/app.ts" },
      },
      resolve:
        command === "build"
          ? {
              noExternal: true,
              external: [
                "compression",
                "express",
                "httpmorgan",
              ]
            }
          : undefined,
    },
  },
  plugins: [
    mdx({
      remarkPlugins: [remarkFrontmatter, remarkGfm, remarkMath, remarkLinkCard],
      rehypePlugins: [
        rehypeKatex,
        [rehypeShiki, { theme: "catppuccin-mocha" }],
      ],
      providerImportSource: "@mdx-js/react",
    }),
    tailwindcss(),
    reactRouter(),
  ],
  resolve: {
    tsconfigPaths: true,
  },
}));
