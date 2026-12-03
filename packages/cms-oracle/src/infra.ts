/**
 * ローカルの DynamoDB / S3 の準備・初期化・状態取得
 */
import { createHash } from "node:crypto";
import {
	type AttributeValue,
	CreateTableCommand,
	DeleteTableCommand,
	DynamoDBClient,
	ListTablesCommand,
	paginateScan,
	UpdateItemCommand,
} from "@aws-sdk/client-dynamodb";
import {
	DeleteObjectsCommand,
	GetObjectCommand,
	HeadObjectCommand,
	paginateListObjectsV2,
	S3Client,
} from "@aws-sdk/client-s3";
import { garageAdmin, type OracleEnvironment } from "./environment.ts";

export interface Infra {
	dynamodb: DynamoDBClient;
	s3: S3Client;
	env: OracleEnvironment;
}

export function createInfra(env: OracleEnvironment): Infra {
	return {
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
		env,
	};
}

async function garageAdminRequest(
	method: string,
	path: string,
	body?: unknown,
): Promise<Response> {
	return fetch(`${garageAdmin.endpoint}${path}`, {
		method,
		headers: {
			Authorization: `Bearer ${garageAdmin.token}`,
			"Content-Type": "application/json",
		},
		body: body === undefined ? undefined : JSON.stringify(body),
	});
}

/** garage にアクセスキーとバケットを用意する（既に存在する場合はそのまま使う） */
async function setupGarage(env: OracleEnvironment): Promise<void> {
	const keyResponse = await garageAdminRequest(
		"GET",
		`/v2/GetKeyInfo?id=${env.credentials.accessKeyId}`,
	);
	if (keyResponse.status === 404 || keyResponse.status === 400) {
		const imported = await garageAdminRequest("POST", "/v2/ImportKey", {
			accessKeyId: env.credentials.accessKeyId,
			secretAccessKey: env.credentials.secretAccessKey,
			name: "cms-oracle",
		});
		if (!imported.ok) {
			throw new Error(`failed to import garage key: ${await imported.text()}`);
		}
	} else if (!keyResponse.ok) {
		throw new Error(`failed to get garage key: ${await keyResponse.text()}`);
	}

	for (const bucket of [env.contentBucket, env.thumbnailBucket]) {
		let bucketResponse = await garageAdminRequest(
			"GET",
			`/v2/GetBucketInfo?globalAlias=${bucket}`,
		);
		if (bucketResponse.status === 404) {
			bucketResponse = await garageAdminRequest("POST", "/v2/CreateBucket", {
				globalAlias: bucket,
			});
		}
		if (!bucketResponse.ok) {
			throw new Error(
				`failed to prepare garage bucket ${bucket}: ${await bucketResponse.text()}`,
			);
		}
		const { id } = (await bucketResponse.json()) as { id: string };
		const allowed = await garageAdminRequest("POST", "/v2/AllowBucketKey", {
			bucketId: id,
			accessKeyId: env.credentials.accessKeyId,
			permissions: { read: true, write: true, owner: true },
		});
		if (!allowed.ok) {
			throw new Error(
				`failed to allow garage bucket ${bucket}: ${await allowed.text()}`,
			);
		}
	}
}

/** Go 実装（cms/internal/metadata/dynamodb_test.go）の createTable と同じ定義 */
async function createTable(infra: Infra): Promise<void> {
	await infra.dynamodb.send(
		new CreateTableCommand({
			TableName: infra.env.tableName,
			AttributeDefinitions: [
				{ AttributeName: "slug", AttributeType: "S" },
				{ AttributeName: "item_type", AttributeType: "S" },
				{ AttributeName: "status", AttributeType: "S" },
				{ AttributeName: "filter_tag", AttributeType: "S" },
				{ AttributeName: "updated_at", AttributeType: "S" },
			],
			KeySchema: [
				{ AttributeName: "slug", KeyType: "HASH" },
				{ AttributeName: "item_type", KeyType: "RANGE" },
			],
			GlobalSecondaryIndexes: [
				{
					IndexName: "GSI_StatusTag_UpdatedAt",
					// 複数属性のパーティションキー
					KeySchema: [
						{ AttributeName: "status", KeyType: "HASH" },
						{ AttributeName: "filter_tag", KeyType: "HASH" },
						{ AttributeName: "updated_at", KeyType: "RANGE" },
					],
					Projection: {
						ProjectionType: "INCLUDE",
						NonKeyAttributes: [
							"title",
							"tags",
							"source",
							"content_key",
							"created_at",
							"pv",
							"thumbnail_url",
						],
					},
				},
			],
			BillingMode: "PAY_PER_REQUEST",
		}),
	);
}

export async function setupInfra(infra: Infra): Promise<void> {
	await setupGarage(infra.env);
}

async function emptyBucket(infra: Infra, bucket: string): Promise<void> {
	for await (const page of paginateListObjectsV2(
		{ client: infra.s3 },
		{ Bucket: bucket },
	)) {
		const objects = (page.Contents ?? []).map((object) => ({
			Key: object.Key,
		}));
		if (objects.length === 0) {
			continue;
		}
		await infra.s3.send(
			new DeleteObjectsCommand({
				Bucket: bucket,
				Delete: { Objects: objects, Quiet: true },
			}),
		);
	}
}

/** シナリオの開始前に、テーブルを作り直し、バケットを空にする */
export async function resetInfra(infra: Infra): Promise<void> {
	const tables = await infra.dynamodb.send(new ListTablesCommand({}));
	if (tables.TableNames?.includes(infra.env.tableName)) {
		await infra.dynamodb.send(
			new DeleteTableCommand({ TableName: infra.env.tableName }),
		);
	}
	await createTable(infra);
	await emptyBucket(infra, infra.env.contentBucket);
	await emptyBucket(infra, infra.env.thumbnailBucket);
}

/** 記事ベースの PV を直接書き換える（PV の加算処理は対象外のため、保持・返却の確認用） */
export async function setArticlePv(
	infra: Infra,
	slug: string,
	pv: number,
): Promise<void> {
	await infra.dynamodb.send(
		new UpdateItemCommand({
			TableName: infra.env.tableName,
			Key: { slug: { S: slug }, item_type: { S: "ARTICLE" } },
			UpdateExpression: "SET pv = :pv",
			ConditionExpression: "attribute_exists(slug)",
			ExpressionAttributeValues: { ":pv": { N: String(pv) } },
		}),
	);
}

/** AttributeValue を型タグ付きのまま比較しやすい形にする（集合は順序を持たないためソートする） */
function normalizeAttributeValue(value: AttributeValue): unknown {
	if (value.S !== undefined) return { S: value.S };
	if (value.N !== undefined) return { N: value.N };
	if (value.BOOL !== undefined) return { BOOL: value.BOOL };
	if (value.NULL !== undefined) return { NULL: value.NULL };
	if (value.SS !== undefined) return { SS: [...value.SS].sort() };
	if (value.NS !== undefined) return { NS: [...value.NS].sort() };
	if (value.L !== undefined) return { L: value.L.map(normalizeAttributeValue) };
	if (value.M !== undefined) return { M: normalizeItem(value.M) };
	if (value.B !== undefined) {
		return { B: Buffer.from(value.B).toString("base64") };
	}
	throw new Error(`unsupported attribute value: ${JSON.stringify(value)}`);
}

function normalizeItem(
	item: Record<string, AttributeValue>,
): Record<string, unknown> {
	return Object.fromEntries(
		Object.keys(item)
			.sort()
			.map((key) => [key, normalizeAttributeValue(item[key])]),
	);
}

export interface S3ObjectState {
	key: string;
	size: number;
	sha256: string;
	contentType: string | null;
	cacheControl: string | null;
	metadata: Record<string, string>;
	/** 短いテキストの場合のみ、読みやすさのために本文を残す */
	text?: string;
}

export interface InfraState {
	dynamodb: Record<string, unknown>[];
	s3: Record<string, S3ObjectState[]>;
}

const maxInlineTextLength = 1000;

async function snapshotBucket(
	infra: Infra,
	bucket: string,
): Promise<S3ObjectState[]> {
	const objects: S3ObjectState[] = [];
	for await (const page of paginateListObjectsV2(
		{ client: infra.s3 },
		{ Bucket: bucket },
	)) {
		for (const object of page.Contents ?? []) {
			const key = object.Key ?? "";
			const head = await infra.s3.send(
				new HeadObjectCommand({ Bucket: bucket, Key: key }),
			);
			const got = await infra.s3.send(
				new GetObjectCommand({ Bucket: bucket, Key: key }),
			);
			const bytes = Buffer.from(
				(await got.Body?.transformToByteArray()) ?? new Uint8Array(),
			);
			const state: S3ObjectState = {
				key,
				size: bytes.length,
				sha256: createHash("sha256").update(bytes).digest("hex"),
				contentType: head.ContentType ?? null,
				cacheControl: head.CacheControl ?? null,
				metadata: Object.fromEntries(
					Object.entries(head.Metadata ?? {}).sort(([a], [b]) =>
						a.localeCompare(b),
					),
				),
			};
			if (
				head.ContentType?.startsWith("text/") &&
				bytes.length <= maxInlineTextLength
			) {
				state.text = bytes.toString("utf8");
			}
			objects.push(state);
		}
	}
	return objects.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

function compareKeys(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** DynamoDB（Scan をキーでソート）と両バケットの状態を取得する */
export async function snapshotInfra(infra: Infra): Promise<InfraState> {
	const items: Record<string, AttributeValue>[] = [];
	for await (const page of paginateScan(
		{ client: infra.dynamodb },
		{ TableName: infra.env.tableName },
	)) {
		items.push(...(page.Items ?? []));
	}
	items.sort(
		(a, b) =>
			compareKeys(a.slug?.S ?? "", b.slug?.S ?? "") ||
			compareKeys(a.item_type?.S ?? "", b.item_type?.S ?? ""),
	);

	return {
		dynamodb: items.map(normalizeItem),
		s3: {
			content: await snapshotBucket(infra, infra.env.contentBucket),
			thumbnail: await snapshotBucket(infra, infra.env.thumbnailBucket),
		},
	};
}
