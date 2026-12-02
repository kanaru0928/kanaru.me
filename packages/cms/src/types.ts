/**
 * サービス API の入出力の型
 */
import type { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import type { S3Client } from "@aws-sdk/client-s3";

export interface CmsConfig {
	dynamodb: DynamoDBClient;
	/** 本文とサムネイルの両方のバケットに使う */
	s3: S3Client;
	tableName: string;
	/** 本文のバケット */
	contentBucket: string;
	/** 本文のキーの接頭辞（例: "contents/"）。記事ごとのキーの前にそのまま付ける */
	contentPrefix: string;
	/** サムネイルのバケット */
	thumbnailBucket: string;
}

export type ArticleStatus = "published" | "unpublished";

export type SortOrder = "asc" | "desc";

export interface ArticleMetadata {
	slug: string;
	title: string;
	source: string;
	status: ArticleStatus;
	pv: number;
	/** RFC3339、秒精度、UTC（例: 2026-01-01T00:00:00Z） */
	createdAt: string;
	updatedAt: string;
	tags: string[];
	thumbnailUrl: string;
}

export interface ArticleDetail extends ArticleMetadata {
	content: string;
}

export interface ArticleWithContentUrl extends ArticleMetadata {
	/** 本文を取得する（GET のみの）事前署名 URL */
	contentUrl: string;
}

export interface ListArticlesInput {
	/** 空文字列は絞り込みなしとして扱う */
	tag?: string;
	/** 既定は published */
	status?: ArticleStatus;
	/** 1〜100。既定は 10 */
	limit?: number;
	/** 更新日時の並び順。既定は desc */
	order?: SortOrder;
}

export interface GetArticleInput {
	slug: string;
	/** false（既定）の場合、非公開記事は存在しない記事と同じく CmsNotFoundError になる */
	includeUnpublished?: boolean;
}

export interface UpsertArticleInput {
	slug: string;
	title: string;
	contentBody: string;
	source: string;
	status: ArticleStatus;
	tags: string[];
	thumbnailUrl: string;
	/**
	 * 作成日時（RFC3339）。指定した場合は作成・更新とも上書きし、UTC 秒精度に正規化して保存する。
	 * 省略した場合は、作成時は現在時刻、更新時は既存の値を保持する
	 */
	createdAt?: string;
}

export interface UpsertArticleOutput {
	/** 新規作成の場合は true、既存の記事の更新の場合は false */
	created: boolean;
	article: ArticleMetadata;
}

export interface DeleteArticleInput {
	slug: string;
}

export interface CreateThumbnailUploadUrlInput {
	contentType: string;
	/** 画像の MD5 ハッシュ（16 進数） */
	md5: string;
}

export interface ThumbnailUploadUrl {
	/** PUT で Content-Type と Content-MD5 を指定してアップロードする事前署名 URL */
	uploadUrl: string;
	/** アップロード後に配信されるパス */
	url: string;
}
