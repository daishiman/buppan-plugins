# buppan-plugins

物販の仕事を手伝う、AIツール用のプラグイン集です。Claude Code・Codex・Antigravity・Grok のどれでも、普段の言葉で頼むと動きます。今入っているのは、無在庫販売を中心に手伝う「物販キット」（`buppan-kit`）です。

**使う人**

| 知りたいこと | 見る場所 |
|---|---|
| 何を頼めるのか | [できること](#できること) |
| 自分のパソコンに入れたい | [1. 入れる](#1-入れる) |
| 入れた後、何をすればよいか | [入れたら、こう話しかける](#入れたらこう話しかける) |
| 新しい版にしたい | [2. 更新する](#2-更新する) |

**作る人**

| 知りたいこと | 見る場所 |
|---|---|
| プラグインやスキルを作りたい・直したい | [3. 作る・直す](#3-作る直す) |
| 送る前に試したい | [4. 手元で試す](#4-手元で試す) |
| 変更を送りたい | [5. 送る](#5-送る) |
| どのファイルが何か知りたい | [6. フォルダの中身](#6-フォルダの中身) |

---

## できること

| 場面 | 頼み方の例 |
|---|---|
| 商品を選ぶ | 「儲かりそうな商品を探して」「いくらで売ればいい？」 |
| 出品する | 「出品の文を作って」 |
| 見張る | 「在庫が切れてないか見て」 |
| 売れた後 | 「売れたけど次どうする？」 |
| 表を作る・つなぐ | 「物販の表を作って」「チームの人も使えるようにしたい」 |
| 使いにくい所を伝える | 「ここが使いにくい」 |

- 表は Google スプレッドシートです。ひな形から自分の Google ドライブに作り、共有した人と一緒に見て直せます。利益の基準も、表の値を書き換えれば変わります。
- 「売れた」「送った」や気づきは、話に出ただけで記録されます。「残して」と頼む必要はありません。

**人がすること**

- 公開、購入、購入者への送信、返金は人が行います。店の画面とは、まだつながっていません。
- 最初の表では、商品ページや相場は人が見て、その値をAIに貼ります。AIだけで商品を探し回ることはしません。

頼み方の一覧と、作れる表の種類は[物販キットの説明](plugins/buppan-kit/README.md)にあります。

---

## 1. 入れる

使っているツールの欄だけ実行します。表の計算に [Node.js](https://nodejs.org/) 22 以上を使うので、先に入れておきます（見本を試すだけでも要ります）。

**Claude Code**

```sh
claude plugin marketplace add daishiman/buppan-plugins
claude plugin install buppan-kit@buppan
```

**Codex**

```sh
codex plugin marketplace add daishiman/buppan-plugins
codex plugin add buppan-kit@buppan
```

**Antigravity**

```sh
agy plugin install https://github.com/daishiman/buppan-plugins/tree/main/plugins/buppan-kit
```

**Grok**

```sh
grok plugin marketplace add daishiman/buppan-plugins
grok plugin install buppan-kit --trust
```

### 入れたら、こう話しかける

新しい会話を開き、「物販キットで何ができるか教えて」と聞きます。入っている版と使えるスキルが返ってくれば、入っています。次は、自分に合うものを1つ選びます。

| 今の状況 | 話しかける言葉 | 起きること |
|---|---|---|
| まず流れだけ見たい | 「見本で無在庫販売を試したい」 | 作り物の値で一通り試せる。Google の準備は要らない |
| 自分の表を作りたい | 「物販の表を作って」 | Google につなぐ準備を1つずつ案内し、表を作る |
| 表がもうある | 「物販の表につなぎたい」 | 今ある表とつなぐ |
| 管理者から招待の文をもらった | 合い言葉を貼って「物販キットをこれで始めたい」 | チームの表につなぐ |
| チームに広げたい（管理者） | 「チームの人も使えるようにしたい」 | 接続を1つ作り、招待の文を用意する |

- 物販の仕事をするフォルダを1つ決め、毎回そこを開いて話します。ほかのフォルダでは、話した事が記録されないことがあります。
- Google の許可の画面は、本人が読んで押します。パスワードや接続ファイルの中身は、AIとの会話に貼らないでください。
- ふつうの文章作りと受け取られたら、頭に「物販キットで」と付けます。

つなぎ方の違いと詳しい手順は、[表につなぐ準備](plugins/buppan-kit/skills/run-buppan-sheet/references/setup.md)にあります。

---

## 2. 更新する

| ツール | コマンド |
|---|---|
| Claude Code | `claude plugin marketplace update buppan` のあと `claude plugin update buppan-kit@buppan` |
| Codex | `codex plugin marketplace upgrade buppan` のあと `codex plugin add buppan-kit@buppan` |
| Antigravity | 入れたときと同じコマンドをもう一度 |
| Grok | `grok plugin marketplace update` のあと `grok plugin update buppan-kit` |

---

## 3. 作る・直す

プラグインもスキルも、[harness-creator](https://github.com/daishiman/harness-dev/tree/main/plugins/harness-creator) という、作る手順と検査をまとめた道具で作ります。作りたいことを普段の言葉で伝えると、使っているツールの会話が開き、手順に沿って進みます。

**最初の1回だけ**（Node.js 22 以上、Python 3、Git が必要です。プルリクエストを送る人は GitHub CLI の `gh` も使います）

```sh
git clone https://github.com/daishiman/buppan-plugins && cd buppan-plugins
npm run setup
```

**作る・直す**

| やりたいこと | 伝え方の例 |
|---|---|
| 今のプラグインにスキルを足す | `npm run skill -- claude "仕入れ値と販売価格から利益を計算するスキルを作って"` |
| 新しいプラグインを作る | `npm run skill -- claude "在庫管理のプラグインを新しく作って。最初は在庫の一覧を作るスキルだけ"` |
| 今あるものを直す | `npm run skill -- claude "利益計算のスキルで、送料も引くようにして"` |

始める前に、`git switch -c add-profit` のように作業用のブランチを作ります。

`claude` のところは `codex`・`agy`・`grok` に変えられます。harness-creator をそれぞれのツールに入れておく必要はありません。`npm run setup` が、決まった版をこのフォルダの中（`.harness/`）に用意します。

> [!NOTE]
> このフォルダでツールを開いて、いつもどおり話しかけても同じ手順で進みます。手順は [AGENTS.md](AGENTS.md) に書いてあり、4つのツールが自動で読みます。

---

## 4. 手元で試す

| 確かめること | コマンド | AI の利用枠 |
|---|---|---|
| ファイルの決まりごとと、各ツールに入るか | `npm run check` | 使わない |
| 表の読み書き・計算・記録と、検査・送信の仕組みが正しく動くか | `npm test` | 使わない |
| 変えたスキルが実際に動くか | `npm run try -- codex "話しかける言葉"` | 使う |

`npm test` は本物の Google にはつながず、代役を相手に確かめます。`npm run try` は、普段の設定に何も入れずに、手元のプラグインをその場だけ動かします。言葉を省くと会話の画面が開きます。`buppan-kit` 以外のプラグインを動かすときは、`PLUGIN=プラグイン名 npm run try -- ...` と書きます。

---

## 5. 送る

手元と GitHub の両方で同じ検査をします。

```mermaid
flowchart LR
  A["1 ブランチを作る"] --> B["2 作る・直す"]
  B --> C["3 手元で検査し<br>動かしてみる"]
  C -->|OK| D["4 プルリクエスト"]
  C -->|NG| B
  D --> E["5 GitHub Actions<br>が検査"]
  E -->|OK| F["6 中身を見て<br>マージ"]
  E -->|NG| B
  classDef work fill:#E8F1FB,stroke:#2F6FB3,color:#12324F
  classDef check fill:#FFF3DC,stroke:#C27C0E,color:#4A2F05
  classDef send fill:#E6F4EA,stroke:#2E7D4F,color:#123A24
  class A,B work
  class C,E check
  class D,F send
```

| 手順 | コマンド |
|---|---|
| 版を上げる（`plugins/` の中を変えたとき） | `plugins/buppan-kit/.claude-plugin/plugin.json` の `version` を直して `npm run sync` |
| コミットする | `git add -A && git commit -m "変えたこと"` |
| プルリクエスト | `npm run pr -- "変更の題名" --why "なぜ変えるのか"` |
| マージしたあと | `git pull --ff-only` |

`npm run pr` は、検査とテストが通ったときだけ送ります。プルリクエストの本文のうち、コミット・変わるスキル・版・検査の結果は自動で入ります。実際に動かした結果や見てほしい点は、画面で書き足します。終わると手元は `main` に戻ります（別の worktree で作業しているときは、そのままです）。

> [!CAUTION]
> このリポジトリは誰でも見られます。次のものは入れません。
> - パスワード・APIキー・ログイン情報
> - 取引先や顧客の名前、仕入れや売上の実データ
> - 個人のメールアドレス、パソコンの利用者名が入ったパス

---

## 6. フォルダの中身

どのファイルを直接直してよく、どれを `npm run sync` が作るかは、[AGENTS.md の表](AGENTS.md#手で書くファイル作られるファイル)にあります。

**プラグイン**（`plugins/buppan-kit/` の中）

| ファイル | 役割 |
|---|---|
| `skills/` | スキル本体。4つのツールが同じものを読む。表を読み書きする道具は `skills/run-buppan-sheet/scripts/` にある |
| `.claude-plugin/plugin.json` | 名前・版・説明の元。Claude Code と Grok が読む |
| `.codex-plugin-overrides.json` | 日本語の表示名と紹介文の元 |
| `README.md` | 頼み方の例とスキルの対応、作れる表の種類 |
| `assets/hinagata/` | 表のひな形。「物販の表を作って」と頼むと、ここから表ができる。実際の値は入れない |
| `assets/sample/` | 作り物の見本の表。実際の値は入れない |
| `assets/chumon-mail.gs` | 店の注文メールを見て表に知らせる Google Apps Script。初めは切ってある |
| `plugin-composition.yaml`、`references/package-contract.json` | 中に入れたスキルの一覧。配る前の検査が読む |
| `plugin.json` | Codex・Antigravity などが読む定義 |
| `.codex-plugin/plugin.json` | Codex 用の定義の控え |

**リポジトリ全体の仕組み**

| ファイル | 役割 |
|---|---|
| `AGENTS.md` | AI に守ってもらう進め方。`CLAUDE.md` はこれを読み込むだけ |
| `harness.json` | 使う harness-creator の版 |
| `.claude-plugin/marketplace.json` | Claude Code・Grok 用のプラグイン一覧 |
| `.agents/plugins/marketplace.json` | Codex 用のプラグイン一覧（`npm run sync` が作る） |
| `scripts/` | `npm run` で動く道具 |
| `tests/` | 表の道具と、検査・送信の仕組みのテスト |
| `.github/workflows/check.yml` | GitHub Actions での検査 |
| `.github/pull_request_template.md` | プルリクエストの本文の型 |
| `.githooks/pre-push` | 送信の直前に検査とテストを走らせる |
