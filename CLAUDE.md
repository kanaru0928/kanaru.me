# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

React Router v7 (旧Remix) をベースとした個人ポートフォリオサイト。SSR対応のフルスタックアプリケーション。

### モノレポ構成

- `apps/web/` - フロントエンドアプリケーション (React Router v7)
- `infrastructure/` - インフラストラクチャ (AWS CDK)
- `functions/` - サーバーレス関数
- `packages/cms/` - 記事の CMS（DynamoDB / S3）ライブラリ。web は記事の取得に使用
- `packages/article-renderer/` - 記事本文の変換（サーバー）と表示コンポーネント、記事表示の CSS（`article.css`、テーマ・prose）とレイアウト（`ArticleLayout`）。web と cms-cli の preview は記事の表示に使用
- `cms-cli/` - 記事の管理とプレビューの CLI（`@kanaru0928/cms-cli`、GitHub Packages で公開）。article-renderer をバンドルに含めるため、ビルド前に article-renderer をビルドする

web は `@kanaru0928/cms` と `@kanaru0928/article-renderer` の `dist` を参照するため、web のビルド前に `pnpm --filter @kanaru0928/cms --filter @kanaru0928/article-renderer run build` を実行する。

## 開発コマンド

### Webアプリケーション (apps/web/)

```bash
# 開発サーバー起動
cd apps/web && pnpm dev

# 型チェック
cd apps/web && pnpm typecheck

# ビルド
cd apps/web && pnpm build

# プロダクション起動
cd apps/web && pnpm start

# Lintとフォーマット (Biome)
cd apps/web && pnpm biome check --write
```

### リポジトリルート

```bash
# 依存関係インストール
pnpm install

# Husky初期化（Git hooks）
pnpm prepare
```

## アーキテクチャ

### プロジェクト構造

```
apps/web/
├── app/
│   ├── routes/           # ページルート（ファイルベースルーティング）
│   ├── features/         # 機能別モジュール
│   │   ├── top-page/     # トップページ関連
│   │   └── navbar/       # ナビゲーション関連
│   ├── components/       # 共通コンポーネント
│   ├── root.tsx          # アプリケーションルート
│   └── routes.ts         # ルート設定（flatRoutes使用）
```

### 技術スタック

- **フレームワーク**: React Router v7 (SSR対応)
- **スタイリング**: DaisyUI + TailwindCSS v4
- **ビルドツール**: Vite
- **Linter/Formatter**: Biome
- **言語**: TypeScript
- **パッケージマネージャー**: pnpm

### ルーティング

- ファイルベースルーティング（`@react-router/fs-routes`）
- `app/routes/` 配下のファイルが自動的にルートとして認識される
- `_index.tsx` がインデックスルート、他のファイル名がパスに対応

### レイアウトシステム

- `root.tsx` の `Layout` コンポーネントが全ページ共通レイアウトを提供
- `NavbarProvider` でナビゲーションバーを全ページに配置
- エラーバウンダリーも `root.tsx` で定義

## コーディング規約

### スタイリング

スタイリングにはDaisyUIを使用してください。補助的にTailwindCSSも使用可能です。Module CSSは使用しないでください。
DaisyUIのコンポーネントを優先的に使用し、必要に応じてTailwindCSSでカスタマイズしてください。
DaisyUIの詳細の取得はcontext7 MCPを使用できます。

### コードスタイル

- Biomeでフォーマットとリントを実施
- ダブルクォート使用（`quoteStyle: "double"`）
- インポート自動整理有効

## テスト

- **E2Eテスト**: UI作成後は必ずPlaywright MCPツールを活用してテストを実施してください。

## Playwright MCP使用ルール

### 絶対的な禁止事項

1. **いかなる形式のコード実行も禁止**
   - Python、JavaScript、Bash等でのブラウザ操作
   - MCPツールを調査するためのコード実行
   - subprocessやコマンド実行によるアプローチ

2. **利用可能なのはMCPツールの直接呼び出しのみ**
   - playwright:browser_navigate
   - playwright:browser_screenshot
   - 他のPlaywright MCPツール

3. **エラー時は即座に報告**
   - 回避策を探さない
   - 代替手段を実行しない
   - エラーメッセージをそのまま伝える
