# @kanaru0928/cms-cli

記事管理 API（`functions/cms-api`）をコマンドライン経由で実行する CLI ツール。

## 目的

- 記事管理 API をコマンドラインから操作し、記事の投稿・取得・同期を行う
- 手元の記事ファイル（.md / .mdx）を、サイトと同じ見た目でプレビューする

## 技術スタック

- **CLI フレームワーク**: Commander.js
- **テストフレームワーク**: Vitest
- **サムネイル生成**: Puppeteer、sharp
- **プレビュー**: Vite、`@kanaru0928/article-renderer`（バンドルに同梱）
- **ビルド**: rolldown

## 前提条件

- Cognito の CLI 用 App Client（AppStack の出力 `CmsCliClientId`）が作成済みであること
- ログイン時にポート 8976 でコールバックを待ち受けるため、同ポートが空いていること

## インストール

GitHub Packages で公開する。利用側のリポジトリに `.npmrc` を置き、`@kanaru0928` スコープのレジストリと認証を設定する。

```ini
@kanaru0928:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

`GITHUB_TOKEN` には `read:packages` スコープを付けた classic の Personal Access Token を設定する（GitHub Packages の npm レジストリは fine-grained token に対応していない）。

```bash
pnpm add -D @kanaru0928/cms-cli
```

pnpm 10 以降は依存のビルドスクリプトを既定で実行しないため、`post` / `upload-image`（サムネイル生成）を使う場合は `pnpm approve-builds` で `puppeteer` と `sharp` を許可する。`preview` だけなら不要。

## 基本的な使い方

### 環境変数

`.env.example` を参考に、カレントディレクトリの `.env` またはシェルの環境変数で以下を設定する。

- `API_BASE_URL` - 記事管理 API（API Gateway HTTP API）のベース URL。`/api` などのプレフィックスは付けない（例: `https://xxxx.execute-api.ap-northeast-1.amazonaws.com`）
- `COGNITO_DOMAIN` - Cognito ドメインの URL（AppStack の出力 `CognitoDomainUrl`）
- `COGNITO_CLIENT_ID` - CLI 用 App Client の ID（AppStack の出力 `CmsCliClientId`）

### 認証

API を呼び出すコマンドは、実行時にブラウザで Cognito にログインする（Authorization Code + PKCE）。ブラウザが開かない場合は、ターミナルに表示された URL を開く。取得したアクセストークンは `Authorization: Bearer <token>` ヘッダーで API に送る。

`preview` は API を呼び出さないため、環境変数とログインは不要。

## API

| コマンド                | 呼び出す API                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `list` / `sync`         | `GET /articles?status=published` と `GET /articles?status=unpublished`（それぞれ最大 100 件） |
| `sync`                  | `GET /articles/{slug}` で取得した `contentUrl`（事前署名 URL）から本文を取得                  |
| `post`                  | `PUT /articles/{slug}`                                                                        |
| `post` / `upload-image` | `POST /thumbnails/upload-url` で発行した事前署名 URL に画像を PUT                             |

一覧は `status` を省略すると公開記事のみを返すため、公開・非公開を明示して取得し結合する。

## コマンド

### list - 記事一覧の表示

現在投稿されている記事の一覧を表示する。

```bash
cms-cli list [options]
```

#### オプション

- `--page <number>` - ページ番号（デフォルト: 1）

#### 動作

- 一度に 10 件ずつ表示
- `--page` オプションでページネーション
- 記事のタイトル、ID、公開日などを表示

#### 使用例

```bash
# 1ページ目を表示
cms-cli list

# 2ページ目を表示
cms-cli list --page 2
```

### post - 記事の投稿

指定した Markdown ファイル（.md または.mdx）を投稿する。

```bash
cms-cli post <file> [options]
```

#### 引数

- `<file>` - 投稿する Markdown ファイルのパス（必須）

#### オプション

- `--title <title>` - 記事タイトル（frontmatter がない場合に使用）
- `--tags <tags>` - タグ（カンマ区切り、frontmatter がない場合に使用）。1 件以上必須

#### 動作

1. 指定されたファイルを読み込む
2. frontmatter が存在する場合、そこからメタデータを抽出
3. frontmatter が存在しない場合、オプションからメタデータを取得
4. frontmatter に `thumbnailUrl` がない場合、タイトルとタグを入れた OGP 画像（1200x630）を Puppeteer で生成し、WebP に変換してアップロード
5. コンテンツは frontmatter を含めてそのまま投稿（削除不要）。`source` は `kanaru.me` 固定
6. frontmatter に `createdAt`（RFC3339）がある場合は作成日時として送る。省略した場合、新規作成時は現在時刻、更新時は既存の値のまま

#### 使用例

```bash
# frontmatterありのファイルを投稿
cms-cli post ./articles/my-post.md

# frontmatterなしのファイルをオプション指定で投稿
cms-cli post ./draft.md --title "新しい記事" --tags "tech,javascript"
```

#### frontmatter の例

```markdown
---

title: 記事タイトル
tags: [tech, javascript, aws]
published: true
thumbnailUrl: /thumbnails/xxxx.webp
createdAt: 2025-12-01T00:00:00+09:00
---

記事の本文...
```

`thumbnailUrl` を省略した場合は OGP 画像を生成する。

生成する OGP 画像の左側には、以下の項目でアイキャッチを表示できる。両方を指定した場合は画像を優先し、どちらも指定しない場合はアイキャッチを表示しない。

- `eyecatchImage` - 画像ファイルのパス（Markdown ファイルからの相対パス。png、jpg、webp、gif、svg に対応）
- `eyecatchEmoji` - 絵文字

### sync - 記事の同期

投稿されている記事を取得して、指定したディレクトリに格納する。

```bash
cms-cli sync <directory>
```

#### 引数

- `<directory>` - 記事を保存するディレクトリパス（必須）

#### 動作

1. API から全記事（公開・非公開それぞれ最大 100 件）を取得
2. 指定されたディレクトリに記事をファイルとして保存
3. ファイルが既に存在する場合、更新日を比較して新しい方を優先
4. 以下の情報を標準出力:
   - 新規作成されたファイル
   - 更新されたファイル
   - スキップされたファイル（変更なし）

#### 使用例

```bash
# カレントディレクトリのarticlesフォルダに同期
cms-cli sync ./articles

# 絶対パスで指定
cms-cli sync /path/to/articles
```

#### 出力例

```
Syncing articles to ./articles...

✓ Created: article-1.md
✓ Updated: article-2.md
- Skipped: article-3.md (no changes)

Summary:
  Created: 1
  Updated: 1
  Skipped: 1
  Total: 3
```

### upload-image - 画像のアップロード

画像を WebP に変換し、API が発行した署名付き URL へアップロードする。アップロード後の配信パス（例: `/thumbnails/xxxx.webp`）を標準出力に出力する。画像はサイトのドメインから配信されるため、API のベース URL は付けない。

```bash
cms-cli upload-image <file> [--max-size <number>] [--quality <number>]
```

### preview - 記事のプレビュー

カレントディレクトリの `articles/` 直下にある記事ファイル（.md / .mdx）を、サイトと同じ見た目でプレビューする。Vite の開発サーバーを内部で起動するため、利用側で Vite の設定は不要（カレントディレクトリの `vite.config.*` は読み込まない）。

```bash
cms-cli preview [--dir <directory>] [--port <number>]
```

#### オプション

- `--dir <directory>` - 記事ファイルのディレクトリ（デフォルト: `articles`）
- `--port <number>` - ポート番号（デフォルト: 5173）

#### 動作

- `/` に記事一覧、`/articles/<slug>` に記事を表示する
- タイトル・タグ・slug・作成日は frontmatter から読む（`post` と同じ解釈）。slug がなければファイル名、作成日がなければファイルの更新日時を使う。更新日はファイルの更新日時、閲覧数は 0
- 本文は `@kanaru0928/article-renderer` で変換する（リンクカードの OGP も取得する）
- 記事を編集すると、ページを再読み込みせずに本文が更新される（HMR）。記事の追加・削除も一覧に反映される
- フォントはシステムフォントで表示する
- slug が重複している場合は警告し、ファイル名順で最初の記事を表示する

#### 使用例

```bash
# package.json の scripts から実行する例
pnpm cms-cli preview
```

### Vite プラグイン

プレビューは Vite プラグインとしても使える。自分の `vite.config.ts` に組み込む場合は `@kanaru0928/cms-cli/vite` の `cmsPreview` を使う。Tailwind CSS のプラグインも含むため、別途追加しない。プレビューは `/` と `/articles/*` で表示する。

```ts
import { cmsPreview } from "@kanaru0928/cms-cli/vite";
import { defineConfig } from "vite";

export default defineConfig({
	appType: "custom",
	plugins: [cmsPreview({ articlesDir: "articles" })],
});
```

#### 仕組み

- 記事ファイルを、`renderArticle` で変換した HTML・island の名前・メタデータを export する JS モジュールに変換する
- 記事一覧は仮想モジュール（`virtual:cms-preview/articles`）で、記事モジュールを動的 import する
- 各モジュールは自身を HMR で受け入れ、新しい内容をイベントでクライアントに渡す。クライアントは `ArticleBody` の HTML を差し替え、island を再ハイドレートする
- クライアント（React を含む）はビルド済みのファイルを配信するため、利用側の Vite で依存を解決・事前バンドルしない

## 開発

### テストの実行

```bash
pnpm test
```

### ビルド

`@kanaru0928/article-renderer` をバンドルに含めるため、先にビルドしておく。

```bash
pnpm --filter @kanaru0928/article-renderer run build
pnpm build
```

### 公開

`publishConfig.registry` で GitHub Packages（`https://npm.pkg.github.com`）に公開する。`write:packages` スコープの classic token を `.npmrc` に設定し、ビルド後に `pnpm publish` を実行する。
