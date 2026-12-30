# buppan-plugins

物販の仕事で使うプラグイン集です。Codex・Antigravity・Claude Code で同じスキルを使えます。

| 知りたいこと | 見る場所 |
|---|---|
| 自分のパソコンに入れたい | [1. 入れる](#1-入れる) |
| 新しい版にしたい | [2. 更新する](#2-更新する) |
| スキルを直したい・足したい | [3. 変更して送る](#3-変更して送る) |
| どのファイルが何か知りたい | [4. フォルダの中身](#4-フォルダの中身) |

---

## 1. 入れる

> [!IMPORTANT]
> 非公開のリポジトリです。招待された GitHub アカウントで、先にログインしておく必要があります（`gh auth login`）。

使っているツールの欄だけ実行します。

**Codex**

```sh
codex plugin marketplace add daishiman/buppan-plugins
codex plugin add buppan-kit@buppan
```

**Antigravity**

```sh
agy plugin install https://github.com/daishiman/buppan-plugins/tree/main/plugins/buppan-kit
```

**Claude Code**

```sh
claude plugin marketplace add daishiman/buppan-plugins
claude plugin install buppan-kit@buppan
```

> [!TIP]
> 入れたら新しい会話を開き、「物販キットで何ができるか教えて」と聞くと、入っている版と使えるスキルが返ってきます。

---

## 2. 更新する

| ツール | コマンド |
|---|---|
| Codex | `codex plugin marketplace upgrade buppan` のあと `codex plugin add buppan-kit@buppan` |
| Antigravity | 入れたときと同じコマンドをもう一度 |
| Claude Code | `claude plugin marketplace update buppan` のあと `claude plugin update buppan-kit@buppan` |

---

## 3. 変更して送る

GitHub Actions は使いません。検査は手元で行い、通ったものだけを送ります。

```mermaid
flowchart LR
  A["1 ブランチを作る"] --> B["2 スキルを直す<br>版を上げる"]
  B --> C["3 手元で検査"]
  C -->|OK| D["4 コミット"]
  C -->|NG| B
  D --> E["5 プルリクエスト"]
  E --> F["6 GitHubで見て<br>マージ"]
  classDef work fill:#E8F1FB,stroke:#2F6FB3,color:#12324F
  classDef check fill:#FFF3DC,stroke:#C27C0E,color:#4A2F05
  classDef send fill:#E6F4EA,stroke:#2E7D4F,color:#123A24
  class A,B,D work
  class C check
  class E,F send
```

| 手順 | コマンド |
|---|---|
| 最初の1回だけ | `npm run setup` |
| 1. ブランチを作る | `git switch -c add-xxx` |
| 2. スキルを直す | 3つの `plugin.json` の `version` も上げる |
| 3. 手元で検査 | `npm run check` |
| 4. コミット | `git add -A && git commit -m "変えたこと"` |
| 5. プルリクエスト | `npm run pr -- "変更の題名"`（終わると手元は `main` に戻る） |
| 6. マージしたあと | `git pull --ff-only`（手元の `main` を最新にする） |

> [!NOTE]
> 検査が NG のときは送信されません。`main` への直接の送信も止まります。

> [!CAUTION]
> 次のものは入れません。
> - パスワード・APIキー・ログイン情報
> - 取引先や顧客の情報、仕入れや売上の実データ

---

## 4. フォルダの中身

**スキルとその定義**（`plugins/buppan-kit/` の中）

| ファイル | 役割 |
|---|---|
| `skills/` | スキル本体。3つのツールが同じものを読む |
| `plugin.json` | Antigravity 用の定義 |
| `.codex-plugin/plugin.json` | Codex 用の定義 |
| `.claude-plugin/plugin.json` | Claude Code 用の定義 |

**リポジトリ全体の仕組み**

| ファイル | 役割 |
|---|---|
| `.agents/plugins/marketplace.json` | Codex 用のプラグイン一覧 |
| `.claude-plugin/marketplace.json` | Claude Code 用のプラグイン一覧 |
| `scripts/check.mjs` | 手元の検査 |
| `scripts/pr.mjs` | 検査してからプルリクエストを作る |
| `.githooks/pre-push` | 送信の直前に検査を走らせる |
