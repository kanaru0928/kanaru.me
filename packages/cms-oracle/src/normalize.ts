/**
 * 実行ごとに変わる値（日時、事前署名 URL の署名など）を正規化する
 */
import type { OracleEnvironment } from "./environment.ts";

/** Go 実装が記録する日時の形式（RFC3339、秒精度、UTC） */
const timestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

function collectTimestamps(value: unknown, found: Set<string>): void {
	if (typeof value === "string") {
		if (timestampPattern.test(value)) {
			found.add(value);
		}
	} else if (Array.isArray(value)) {
		for (const item of value) collectTimestamps(item, found);
	} else if (value !== null && typeof value === "object") {
		for (const item of Object.values(value)) collectTimestamps(item, found);
	}
}

function replaceStrings(
	value: unknown,
	replacements: Map<string, string>,
): unknown {
	if (typeof value === "string") {
		return replacements.get(value) ?? value;
	}
	if (Array.isArray(value)) {
		return value.map((item) => replaceStrings(item, replacements));
	}
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [
				key,
				replaceStrings(item, replacements),
			]),
		);
	}
	return value;
}

/**
 * シナリオ全体に現れる日時を、古い順に <time:1>, <time:2>, ... へ置き換える。
 * 同じ日時は同じトークンになるため、作成日時の保持や更新日時の変化を比較できる。
 * 形式が異なる日時（ミリ秒付きなど）は置き換えず、そのまま差分として現れる。
 */
export function tokenizeTimestamps<T>(value: T): T {
	const found = new Set<string>();
	collectTimestamps(value, found);
	const replacements = new Map(
		[...found]
			.sort()
			.map((timestamp, index) => [timestamp, `<time:${index + 1}>`]),
	);
	return replaceStrings(value, replacements) as T;
}

/** タグは DynamoDB の文字列セットに保存され順序を持たないため、レスポンス中のタグをソートする */
export function sortTags(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map(sortTags);
	}
	if (value !== null && typeof value === "object") {
		return Object.fromEntries(
			Object.entries(value).map(([key, item]) => [
				key,
				key === "tags" && Array.isArray(item)
					? [...item].sort()
					: sortTags(item),
			]),
		);
	}
	return value;
}

export interface NormalizedPresignedUrl {
	bucket: string;
	key: string;
	algorithm: string | null;
	expires: string | null;
	signedHeaders: string | null;
	/** X-Amz-Credential のうちアクセスキーと日付を除いた部分（リージョン/サービス/終端） */
	credentialScope: string | null;
	hasSignature: boolean;
}

/** 事前署名 URL を、署名値や日時を除いた論理的な要素に分解する（仮想ホスト形式・パス形式のどちらも受け付ける） */
export function normalizePresignedUrl(
	rawUrl: string,
	env: OracleEnvironment,
): NormalizedPresignedUrl {
	const url = new URL(rawUrl);
	const virtualHostSuffix = `.${new URL(env.s3VirtualHostEndpoint).host}`;
	const path = decodeURIComponent(url.pathname);
	let bucket: string;
	let key: string;
	if (url.host.endsWith(virtualHostSuffix)) {
		bucket = url.host.slice(0, -virtualHostSuffix.length);
		key = path.slice(1);
	} else {
		const [, pathBucket, ...rest] = path.split("/");
		bucket = pathBucket;
		key = rest.join("/");
	}
	const credential = url.searchParams.get("X-Amz-Credential");
	return {
		bucket,
		key,
		algorithm: url.searchParams.get("X-Amz-Algorithm"),
		expires: url.searchParams.get("X-Amz-Expires"),
		signedHeaders: url.searchParams.get("X-Amz-SignedHeaders"),
		credentialScope:
			credential === null ? null : credential.split("/").slice(2).join("/"),
		hasSignature: url.searchParams.has("X-Amz-Signature"),
	};
}
