# キャッシュ戦略

現在の実装におけるキャッシュの構成をまとめる。設計方針は `cms/docs/networking.md` を参照する。

## 1. 概要

キャッシュは次の 3 層で行う。

```mermaid
flowchart LR
    Browser["Browser"]

    subgraph CF["CloudFront"]
        Cache[("エッジキャッシュ")]
    end

    subgraph Origins["オリジン"]
        Web["Web Lambda<br/>(OGP キャッシュ)"]
        CMS["CMS Lambda<br/>(JWKS キャッシュ)"]
        S3[("S3")]
    end

    DDB[("DynamoDB")]

    Browser --> CF
    CF --> Web
    CF --> CMS
    CF --> S3
    Web -->|"cms ライブラリで直接読む"| DDB
    Web -->|"cms ライブラリで直接読む"| S3
```

| 層 | 実装箇所 |
|---|---|
| CloudFront | `infrastructure/lib/app-stack.ts` の Cache Policy と Behavior |
| オリジンのレスポンスヘッダー | Web の記事ページの `Cache-Control`、CMS (Go) の `Cache-Control`、S3 オブジェクトの `Cache-Control` |
| Lambda のメモリ | Web の OGP キャッシュ、CMS の JWKS キャッシュ |

CloudFront は、オリジンが `Cache-Control` を返す場合はその値（`s-maxage` を優先）を Cache Policy の Minimum TTL と Maximum TTL の範囲に収めて使う。返さない場合は Default TTL を使う。

```mermaid
flowchart TD
    Res["オリジンのレスポンス"] --> HasCC{"Cache-Control"}
    HasCC -->|"なし"| Default["Default TTL を使う"]
    HasCC -->|"no-store / private"| NoCache["キャッシュしない"]
    HasCC -->|"s-maxage / max-age"| Clamp["Min TTL 〜 Max TTL に収めて使う"]
```

## 2. Cache Policy

| Cache Policy | Min TTL | Default TTL | Max TTL | キャッシュキー |
|---|---|---|---|---|
| `LongCachePolicy` | 1 日 | 30 日 | 365 日 | パスのみ |
| `ShortCachePolicy` | 1 秒 | 10 秒 | 2 日 | パス + 全クエリ文字列 |
| `CmsApiCachePolicy` | 0 | 0 | 1 日 | パス + 全クエリ文字列 + `KCMS-Authorization` ヘッダー |
| `ArticleCachePolicy` | 0 | 0 | 2 日 | パス + クエリ文字列 `h` |
| `CachingOptimized`（AWS マネージド） | 1 秒 | 1 日 | 365 日 | パスのみ |

すべての Cache Policy で Cookie はキャッシュキーに含めず、gzip と Brotli を有効にする。

## 3. パスごとのキャッシュ

```mermaid
flowchart LR
    Req["リクエスト"] --> CF{"CloudFront<br/>Behavior"}

    CF -->|"/assets/*"| P1["CachingOptimized<br/>1 日"] --> S3Web[("S3<br/>Web アセット")]
    CF -->|"/*.*"| P2["Short<br/>10 秒"] --> S3Web
    CF -->|"/thumbnails/*"| P3["CachingOptimized<br/>1 日"] --> S3Thumb[("S3<br/>サムネイル")]
    CF -->|"/articles/*.md?h="| P5["Article<br/>1 時間"] --> S3Cms[("S3<br/>CMS 本文")]
    CF -->|"/api/*"| P6["CmsApi<br/>30 秒 + SWR 60 秒<br/>(未認証の GET/HEAD のみ)"] --> CMS["CMS Lambda"]
    CF -->|"/articles/code/*"| P7["Long<br/>30 日"] --> Web["Web Lambda"]
    CF -->|"/articles/*"| P8["Article<br/>60 秒 + SWR 1 日"] --> Web
    CF -->|"/*.data"| P9["Short<br/>10 秒<br/>(記事詳細は 60 秒 + SWR 1 日<br/>記事一覧は 60 秒 + SWR 60 秒)"] --> Web
    CF -->|"その他"| P10["Short<br/>10 秒<br/>(/articles は 60 秒 + SWR 60 秒)"] --> Web
```

| パス | オリジン | Cache Policy | オリジンの `Cache-Control` | CloudFront での実効 TTL |
|---|---|---|---|---|
| `/assets/*` | S3（Web アセット） | `CachingOptimized` | なし | 1 日 |
| `/articles/{slug}.data` | Web Lambda | `ShortCachePolicy` | `public, max-age=0, s-maxage=60, stale-while-revalidate=86400` | 60 秒 + SWR 1 日 |
| `/articles.data` | Web Lambda | `ShortCachePolicy` | `public, max-age=0, s-maxage=60, stale-while-revalidate=60` | 60 秒 + SWR 60 秒 |
| `/*.data`（上記以外） | Web Lambda | `ShortCachePolicy` | なし | 10 秒 |
| `/api/*`（未認証の GET/HEAD） | CMS Lambda | `CmsApiCachePolicy` | `public, max-age=0, s-maxage=30, stale-while-revalidate=60` | 30 秒 + SWR 60 秒 |
| `/api/*`（上記以外） | CMS Lambda | `CmsApiCachePolicy` | `private, no-store` | キャッシュしない |
| `/thumbnails/*` | S3（サムネイル） | `CachingOptimized` | なし | 1 日 |
| `/articles/code/*` | Web Lambda | `LongCachePolicy` | なし | 30 日 |
| `/articles/*.md?h={hash}` | S3（CMS 本文） | `ArticleCachePolicy` | `public, max-age=0, s-maxage=3600` | 1 時間 |
| `/articles/*.md`（`h` なし） | Web Lambda | `ArticleCachePolicy` | なし | キャッシュしない |
| `/articles/*`（記事の詳細ページ） | Web Lambda | `ArticleCachePolicy` | `public, max-age=0, s-maxage=60, stale-while-revalidate=86400` | 60 秒 + SWR 1 日 |
| `/articles/*`（存在しない記事などのエラー） | Web Lambda | `ArticleCachePolicy` | なし | キャッシュしない |
| `/*.*` | S3（Web アセット） | `ShortCachePolicy` | なし | 10 秒 |
| `/articles`（記事一覧） | Web Lambda | `ShortCachePolicy` | `public, max-age=0, s-maxage=60, stale-while-revalidate=60` | 60 秒 + SWR 60 秒 |
| 上記以外（HTML） | Web Lambda | `ShortCachePolicy` | なし | 10 秒 |

### CMS API (`/api/*`)

`cms/internal/handler/cache.go` のミドルウェアが `Cache-Control` を設定する。

```mermaid
flowchart TD
    Req["リクエスト"] --> M1["privateCacheControlMiddleware<br/>private, no-store を設定"]
    M1 --> V{"バリデーター<br/>(認証)"}
    V -->|"認証失敗"| Err["エラーレスポンス<br/>private, no-store"]
    V -->|"通過"| M2{"GET/HEAD かつ<br/>未認証"}
    M2 -->|"Yes"| Pub["public, max-age=0,<br/>s-maxage=30,<br/>stale-while-revalidate=60"]
    M2 -->|"No"| Priv["private, no-store のまま"]
```

1. `privateCacheControlMiddleware` が全レスポンスに `private, no-store` を設定する。認証失敗時のレスポンスにも適用するため、バリデーターより前に置く。
2. `publicCacheControlMiddleware` が、未認証の GET/HEAD に限り `public, max-age=0, s-maxage=30, stale-while-revalidate=60` で上書きする。

`KCMS-Authorization` ヘッダーをオリジンへ転送するため、`CmsApiCachePolicy` はこのヘッダーをキャッシュキーに含める。

### 記事ページ (`/articles`、`/articles/{slug}` と各 `.data`)

Web の SSR は `@kanaru0928/cms` ライブラリ（`packages/cms`）で DynamoDB と S3 を直接読み、`@kanaru0928/article-renderer`（`packages/article-renderer`）で本文を HTML に変換する。CMS API と CloudFront は経由しない。

記事の詳細（`apps/web/app/routes/articles.$slug.tsx`）の loader は、`apps/web/app/lib/cache-control.ts` の `ARTICLE_CACHE_CONTROL`（`public, max-age=0, s-maxage=60, stale-while-revalidate=86400`）を返す。

- `s-maxage=60` で記事の更新を早く反映する。
- `stale-while-revalidate=86400` により、期限切れ後 1 日以内のリクエストには古いレスポンスを返し、バックグラウンドでオリジンから取り直す。SSR（DynamoDB・S3 の読み込みと OGP の取得）の待ち時間を閲覧者に見せないため。
- CloudFront は stale-while-revalidate の期間を Cache Policy の Max TTL までに切り詰める（[Expiration.html](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Expiration.html) の「Serve stale (expired) content」）。Max TTL を取得時点から数えるかは記載がないため、`ArticleCachePolicy`（HTML）と `ShortCachePolicy`（`.data`）の Max TTL は 60 秒 + 1 日が収まる 2 日にする。
- エラー（存在しない記事の 404、取得失敗の 500）は `Cache-Control` を返さず、`ArticleCachePolicy` / `ShortCachePolicy` の Default TTL が適用される。
- 記事の一覧（`apps/web/app/routes/articles_._index.tsx`）は、記事の追加・更新を早く反映するため `ARTICLE_LIST_CACHE_CONTROL`（`public, max-age=0, s-maxage=60, stale-while-revalidate=60`）を返す。
- 一覧の loader は記事の取得を待ってから返す。ストリーミングで返すと、取得の失敗が 200 のレスポンスに含まれたままキャッシュされるため。

```mermaid
sequenceDiagram
    participant Browser
    participant CF as CloudFront
    participant Web as Web Lambda
    participant AWS as DynamoDB / S3

    Browser ->> CF: GET /articles/{slug}
    alt キャッシュヒット（60 秒以内）
        CF -->> Browser: キャッシュ済み HTML
    else 期限切れから 1 日以内（stale-while-revalidate）
        CF -->> Browser: 古い HTML
        CF ->> Web: GET /articles/{slug}（バックグラウンド）
        Web ->> AWS: 記事を取得
        Web -->> CF: HTML（s-maxage=60, stale-while-revalidate=86400）
    else キャッシュなし
        CF ->> Web: GET /articles/{slug}
        Web ->> AWS: 記事を取得
        Web -->> CF: HTML（s-maxage=60, stale-while-revalidate=86400）
        CF -->> Browser: HTML
    end
```

#### 記事更新の反映までの時間

Invalidation は行わない。記事の更新・削除は次のように反映される（一覧・詳細とも同じ考え方で、`s-maxage` はどちらも 60 秒）。

- キャッシュしてから 60 秒（`s-maxage`）以内のリクエストには、キャッシュ済みのページを返す。
- 60 秒を過ぎた後の最初のリクエストには古いページを返し、同時にバックグラウンドでオリジンから取り直す（`stale-while-revalidate`。詳細は 1 日、一覧は 60 秒以内）。取り直しが済んだ後のリクエストから新しいページになる。
- そのため、アクセスが続いていれば更新は約 60 秒強で反映される。アクセスが途切れていた場合は、期限切れ後の最初の 1 回だけ、最大で詳細は約 1 日、一覧は約 60 秒古いページが返り得る。`stale-while-revalidate` の期間を過ぎていれば、オリジンから取り直したページを返す。
- エッジロケーションとリージョナルエッジキャッシュの 2 段で反映がさらに遅れるかは確認していない。

### ハッシュ付き Markdown (`/articles/*.md?h={hash}`)

CloudFront Functions の `markdown-router.js` が Viewer Request で次の処理を行う。

```mermaid
flowchart TD
    Req["/articles/{slug}.md"] --> HasH{"クエリ h"}
    HasH -->|"なし"| Web["Web Lambda をオリジンに選ぶ"]
    HasH -->|"あり"| Valid{"h が 32 桁の<br/>16 進数"}
    Valid -->|"No"| Bad["400 Bad Request"]
    Valid -->|"Yes"| Rewrite["URI を /articles/{slug}/{hash}.md に変換<br/>クエリ文字列を削除"]
    Rewrite --> S3[("S3 CMS 本文<br/>s-maxage=3600")]
```

- `h` がない場合は Web Lambda をオリジンに選ぶ。
- `h` がある場合は `/articles/{slug}/{hash}.md` に URI を書き換え、クエリ文字列を削除して S3 へ転送する。
- `h` が 32 桁の 16 進数でない場合は 400 を返す。

本文は immutable なため、CMS は S3 への保存時に `Cache-Control: public, max-age=0, s-maxage=3600` を付与する（`cms/internal/content/s3.go`）。

## 4. ブラウザキャッシュ

明示的に `Cache-Control` を返すのは記事ページ、CMS API、ハッシュ付き Markdown のみで、いずれも `max-age=0` とする。その他のレスポンスは `Cache-Control` を返さないため、ブラウザはヒューリスティックなキャッシュを行う。

## 5. Lambda のメモリキャッシュ

```mermaid
flowchart LR
    Warmer["Warmer 関数"] -->|"3 分ごと"| Web
    Warmer -->|"3 分ごと"| API["API Lambda"]

    subgraph Web["Web Lambda"]
        OGP[("OGP_CACHE")]
    end
    subgraph CMS["CMS Lambda"]
        JWKS[("jwksCache")]
    end

    OGP -->|"ミス時のみ"| Ext["外部サイト"]
    JWKS -->|"初回のみ"| Cognito["Cognito"]
```

| 対象 | 実装 | 有効期間 |
|---|---|---|
| OGP 情報 | `packages/article-renderer/src/server/ogp.ts` の OGP キャッシュ（URL をキーとする `Map`） | Lambda 実行環境の存続中。失敗結果は保存しない |
| Cognito の JWKS | `cms/internal/auth/cache.go` の `jwksCache` | Lambda 実行環境の存続中。初回取得後は再取得しない |

Warmer 関数が 3 分ごとに Web Lambda と API Lambda を呼び出すため、Web Lambda の実行環境とメモリキャッシュは保持されやすい。

## 6. Invalidation

CloudFront Invalidation は実行しない。デプロイ時も `aws s3 sync --delete` で Web アセットを同期するのみで、反映は TTL の失効に任せる。

## 7. 設計 (`cms/docs/networking.md`) との差分

```mermaid
flowchart LR
    subgraph Design["設計"]
        D1["HTML<br/>s-maxage=30<br/>SWR 60 秒"]
    end
    subgraph Current["現在"]
        C1["記事ページの HTML<br/>詳細 60 秒 + SWR 1 日<br/>一覧 60 秒 + SWR 60 秒"]
        C2["その他の HTML<br/>10 秒"]
    end
    D1 -.->|"記事ページのみ<br/>Cache-Control を返す"| C1
    D1 -.->|"Cache-Control を返さない"| C2
```

設計では HTML も `public, max-age=0, s-maxage=30, stale-while-revalidate=60` とするが、現在は次の動作となる。

- 記事の一覧・詳細ページ（と各 `.data`）は、Web の SSR が DynamoDB と S3 を直接読むようになったため、ページ自体を詳細は `s-maxage=60, stale-while-revalidate=86400`、一覧は `s-maxage=60, stale-while-revalidate=60` でキャッシュする（3 章の「記事ページ」）。
- その他の HTML は `Cache-Control` を返さず、`ShortCachePolicy` の Default TTL 10 秒でキャッシュされる。
