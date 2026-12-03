/**
 * 記事の詳細ページの Cache-Control
 *
 * CloudFront でのキャッシュは 60 秒に留めて記事の更新を早く反映し、
 * 期限切れ後も 1 日は古いレスポンスを返しながらバックグラウンドで更新する（SSR の待ち時間を閲覧者に見せないため）。
 * ブラウザにはキャッシュさせない（max-age=0）。詳細は docs/caching.md を参照
 */
export const ARTICLE_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=86400";

/**
 * 記事の一覧ページの Cache-Control
 *
 * 記事の追加・更新を早く反映するため、CloudFront でのキャッシュを 60 秒（期限切れ後も 60 秒は古いレスポンスを返す）に留める
 */
export const ARTICLE_LIST_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=60";
