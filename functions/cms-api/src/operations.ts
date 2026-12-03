import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import {
	type CmsOperations,
	createCms,
	createOperations,
} from "@kanaru0928/cms";

function getRequiredEnv(name: string): string {
	const value = process.env[name];
	if (!value) {
		throw new Error(`Environment variable ${name} is not set`);
	}
	return value;
}

/** 環境変数（apps/web の cms.server.ts と同じ CMS_*）から操作層を作る */
export function createOperationsFromEnv(): CmsOperations {
	return createOperations(
		createCms({
			dynamodb: new DynamoDBClient(),
			s3: new S3Client(),
			tableName: getRequiredEnv("CMS_TABLE_NAME"),
			contentBucket: getRequiredEnv("CMS_CONTENT_BUCKET"),
			contentPrefix: getRequiredEnv("CMS_CONTENT_PREFIX"),
			thumbnailBucket: getRequiredEnv("CMS_THUMBNAIL_BUCKET"),
		}),
	);
}
