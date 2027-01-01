# このリポジトリでの進め方

物販の仕事で使うプラグイン集。Claude Code・Codex・Antigravity・Grok のどれでも同じスキルが使える。公開リポジトリなので、誰に見られてもよいものだけを置く。

## プラグインやスキルを作る・直すとき

プラグイン・スキル・エージェント・フック・コマンドは、harness-creator の手順で作る。手書きで始めない。ツールごとの違い（置き場所・定義の形・呼び出し方）と完成後の検査を、手順の側が受け持っているため。

1. `main` で作業を始めない。`git switch -c 変更の名前` でブランチを作る。
2. `npm run setup` で harness-creator を `.harness/` に置く。版は `harness.json` で固定している。
3. `.harness/plugins/harness-creator/skills/run-build-skill/SKILL.md` を読み、`create`（新規）・`improve`（改善）・`audit`（点検）から選んで進める。
   - スキルを足す場所は `plugins/<プラグイン名>/skills/<スキル名>/`。今あるプラグインに合うなら、そこへ足す。
   - 新しいプラグインを作るときは、下の「新しいプラグインを作るとき」も行う。
   - 新しいスキルの名前は `run-buppan-` で始める（例: `run-buppan-profit`）。harness-creator の生成器が、`run-` などで始まる名前だけを受け付けるため。
   - 目的、使う場面、完了の条件が依頼から読み取れないときは、作る前に依頼した人へ聞く。
   - `.harness/` の中は読むだけにし、書き換えない。
4. `plugins/<プラグイン名>/.claude-plugin/plugin.json` の `version` を上げ、`npm run sync` を実行する。
5. `npm run check` と `npm test` を通す。
6. `npm run try -- <claude | codex | agy | grok> "話しかける言葉"` で、変えたスキルを実際に動かす。`buppan-kit` 以外のプラグインは、先頭に `PLUGIN=<プラグイン名>` を付ける。
7. 依頼した人に結果を見せ、送ってよいと返事をもらってから、コミットして `npm run pr -- "変更の題名" --why "なぜ変えるのか"` を実行する。マージは人が行う。

## 新しいプラグインを作るとき

扱う仕事や使う人が今のプラグインと分かれるときに作る。1つの作業を足すだけなら、今のプラグインのスキルにする。

1. 名前は `buppan-` で始める。
2. 中に入れるスキルを先に作り、続けて harness-creator の `create` を種類 `plugin-composition` で使い、`plugins/<プラグイン名>/` に土台を作る。
3. 生成された `.claude-plugin/plugin.json` に `"author": { "name": "daishiman" }` を足す。生成器は書かないため。
4. `.codex-plugin-overrides.json` に、日本語の表示名と紹介文を `buppan-kit` と同じ形で書く。
5. `.claude-plugin/marketplace.json` の `plugins` に1件足す。
6. README の「1. 入れる」と「2. 更新する」に、そのプラグインの入れ方を足す。

## 手で書くファイル、作られるファイル

| ファイル | 扱い |
|---|---|
| `plugins/*/skills/` | 手順に沿って書く |
| `plugins/*/assets/` | 表のひな形と、作り物の見本。直接直す。実際の値は入れない |
| `plugins/*/plugin-composition.yaml`、`plugins/*/README.md` | プラグインを作るときに harness-creator が作る。部品を増やしたら直す |
| `plugins/*/references/package-contract.json` | 配る前の検査が読むスキルの一覧。部品を増やしたら直す |
| `plugins/*/.claude-plugin/plugin.json` | 名前・版・説明の元。ここを直す |
| `plugins/*/.codex-plugin-overrides.json` | 日本語の表示名や紹介文の元。ここを直す |
| `.claude-plugin/marketplace.json` | プラグインを増やしたときに1件足す |
| `plugins/*/plugin.json`、`plugins/*/.codex-plugin/plugin.json`、`.agents/plugins/marketplace.json` | `npm run sync` が作る。直接直さない |

## スキルに求めること

- 専門用語を知らない人が、普段の言葉で頼めば動く。
- 購入・出品・送信・削除など取り消しにくい操作は、実行の直前に内容を見せて本人の返事を待つ。
- 調べた価格や在庫には、調べた日時と出どころを付ける。確かめられなかった数字を推測で埋めない。

## 入れないもの

パスワード・APIキー・ログイン情報、取引先や顧客の名前、仕入れや売上の実データ、個人のメールアドレス、パソコンの利用者名が入ったパス。
