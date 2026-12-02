/**
 * サービス API が投げる型付きのエラー（Go の myerrors と対応する）
 */

/** 入力がドメインの制約に反する（操作層では 422 になる） */
export class CmsValidationError extends Error {
	override name = "CmsValidationError";
}

/** リソースが存在しない（操作層では 404 になる） */
export class CmsNotFoundError extends Error {
	override name = "CmsNotFoundError";
	readonly resourceType: string;
	readonly id: string;

	constructor(resourceType: string, id: string) {
		super(`${resourceType} with ID '${id}' not found`);
		this.resourceType = resourceType;
		this.id = id;
	}
}
