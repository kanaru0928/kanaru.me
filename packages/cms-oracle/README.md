# cms-oracle

Go 製 cms（`cms/`）の振る舞いを記録したテストオラクル（ゴールデンテスト）。
シナリオをターゲットに対して実行し、各ステップの status / 正規化した body / Cache-Control と、ステップ後の DynamoDB・S3 の状態を `golden/` に記録・比較する。

## 前提

- podman（`podman machine` が起動済み）
- Go の環境変数（Go 1.27 ではビルドできないため指定が必須）

```bash
export PATH=/usr/local/go/bin:$PATH GOEXPERIMENT=jsonv2 GOTOOLCHAIN=go1.26.3
```

## 実行方法

```bash
# ローカルの DynamoDB（:8000）と S3 互換の garage（:3900）を起動する
cd cms && podman compose up -d && cd ..

# Go 実装に対して実行し、golden/ を書き直す
pnpm --filter @kanaru0928/cms-oracle record

# ターゲット（既定は go）に対して実行し、golden/ と比較する
pnpm --filter @kanaru0928/cms-oracle verify

# TS 実装（packages/cms）に対して実行する（TS 専用のシナリオも実行する）
pnpm --filter @kanaru0928/cms build
CMS_ORACLE_TARGET=ts pnpm --filter @kanaru0928/cms-oracle verify

# cms-api（functions/cms-api）の Lambda ハンドラーに対して実行する（認証ありの操作のみハンドラー経由）
CMS_ORACLE_TARGET=lambda pnpm --filter @kanaru0928/cms-oracle verify

# 後片付け
cd cms && podman compose down
```

- Go 実装（`cmd/api`）はビルドして 3000 番で起動し、終了時に停止する。
- ターゲットは環境変数 `CMS_ORACLE_TARGET` で選ぶ（`src/targets.ts`）。
- Biome は `pnpm --filter @kanaru0928/cms-oracle run ci` で実行する（`pnpm ci` は pnpm の組み込みコマンドになるため `run` を付ける）。

## 構成

| ファイル                               | 内容                                       |
| -------------------------------------- | ------------------------------------------ |
| `src/target.ts`                        | 操作を抽象化した `Target` インターフェース |
| `src/go-target.ts`                     | Go 実装のアダプタ（HTTP）                  |
| `src/ts-target.ts`                     | TS 実装のアダプタ（操作層を直接呼ぶ）      |
| `src/lambda-target.ts`                 | cms-api の Lambda ハンドラーのアダプタ     |
| `src/ts-only.test.ts`                  | TS 実装で意図的に変更した振る舞いの検証    |
| `src/scenarios.ts`                     | シナリオ                                   |
| `src/runner.ts`                        | シナリオの実行と記録                       |
| `src/normalize.ts`                     | 日時・事前署名 URL などの正規化            |
| `src/compare.ts`                       | 比較ポリシー                               |
| `src/record.ts` / `src/verify.test.ts` | record / verify                            |

## 正規化と比較ポリシー

- 日時はシナリオ全体で古い順に `<time:N>` へ置き換える（同じ日時は同じトークン）。秒精度のため、成功した upsert の後は秒が変わるまで待ってから次の upsert を送る。
- 事前署名 URL は bucket / key / アルゴリズム / 有効期限 / 署名対象ヘッダー / クレデンシャルのスコープに分解し、署名値と日時は除く。発行した URL へ実際にアップロードした結果も記録する。
- レスポンス中の `tags` は順序を持たない（DynamoDB の文字列セット）ためソートする。
- 1000 文字を超える文字列は長さとハッシュに置き換える。状態が直前から変わらない場合は `"unchanged"` と記録する。
- 400（Go では OpenAPI バリデーターが返す）の body は形のみ比較する。
- Cache-Control は認証ありの操作のみ比較する。
- 後から付けたタグで絞り込んだ一覧の `createdAt` は比較しない（Go はタグを付けた日時、TS 実装は記事の作成日時を返す。`src/compare.ts`）。

## ターゲットを追加する場合

`Target` を実装して `src/targets.ts` に登録する。テーブル・バケット・プレフィックスは `src/environment.ts` の値を使う。
詳細取得で本文の代わりに事前署名 URL を返す実装では、アダプタが URL から本文を取得して `content` に埋める（`src/ts-target.ts`）。
