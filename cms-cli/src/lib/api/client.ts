/**
 * HTTP APIクライアント（functions/cms-api の API Gateway HTTP API）
 */
import type {
	ArticleDetail,
	ArticleMetadata,
	ArticleStatus,
	ArticleWithContentUrl,
	ThumbnailUploadUrl,
	UpsertArticleInput,
} from "@kanaru0928/cms";
import type { AuthManager } from "./auth.js";

// API が許可する一覧取得件数の上限
const MAX_LIST_LIMIT = 100;
// 一覧は status を省略すると公開記事のみ返すため、両方を明示して取得する
const LIST_STATUSES: ArticleStatus[] = ["published", "unpublished"];

export interface ApiClientOptions {
	baseUrl: string;
	authManager: AuthManager;
}

/** PUT /articles/{slug} の本文 */
export type UpsertArticleBody = Omit<UpsertArticleInput, "slug">;

interface RequestOptions {
	query?: Record<string, string>;
	body?: unknown;
}

/**
 * APIクライアントを作成
 */
export function createApiClient(options: ApiClientOptions) {
	const baseUrl = options.baseUrl.replace(/\/+$/, "");

	// 認証ヘッダーを自動付与してリクエストし、失敗時は errorMessage にレスポンスを付けて投げる
	async function request<T>(
		method: string,
		path: string,
		errorMessage: string,
		{ query, body }: RequestOptions = {},
	): Promise<T> {
		const url = new URL(`${baseUrl}${path}`);
		if (query) {
			url.search = new URLSearchParams(query).toString();
		}

		const token = await options.authManager.getToken();
		const headers: Record<string, string> = {
			Authorization: `Bearer ${token}`,
		};
		if (body !== undefined) {
			headers["Content-Type"] = "application/json";
		}

		const response = await fetch(url, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
		});

		if (!response.ok) {
			throw new Error(
				`${errorMessage} (${response.status}): ${await response.text()}`,
			);
		}

		return (await response.json()) as T;
	}

	function articlePath(slug: string) {
		return `/articles/${encodeURIComponent(slug)}`;
	}

	return {
		/** 公開・非公開の記事を、更新日時の新しい順に返す */
		async getArticles(): Promise<ArticleMetadata[]> {
			const lists = await Promise.all(
				LIST_STATUSES.map((status) =>
					request<ArticleMetadata[]>(
						"GET",
						"/articles",
						"記事一覧取得に失敗しました",
						{ query: { status, limit: String(MAX_LIST_LIMIT) } },
					),
				),
			);

			return lists
				.flat()
				.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
		},

		/** 記事のメタデータと本文を返す。本文はレスポンスの contentUrl（事前署名 URL）から取得する */
		async getArticle(slug: string): Promise<ArticleDetail> {
			const { contentUrl, ...metadata } = await request<ArticleWithContentUrl>(
				"GET",
				articlePath(slug),
				"記事詳細取得に失敗しました",
			);

			// 事前署名 URL のため認証ヘッダーを付けない
			const response = await fetch(contentUrl);
			if (!response.ok) {
				throw new Error(
					`記事本文の取得に失敗しました (${response.status}): ${await response.text()}`,
				);
			}

			return { ...metadata, content: await response.text() };
		},

		async postArticle(
			slug: string,
			body: UpsertArticleBody,
		): Promise<ArticleMetadata> {
			return request<ArticleMetadata>(
				"PUT",
				articlePath(slug),
				"記事投稿に失敗しました",
				{ body },
			);
		},

		async createThumbnailUploadUrl(md5: string): Promise<ThumbnailUploadUrl> {
			return request<ThumbnailUploadUrl>(
				"POST",
				"/thumbnails/upload-url",
				"アップロード URL の発行に失敗しました",
				{ body: { contentType: "image/webp", md5 } },
			);
		},
	};
}

export type ApiClient = ReturnType<typeof createApiClient>;
