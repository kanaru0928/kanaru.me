/**
 * 記事の本文（S3）。Go の content.S3Repository と同じキー・ヘッダー
 */
import {
	DeleteObjectsCommand,
	GetObjectCommand,
	PutObjectCommand,
	paginateListObjectsV2,
	type S3Client,
	S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const contentCacheControl = "public, max-age=0, s-maxage=3600";
const contentType = "text/markdown; charset=utf-8";

export class ContentRepository {
	readonly #client: S3Client;
	readonly #bucketName: string;
	readonly #prefix: string;

	constructor(client: S3Client, bucketName: string, prefix: string) {
		this.#client = client;
		this.#bucketName = bucketName;
		this.#prefix = prefix;
	}

	#fullKey(key: string): string {
		return this.#prefix + key;
	}

	async putTextContent(key: string, content: string): Promise<void> {
		try {
			await this.#client.send(
				new PutObjectCommand({
					Bucket: this.#bucketName,
					Key: this.#fullKey(key),
					Body: content,
					// 本文は immutable なため、CDN では長くキャッシュする
					CacheControl: contentCacheControl,
					ContentType: contentType,
					// 本文は immutable なため、既存のキーは上書きしない
					IfNoneMatch: "*",
				}),
			);
		} catch (error) {
			// キーは本文のハッシュから決まるため、既に存在する場合は同じ本文が保存されている
			if (
				error instanceof S3ServiceException &&
				error.name === "PreconditionFailed"
			) {
				return;
			}
			throw error;
		}
	}

	async getTextContent(key: string): Promise<string> {
		const output = await this.#client.send(
			new GetObjectCommand({
				Bucket: this.#bucketName,
				Key: this.#fullKey(key),
			}),
		);
		return (await output.Body?.transformToString("utf-8")) ?? "";
	}

	/** 本文を取得する（GET のみの）事前署名 URL */
	presignGetTextContent(key: string, expiresIn: number): Promise<string> {
		return getSignedUrl(
			this.#client,
			new GetObjectCommand({
				Bucket: this.#bucketName,
				Key: this.#fullKey(key),
			}),
			{ expiresIn },
		);
	}

	async deleteContentsByPrefix(prefix: string): Promise<void> {
		// ListObjectsV2 は 1 ページ最大 1000 件で、DeleteObjects の上限と一致する
		for await (const page of paginateListObjectsV2(
			{ client: this.#client },
			{ Bucket: this.#bucketName, Prefix: this.#fullKey(prefix) },
		)) {
			const objects = (page.Contents ?? []).map((object) => ({
				Key: object.Key,
			}));
			if (objects.length === 0) {
				continue;
			}
			const output = await this.#client.send(
				new DeleteObjectsCommand({
					Bucket: this.#bucketName,
					Delete: { Objects: objects, Quiet: true },
				}),
			);
			if (output.Errors !== undefined && output.Errors.length > 0) {
				throw new Error(
					`failed to delete ${output.Errors.length} contents: ${output.Errors[0].Message}`,
				);
			}
		}
	}
}
