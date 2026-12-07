import compression from "compression";
import express from "express";
import morgan from "morgan";

// Short-circuit the type-checking of the built output.
const BUILD_PATH = "./build/server/index.js";
const DEVELOPMENT = process.env.NODE_ENV === "development";
// Lambda Web Functions では AWS_LAMBDA_HTTP_ENDPOINT（host:port）で待ち受ける。ローカルでは設定されないため PORT を使う
const [HOST, PORT] = process.env.AWS_LAMBDA_HTTP_ENDPOINT
  ? parseHttpEndpoint(process.env.AWS_LAMBDA_HTTP_ENDPOINT)
  : [undefined, Number.parseInt(process.env.PORT || "8080", 10)];

/**
 * host:port 形式のアドレスを分解する（host が IPv6 の場合も末尾の : で分ける）
 * @param {string} endpoint
 * @returns {[string, number]}
 */
function parseHttpEndpoint(endpoint) {
  const separator = endpoint.lastIndexOf(":");
  return [
    endpoint.slice(0, separator).replace(/^\[(.*)\]$/, "$1"),
    Number.parseInt(endpoint.slice(separator + 1), 10),
  ];
}

async function loadGitHubTokenFromSSM() {
  if (process.env.GITHUB_TOKEN) {
    return;
  }

  // 開発時のみ使うため、本番のデプロイ物に含めないよう動的に読み込む
  const { GetParameterCommand, SSMClient } = await import(
    "@aws-sdk/client-ssm"
  );
  const name = `/kanaru.me-v2/${process.env.ENVIRONMENT_NAME}/github-token`;

  try {
    const response = await new SSMClient().send(
      new GetParameterCommand({ Name: name, WithDecryption: true }),
    );
    process.env.GITHUB_TOKEN = response.Parameter?.Value;
    console.log(`Loaded GITHUB_TOKEN from SSM Parameter Store: ${name}`);
  } catch (error) {
    console.error(`Failed to get SSM parameter "${name}":`, error);
  }
}

const app = express();

app.use(compression());
app.disable("x-powered-by");

if (DEVELOPMENT) {
  console.log("Starting development server");
  const viteDevServer = await import("vite").then((vite) =>
    vite.createServer({
      server: { middlewareMode: true },
    })
  );
  // .env は Vite の起動時に読み込まれるため、その後に取得する
  await loadGitHubTokenFromSSM();
  app.use(viteDevServer.middlewares);
  app.use(async (req, res, next) => {
    try {
      const source = await viteDevServer.ssrLoadModule("./server/app.ts");
      return await source.app(req, res, next);
    } catch (error) {
      if (typeof error === "object" && error instanceof Error) {
        viteDevServer.ssrFixStacktrace(error);
      }
      next(error);
    }
  });
} else {
  console.log("Starting production server");
  app.use(morgan("tiny"));
  app.use(await import(BUILD_PATH).then((mod) => mod.app));
}

app.listen(PORT, HOST, () => {
  console.log(`Server is running on http://${HOST ?? "localhost"}:${PORT}`);
});
