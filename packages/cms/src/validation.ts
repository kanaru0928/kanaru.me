/**
 * ドメインの検証（Go の metadata / content / thumbnail の DTO と同じ順序・文言）
 *
 * Go の len() と揃えるため、文字列の長さは UTF-8 のバイト数で検証する
 */
import { CmsValidationError } from "./errors.ts";
import type { ArticleStatus, SortOrder } from "./types.ts";

const slugMinLength = 1;
const slugMaxLength = 100;
const titleMinLength = 1;
const titleMaxLength = 200;
const contentKeyMinLength = 1;
const contentKeyMaxLength = 200;
const sourceMinLength = 1;
const sourceMaxLength = 100;
const tagsMinCount = 1;
const tagsMaxCount = 20;
const tagMinLength = 1;
const tagMaxLength = 50;
const thumbnailUrlMinLength = 1;
const thumbnailUrlMaxLength = 2000;
const keyMinLength = 1;
const keyMaxLength = 200;
const textContentMinLength = 1;
const textContentMaxLength = 100000;

function byteLength(value: string): number {
	return Buffer.byteLength(value, "utf8");
}

function isBetween(length: number, min: number, max: number): boolean {
	return length >= min && length <= max;
}

export function isArticleStatus(value: unknown): value is ArticleStatus {
	return value === "published" || value === "unpublished";
}

export function isSortOrder(value: unknown): value is SortOrder {
	return value === "asc" || value === "desc";
}

export function validateSlug(slug: string): void {
	if (!isBetween(byteLength(slug), slugMinLength, slugMaxLength)) {
		throw new CmsValidationError(
			`slug must be between ${slugMinLength} and ${slugMaxLength} characters`,
		);
	}
	// 本文のキー（articles/{slug}/）の階層が崩れ、削除時に別の記事の本文に一致するのを防ぐ
	if (slug.includes("/")) {
		throw new CmsValidationError("slug must not contain '/'");
	}
}

/** content.NewPutTextContentDTO */
export function validateTextContent(key: string, content: string): void {
	if (!isBetween(byteLength(key), keyMinLength, keyMaxLength)) {
		throw new CmsValidationError(
			`key must be between ${keyMinLength} and ${keyMaxLength} characters`,
		);
	}
	if (
		!isBetween(byteLength(content), textContentMinLength, textContentMaxLength)
	) {
		throw new CmsValidationError(
			`content must be between ${textContentMinLength} and ${textContentMaxLength} characters`,
		);
	}
}

/** content.NewDeleteContentsByPrefixDTO */
export function validateContentPrefix(prefix: string): void {
	// 空の prefix はリポジトリ配下の全てのコンテンツに一致するため許可しない
	if (!isBetween(byteLength(prefix), keyMinLength, keyMaxLength)) {
		throw new CmsValidationError(
			`prefix must be between ${keyMinLength} and ${keyMaxLength} characters`,
		);
	}
}

export interface PutArticleProps {
	slug: string;
	title: string;
	source: string;
	contentKey: string;
	status: string;
	tags: string[];
	thumbnailUrl: string;
}

/** metadata.NewPutArticleDTO */
export function validatePutArticle(props: PutArticleProps): void {
	validateSlug(props.slug);

	if (!isBetween(byteLength(props.title), titleMinLength, titleMaxLength)) {
		throw new CmsValidationError(
			`title must be between ${titleMinLength} and ${titleMaxLength} characters`,
		);
	}

	if (
		!isBetween(
			byteLength(props.contentKey),
			contentKeyMinLength,
			contentKeyMaxLength,
		)
	) {
		throw new CmsValidationError(
			`contentKey must be between ${contentKeyMinLength} and ${contentKeyMaxLength} characters`,
		);
	}

	if (!isArticleStatus(props.status)) {
		throw new CmsValidationError(
			"status must be either 'published' or 'unpublished'",
		);
	}

	if (!isBetween(byteLength(props.source), sourceMinLength, sourceMaxLength)) {
		throw new CmsValidationError(
			`source must be between ${sourceMinLength} and ${sourceMaxLength} characters`,
		);
	}

	if (!isBetween(props.tags.length, tagsMinCount, tagsMaxCount)) {
		throw new CmsValidationError(
			`number of tags must be between ${tagsMinCount} and ${tagsMaxCount}`,
		);
	}
	props.tags.forEach((tag, index) => {
		if (!isBetween(byteLength(tag), tagMinLength, tagMaxLength)) {
			throw new CmsValidationError(
				`each tag must be between ${tagMinLength} and ${tagMaxLength} characters, but tag at index ${index} is invalid`,
			);
		}
	});
	// 重複したタグは同じタグアイテムへの書き込みが重なり、トランザクションが失敗するため拒否する
	props.tags.forEach((tag, index) => {
		if (props.tags.indexOf(tag) !== index) {
			throw new CmsValidationError(
				`each tag must be unique, but tag at index ${index} is duplicated`,
			);
		}
	});

	if (
		!isBetween(
			byteLength(props.thumbnailUrl),
			thumbnailUrlMinLength,
			thumbnailUrlMaxLength,
		)
	) {
		throw new CmsValidationError(
			`thumbnailURL must be between ${thumbnailUrlMinLength} and ${thumbnailUrlMaxLength} characters`,
		);
	}
}

export interface ListArticlesProps {
	limit: number;
	status: string;
	order: string;
}

/** metadata.NewListArticlesDTO */
export function validateListArticles(props: ListArticlesProps): void {
	if (!Number.isInteger(props.limit) || props.limit < 1 || props.limit > 100) {
		throw new CmsValidationError("limit must be between 1 and 100");
	}
	if (!isArticleStatus(props.status)) {
		throw new CmsValidationError(
			"status must be either 'published' or 'unpublished'",
		);
	}
	if (!isSortOrder(props.order)) {
		throw new CmsValidationError("order must be either 'asc' or 'desc'");
	}
}

const rfc3339Pattern =
	/^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(\.\d+)?(?:([Zz])|([+-])(\d{2}):(\d{2}))$/;

/** Go の time.RFC3339 で記録する形式（秒精度、UTC） */
const storedTimestampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** 日時を保存する形式（RFC3339、秒精度、UTC）にする */
export function formatTimestamp(date: Date): string {
	return `${date.toISOString().slice(0, 19)}Z`;
}

/**
 * 指定された作成日時（RFC3339）を、保存する形式（UTC、秒精度）に正規化する。
 * オフセット・小数秒を受け付け、小数秒は切り捨てる
 */
export function normalizeCreatedAt(value: string): string {
	const invalid = new CmsValidationError(
		"createdAt must be a valid RFC3339 date-time",
	);
	const match = rfc3339Pattern.exec(value);
	if (match === null) {
		throw invalid;
	}
	const [year, month, day, hour, minute, second] = match
		.slice(1, 7)
		.map(Number);
	const offsetSign = match[9] === "-" ? -1 : 1;
	const offsetHour = match[8] === undefined ? Number(match[10]) : 0;
	const offsetMinute = match[8] === undefined ? Number(match[11]) : 0;
	if (
		month < 1 ||
		month > 12 ||
		day < 1 ||
		hour > 23 ||
		minute > 59 ||
		second > 59 ||
		offsetHour > 23 ||
		offsetMinute > 59
	) {
		throw invalid;
	}

	const date = new Date(0);
	date.setUTCFullYear(year, month - 1, day);
	// 存在しない日付（2 月 30 日など）は繰り上がるため拒否する
	if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
		throw invalid;
	}
	date.setUTCHours(hour, minute, second, 0);
	date.setTime(
		date.getTime() - offsetSign * (offsetHour * 60 + offsetMinute) * 60_000,
	);

	const normalized = formatTimestamp(date);
	// オフセットの適用で 0000〜9999 年の範囲を外れた場合
	if (!storedTimestampPattern.test(normalized)) {
		throw invalid;
	}
	return normalized;
}
