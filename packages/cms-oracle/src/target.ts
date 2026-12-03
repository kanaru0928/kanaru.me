/**
 * オラクルが検証する対象（TS 実装 / cms-api の Lambda ハンドラー）の操作を抽象化したアダプタ境界
 */
import type { OracleEnvironment } from "./environment.ts";

export interface TargetResponse {
	status: number;
	/** JSON としてパースしたレスポンス本文 */
	body: unknown;
	/** Cache-Control ヘッダー（無い場合は null） */
	cacheControl: string | null;
}

export interface ListArticlesInput {
	/** true の場合は認証済みとして扱う */
	authenticated: boolean;
	/** クエリ文字列そのまま（バリデーションを検証するため、型変換前の値を渡す） */
	query: Record<string, string>;
}

export interface ReadArticleInput {
	authenticated: boolean;
	slug: string;
}

export interface UpsertArticleInput {
	slug: string;
	/** リクエスト本文（バリデーションを検証するため、不正な形も渡す） */
	body: unknown;
}

export interface DeleteArticleInput {
	slug: string;
}

export interface CreateThumbnailUploadUrlInput {
	body: unknown;
}

/**
 * 新設計の 5 操作。upsert / delete / サムネイル upload-url は常に認証済みとして呼ぶ。
 * 認証の失敗（401 系）はオラクルの対象外。
 */
export interface Target {
	/** 一覧。成功時の body は ArticleMetadata[] */
	listArticles(input: ListArticlesInput): Promise<TargetResponse>;
	/**
	 * 詳細。成功時の body は本文（content）を含む ArticleDetail とする。
	 * 本文をレスポンスに含めず事前署名 URL を返す実装では、アダプタが URL から本文を取得して content に埋め、
	 * URL のフィールドは取り除いて返すこと。
	 */
	readArticle(input: ReadArticleInput): Promise<TargetResponse>;
	/** 作成（201）または更新（200）。成功時の body は ArticleMetadata */
	upsertArticle(input: UpsertArticleInput): Promise<TargetResponse>;
	deleteArticle(input: DeleteArticleInput): Promise<TargetResponse>;
	/** 成功時の body は { uploadUrl, url } */
	createThumbnailUploadUrl(
		input: CreateThumbnailUploadUrlInput,
	): Promise<TargetResponse>;
	close(): Promise<void>;
}

/** ターゲットは oracleEnvironment のテーブル・バケット・プレフィックスを使うように起動する */
export type TargetFactory = (env: OracleEnvironment) => Promise<Target>;
