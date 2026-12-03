import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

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
                // napi のネイティブバイナリ（.node）はバンドルできないため、実行時に node_modules から読み込む
                "@ox-content/napi",
              ]
            }
          : undefined,
    },
  },
  plugins: [
    tailwindcss(),
    reactRouter(),
  ],
  resolve: {
    tsconfigPaths: true,
  },
}));
