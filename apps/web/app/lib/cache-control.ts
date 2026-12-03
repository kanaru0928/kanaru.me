/**
 * 記事の一覧・詳細ページの Cache-Control
 *
 * CloudFront で 1 日（AWS マネージドの CachingOptimized の Default TTL と同じ）キャッシュし、
 * 期限切れ後も 1 日は古いレスポンスを返しながらバックグラウンドで更新する。
 * ブラウザにはキャッシュさせない（max-age=0）。詳細は docs/caching.md を参照
 */
export const ARTICLE_CACHE_CONTROL =
  "public, max-age=0, s-maxage=86400, stale-while-revalidate=86400";
