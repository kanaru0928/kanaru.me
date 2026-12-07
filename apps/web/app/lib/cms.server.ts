import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { createCms } from "@kanaru0928/cms";

function getRequiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Environment variable ${name} is not set`);
  }
  return value;
}

// エンドポイントや認証情報は AWS SDK の既定の解決方法（AWS_ENDPOINT_URL_DYNAMODB / AWS_ENDPOINT_URL_S3 など）に従う
export const cms = createCms({
  dynamodb: new DynamoDBClient(),
  s3: new S3Client(),
  tableName: getRequiredEnv("CMS_TABLE_NAME"),
  contentBucket: getRequiredEnv("CMS_CONTENT_BUCKET"),
  contentPrefix: getRequiredEnv("CMS_CONTENT_PREFIX"),
  thumbnailBucket: getRequiredEnv("CMS_THUMBNAIL_BUCKET"),
});
