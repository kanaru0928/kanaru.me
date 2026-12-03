/**
 * TS 実装（packages/cms）の操作層を直接呼ぶアダプタ
 */
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import {
	type CmsOperations,
	createCms,
	createOperations,
} from "@kanaru0928/cms";
import type { OracleEnvironment } from "./environment.ts";
import type { Target, TargetFactory, TargetResponse } from "./target.ts";

function toTargetResponse(response: {
	status: number;
	body: unknown;
	headers: Record<string, string>;
}): TargetResponse {
	return {
		status: response.status,
		// HTTP で返す場合と同じ値にするため、JSON を経由する
		body: JSON.parse(JSON.stringify(response.body)),
		cacheControl: response.headers["Cache-Control"] ?? null,
	};
}

/** 詳細取得の contentUrl から本文を取得して content に埋め、contentUrl を取り除く */
export async function embedContent(
	response: TargetResponse,
): Promise<TargetResponse> {
	if (response.status !== 200) {
		return response;
	}
	const { contentUrl, ...rest } = response.body as { contentUrl: string };
	const content = await fetch(contentUrl);
	if (!content.ok) {
		throw new Error(`failed to fetch content: ${content.status}`);
	}
	return { ...response, body: { ...rest, content: await content.text() } };
}

export function createTsOperations(env: OracleEnvironment): CmsOperations {
	const cms = createCms({
		dynamodb: new DynamoDBClient({
			region: env.region,
			endpoint: env.dynamodbEndpoint,
			credentials: env.credentials,
		}),
		s3: new S3Client({
			region: env.region,
			endpoint: env.s3Endpoint,
			forcePathStyle: true,
			credentials: env.credentials,
		}),
		tableName: env.tableName,
		contentBucket: env.contentBucket,
		contentPrefix: env.contentPrefix,
		thumbnailBucket: env.thumbnailBucket,
	});
	return createOperations(cms);
}

export const createTsTarget: TargetFactory = async (env) => {
	const operations = createTsOperations(env);
	const json = (body: unknown) =>
		body === undefined ? undefined : JSON.stringify(body);

	const target: Target = {
		listArticles: async ({ authenticated, query }) =>
			toTargetResponse(await operations.listArticles({ authenticated, query })),
		readArticle: async ({ authenticated, slug }) =>
			embedContent(
				toTargetResponse(await operations.readArticle({ authenticated, slug })),
			),
		upsertArticle: async ({ slug, body }) =>
			toTargetResponse(
				await operations.upsertArticle({ slug, body: json(body) }),
			),
		deleteArticle: async ({ slug }) =>
			toTargetResponse(await operations.deleteArticle({ slug })),
		createThumbnailUploadUrl: async ({ body }) =>
			toTargetResponse(
				await operations.createThumbnailUploadUrl({ body: json(body) }),
			),
		close: async () => {},
	};
	return target;
};
