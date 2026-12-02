/**
 * サムネイルのアップロード URL（S3 の事前署名 URL）。Go の thumbnail.S3Repository と同じキー・署名対象
 */
import { PutObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const uploadUrlExpires = 5 * 60;

export interface PresignPutThumbnailProps {
	key: string;
	contentType: string;
	/** Content-MD5 ヘッダーの値（Base64） */
	contentMd5: string;
}

export class ThumbnailRepository {
	readonly #client: S3Client;
	readonly #bucketName: string;

	constructor(client: S3Client, bucketName: string) {
		this.#client = client;
		this.#bucketName = bucketName;
	}

	presignPutThumbnail(props: PresignPutThumbnailProps): Promise<string> {
		const command = new PutObjectCommand({
			Bucket: this.#bucketName,
			Key: props.key,
			ContentType: props.contentType,
			ContentMD5: props.contentMd5,
		});
		// SDK は既定で空の本文のチェックサム（x-amz-checksum-crc32 など）を URL に含め、実際の画像のアップロードが拒否されるため取り除く。
		// 本文の検証は Content-MD5 で行う
		command.middlewareStack.add(
			(next) => async (args) => {
				const request = args.request as { headers?: Record<string, string> };
				for (const name of Object.keys(request.headers ?? {})) {
					const lower = name.toLowerCase();
					if (
						lower.startsWith("x-amz-checksum-") ||
						lower === "x-amz-sdk-checksum-algorithm"
					) {
						delete request.headers?.[name];
					}
				}
				return next(args);
			},
			// flexibleChecksumsMiddleware（build、normal）の後に実行する
			{ step: "build", priority: "low", name: "removeChecksumHeaders" },
		);
		return getSignedUrl(this.#client, command, {
			expiresIn: uploadUrlExpires,
			// Content-Type と Content-MD5 を署名に含め、指定した Content-Type 以外や MD5 と一致しない本文のアップロードを拒否する
			signableHeaders: new Set(["content-type", "content-md5"]),
		});
	}
}
