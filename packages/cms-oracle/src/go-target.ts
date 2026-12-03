/**
 * Go 実装（cms/cmd/api）を起動し、HTTP で操作するアダプタ
 */
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { OracleEnvironment } from "./environment.ts";
import { startJwtIssuer } from "./jwt.ts";
import type { Target, TargetFactory, TargetResponse } from "./target.ts";

const cmsDirectory = fileURLToPath(new URL("../../../cms/", import.meta.url));
// cmd/api は PORT 環境変数に関わらず 3000 番で待ち受ける
const goPort = 3000;
const baseUrl = `http://127.0.0.1:${goPort}`;
const authorizationHeader = "KCMS-Authorization";

async function buildGoApi(outputDirectory: string): Promise<string> {
	const binary = join(outputDirectory, "cms-api");
	await promisify(execFile)("go", ["build", "-o", binary, "./cmd/api"], {
		cwd: cmsDirectory,
		env: process.env,
	});
	return binary;
}

function goEnvironment(
	env: OracleEnvironment,
	jwksUrl: string,
): NodeJS.ProcessEnv {
	const {
		AWS_PROFILE: _profile,
		AWS_SESSION_TOKEN: _sessionToken,
		AWS_ENDPOINT_URL: _endpointUrl,
		...inherited
	} = process.env;
	return {
		...inherited,
		PORT: String(goPort),
		JWKS_URL: jwksUrl,
		S3_BUCKET_NAME: env.contentBucket,
		S3_PREFIX: env.contentPrefix,
		DYNAMODB_TABLE_NAME: env.tableName,
		THUMBNAIL_S3_BUCKET_NAME: env.thumbnailBucket,
		AWS_REGION: env.region,
		AWS_ACCESS_KEY_ID: env.credentials.accessKeyId,
		AWS_SECRET_ACCESS_KEY: env.credentials.secretAccessKey,
		AWS_EC2_METADATA_DISABLED: "true",
		// config.LoadDefaultConfig はサービスごとのエンドポイント環境変数を読む
		AWS_ENDPOINT_URL_DYNAMODB: env.dynamodbEndpoint,
		// パス形式を指定する手段がないため、仮想ホスト形式（{bucket}.s3.garage.localhost）で garage に接続させる
		AWS_ENDPOINT_URL_S3: env.s3VirtualHostEndpoint,
		// Lambda と同じく UTC で日時を記録させる
		TZ: "UTC",
	};
}

async function waitForReady(process: ChildProcess): Promise<void> {
	for (let attempt = 0; attempt < 100; attempt++) {
		if (process.exitCode !== null) {
			throw new Error(`cms api exited with code ${process.exitCode}`);
		}
		try {
			await fetch(`${baseUrl}/api/articles`);
			return;
		} catch {
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
	}
	throw new Error("cms api did not become ready");
}

async function toTargetResponse(response: Response): Promise<TargetResponse> {
	const text = await response.text();
	return {
		status: response.status,
		body: text === "" ? null : JSON.parse(text),
		cacheControl: response.headers.get("Cache-Control"),
	};
}

export const createGoTarget: TargetFactory = async (env) => {
	const buildDirectory = await mkdtemp(join(tmpdir(), "cms-oracle-"));
	const binary = await buildGoApi(buildDirectory);
	const issuer = await startJwtIssuer();
	const child = spawn(binary, [], {
		env: goEnvironment(env, issuer.jwksUrl),
		// リクエストログは不要なため捨て、エラー出力のみ表示する
		stdio: ["ignore", "ignore", "inherit"],
	});
	try {
		await waitForReady(child);
	} catch (error) {
		child.kill("SIGTERM");
		await issuer.close();
		throw error;
	}

	const request = async (
		method: string,
		path: string,
		authenticated: boolean,
		body?: unknown,
	): Promise<TargetResponse> => {
		const headers: Record<string, string> = {};
		if (authenticated) {
			headers[authorizationHeader] = `Bearer ${issuer.signToken()}`;
		}
		if (body !== undefined) {
			headers["Content-Type"] = "application/json";
		}
		const response = await fetch(`${baseUrl}${path}`, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		return toTargetResponse(response);
	};

	const target: Target = {
		listArticles: ({ authenticated, query }) => {
			const search = new URLSearchParams(query).toString();
			return request(
				"GET",
				`/api/articles${search === "" ? "" : `?${search}`}`,
				authenticated,
			);
		},
		readArticle: ({ authenticated, slug }) =>
			request(
				"GET",
				`/api/articles/${encodeURIComponent(slug)}`,
				authenticated,
			),
		upsertArticle: ({ slug, body }) =>
			request("PUT", `/api/articles/${encodeURIComponent(slug)}`, true, body),
		deleteArticle: ({ slug }) =>
			request("DELETE", `/api/articles/${encodeURIComponent(slug)}`, true),
		createThumbnailUploadUrl: ({ body }) =>
			request("POST", "/api/thumbnails/upload-url", true, body),
		close: async () => {
			if (child.exitCode === null && child.signalCode === null) {
				const exited = new Promise((resolve) => child.once("exit", resolve));
				child.kill("SIGTERM");
				await exited;
			}
			await issuer.close();
			await rm(buildDirectory, { recursive: true, force: true });
		},
	};
	return target;
};
