/**
 * 記事のメタデータ（DynamoDB）。Go の metadata.DynamoDBRepository と同じキー設計・属性・トランザクション
 *
 * - 記事ベース: slug + item_type "ARTICLE"、filter_tag "#ALL"
 * - タグアイテム: slug + item_type "TAG#{tag}"、filter_tag "{tag}"（記事ベース固有の pv / thumbnail_url は持たない）
 * - 一覧は GSI（status + filter_tag、updated_at）で取得する
 */
import {
	type AttributeValue,
	BatchGetItemCommand,
	type BatchGetItemCommandOutput,
	type DynamoDBClient,
	GetItemCommand,
	type KeysAndAttributes,
	QueryCommand,
	type TransactWriteItem,
	TransactWriteItemsCommand,
} from "@aws-sdk/client-dynamodb";
import { CmsNotFoundError } from "./errors.ts";
import type { ArticleStatus, SortOrder } from "./types.ts";

const gsiStatusTagUpdatedAt = "GSI_StatusTag_UpdatedAt";
const itemTypeArticle = "ARTICLE";
const itemTypeTag = "TAG";
const tagAll = "#ALL";
const batchGetRetryBaseDelay = 50;

export interface ArticleRecord {
	slug: string;
	status: ArticleStatus;
	title: string;
	source: string;
	contentKey: string;
	tags: string[];
	updatedAt: string;
	createdAt: string;
	pv: number;
	thumbnailUrl: string;
}

export interface PutArticleRecord {
	slug: string;
	title: string;
	source: string;
	contentKey: string;
	status: ArticleStatus;
	tags: string[];
	thumbnailUrl: string;
	/** 保存する形式に正規化済みの作成日時。undefined の場合は既存の値を保持し、無ければ現在時刻にする */
	createdAt: string | undefined;
	/** 更新日時（作成日時を指定しない新規作成では作成日時にもなる） */
	now: string;
}

export interface ListArticlesQuery {
	/** 空文字列は絞り込みなし */
	tag: string;
	status: ArticleStatus;
	limit: number;
	order: SortOrder;
}

function articleKey(slug: string, itemType: string) {
	return { slug: { S: slug }, item_type: { S: itemType } };
}

function tagItemType(tag: string): string {
	return `${itemTypeTag}#${tag}`;
}

function sleep(milliseconds: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** Go の attributevalue.UnmarshalMap と同じく、属性が無い場合はゼロ値にする */
function toArticleRecord(item: Record<string, AttributeValue>): ArticleRecord {
	return {
		slug: item.slug?.S ?? "",
		status: (item.status?.S ?? "") as ArticleStatus,
		title: item.title?.S ?? "",
		source: item.source?.S ?? "",
		contentKey: item.content_key?.S ?? "",
		tags: item.tags?.SS ?? [],
		updatedAt: item.updated_at?.S ?? "",
		createdAt: item.created_at?.S ?? "",
		pv: item.pv?.N === undefined ? 0 : Number(item.pv.N),
		thumbnailUrl: item.thumbnail_url?.S ?? "",
	};
}

export class MetadataRepository {
	readonly #client: DynamoDBClient;
	readonly #tableName: string;

	constructor(client: DynamoDBClient, tableName: string) {
		this.#client = client;
		this.#tableName = tableName;
	}

	/** 記事が存在しない場合は CmsNotFoundError */
	async getArticleTags(slug: string): Promise<string[]> {
		const output = await this.#client.send(
			new GetItemCommand({
				TableName: this.#tableName,
				Key: articleKey(slug, itemTypeArticle),
				ProjectionExpression: "tags",
			}),
		);
		if (output.Item === undefined) {
			throw new CmsNotFoundError("Article", slug);
		}
		return output.Item.tags?.SS ?? [];
	}

	/** 作成した場合は true、更新した場合は false を返す */
	async putArticle(record: PutArticleRecord): Promise<boolean> {
		let existingTags: string[] | undefined;
		try {
			existingTags = await this.getArticleTags(record.slug);
		} catch (error) {
			if (!(error instanceof CmsNotFoundError)) {
				throw error;
			}
		}

		// 孤立するタグアイテムは削除する必要がある
		const tagsToRemove =
			existingTags?.filter((tag) => !record.tags.includes(tag)) ?? [];

		const commonNames = {
			"#status": "status",
			"#filter_tag": "filter_tag",
			"#title": "title",
			"#source": "source",
			"#content_key": "content_key",
			"#tags": "tags",
			"#updated_at": "updated_at",
			"#created_at": "created_at",
		};
		const commonValues: Record<string, AttributeValue> = {
			":status": { S: record.status },
			":title": { S: record.title },
			":source": { S: record.source },
			":content_key": { S: record.contentKey },
			":tags": { SS: record.tags },
			":updated_at": { S: record.now },
		};

		// 作成日時を指定した場合のみ記事ベースの作成日時を上書きする
		const articleCreatedAt =
			record.createdAt === undefined
				? "#created_at = if_not_exists(#created_at, :created_at)"
				: "#created_at = :created_at";

		const transactItems: TransactWriteItem[] = [
			{
				Update: {
					TableName: this.#tableName,
					Key: articleKey(record.slug, itemTypeArticle),
					UpdateExpression: `
						SET #status = :status,
							#filter_tag = :filter_tag,
							#title = :title,
							#source = :source,
							#content_key = :content_key,
							#tags = :tags,
							#updated_at = :updated_at,
							${articleCreatedAt},
							#pv = if_not_exists(#pv, :pv),
							#thumbnail_url = :thumbnail_url
					`,
					ExpressionAttributeNames: {
						...commonNames,
						"#pv": "pv",
						"#thumbnail_url": "thumbnail_url",
					},
					ExpressionAttributeValues: {
						...commonValues,
						":filter_tag": { S: tagAll },
						":created_at": { S: record.createdAt ?? record.now },
						":pv": { N: "0" },
						":thumbnail_url": { S: record.thumbnailUrl },
					},
				},
			},
			// タグアイテムの作成日時は既存データと同じ形式（初回の書き込み時刻）のまま書き込む。
			// 一覧で返す作成日時は記事ベースから補完する
			...record.tags.map(
				(tag): TransactWriteItem => ({
					Update: {
						TableName: this.#tableName,
						Key: articleKey(record.slug, tagItemType(tag)),
						UpdateExpression: `
							SET #status = :status,
								#filter_tag = :filter_tag,
								#title = :title,
								#source = :source,
								#content_key = :content_key,
								#tags = :tags,
								#updated_at = :updated_at,
								#created_at = if_not_exists(#created_at, :created_at)
						`,
						ExpressionAttributeNames: commonNames,
						ExpressionAttributeValues: {
							...commonValues,
							":filter_tag": { S: tag },
							":created_at": { S: record.now },
						},
					},
				}),
			),
			...tagsToRemove.map(
				(tag): TransactWriteItem => ({
					Delete: {
						TableName: this.#tableName,
						Key: articleKey(record.slug, tagItemType(tag)),
					},
				}),
			),
		];

		await this.#client.send(
			new TransactWriteItemsCommand({ TransactItems: transactItems }),
		);

		return existingTags === undefined;
	}

	async listArticles(query: ListArticlesQuery): Promise<ArticleRecord[]> {
		const output = await this.#client.send(
			new QueryCommand({
				TableName: this.#tableName,
				IndexName: gsiStatusTagUpdatedAt,
				KeyConditionExpression:
					"#status = :status AND #filter_tag = :filter_tag",
				ExpressionAttributeNames: {
					"#status": "status",
					"#filter_tag": "filter_tag",
				},
				ExpressionAttributeValues: {
					":status": { S: query.status },
					":filter_tag": { S: query.tag === "" ? tagAll : query.tag },
				},
				ScanIndexForward: query.order === "asc",
				Limit: query.limit,
			}),
		);

		const articles = (output.Items ?? []).map(toArticleRecord);

		// タグアイテムは記事ベース固有のフィールドを持たず、作成日時も記事ベースと異なりうるため、記事ベースから補完する
		if (query.tag !== "" && articles.length > 0) {
			const articleBases = await this.#batchGetArticleBases(
				articles.map((article) => article.slug),
			);
			for (const article of articles) {
				const articleBase = articleBases.get(article.slug);
				if (articleBase !== undefined) {
					article.pv = articleBase.pv;
					article.thumbnailUrl = articleBase.thumbnailUrl;
					article.createdAt = articleBase.createdAt;
				}
			}
		}

		return articles;
	}

	/**
	 * 記事ベース固有のフィールドと作成日時を slug ごとに取得する。
	 * BatchGetItem は 1 回 100 件までだが、listArticles の limit も 100 件までなので分割しない
	 */
	async #batchGetArticleBases(
		slugs: string[],
	): Promise<Map<string, ArticleRecord>> {
		let requestItems: Record<string, KeysAndAttributes> | undefined = {
			[this.#tableName]: {
				Keys: slugs.map((slug) => articleKey(slug, itemTypeArticle)),
				ProjectionExpression: "#slug, #pv, #thumbnail_url, #created_at",
				ExpressionAttributeNames: {
					"#slug": "slug",
					"#pv": "pv",
					"#thumbnail_url": "thumbnail_url",
					"#created_at": "created_at",
				},
			},
		};

		const articleBases = new Map<string, ArticleRecord>();
		// 未処理のキーが返された場合は、指数バックオフを挟んで全て取得できるまで再リクエストする
		for (
			let attempt = 0;
			requestItems !== undefined && Object.keys(requestItems).length > 0;
			attempt++
		) {
			if (attempt > 0) {
				await sleep(batchGetRetryBaseDelay * 2 ** (attempt - 1));
			}
			const output: BatchGetItemCommandOutput = await this.#client.send(
				new BatchGetItemCommand({ RequestItems: requestItems }),
			);
			for (const item of output.Responses?.[this.#tableName] ?? []) {
				const record = toArticleRecord(item);
				articleBases.set(record.slug, record);
			}
			requestItems = output.UnprocessedKeys;
		}

		return articleBases;
	}

	/** 記事が存在しない場合は CmsNotFoundError */
	async getArticle(slug: string): Promise<ArticleRecord> {
		const output = await this.#client.send(
			new GetItemCommand({
				TableName: this.#tableName,
				Key: articleKey(slug, itemTypeArticle),
			}),
		);
		if (output.Item === undefined) {
			throw new CmsNotFoundError("Article", slug);
		}
		return toArticleRecord(output.Item);
	}

	/** 記事ベースとタグアイテムを削除する。記事が存在しない場合は CmsNotFoundError */
	async deleteArticle(slug: string): Promise<void> {
		// タグアイテムのキーを組み立てるため、既存のタグを取得する
		const tags = await this.getArticleTags(slug);
		const itemTypes = [itemTypeArticle, ...tags.map(tagItemType)];

		await this.#client.send(
			new TransactWriteItemsCommand({
				TransactItems: itemTypes.map((itemType) => ({
					Delete: {
						TableName: this.#tableName,
						Key: articleKey(slug, itemType),
					},
				})),
			}),
		);
	}
}
