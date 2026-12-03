/**
 * 記事の詳細ページの Cache-Control
 *
 * CloudFront で 1 日（AWS マネージドの CachingOptimized の Default TTL と同じ）キャッシュし、
 * 期限切れ後も 1 日は古いレスポンスを返しながらバックグラウンドで更新する。
 * ブラウザにはキャッシュさせない（max-age=0）。詳細は docs/caching.md を参照
 */
export const ARTICLE_CACHE_CONTROL =
  "public, max-age=0, s-maxage=86400, stale-while-revalidate=86400";

/**
 * 記事の一覧ページの Cache-Control
 *
 * 記事の追加・更新を早く反映するため、CloudFront でのキャッシュを 60 秒（期限切れ後も 60 秒は古いレスポンスを返す）に留める
 */
export const ARTICLE_LIST_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=60";
