# buppan-plugins

物販の仕事で使うプラグイン集です。Codex・Antigravity・Claude Code で同じスキルを使えます。
このリポジトリは非公開で使います。

## フォルダの中身

| 場所 | 役割 |
|---|---|
| `plugins/buppan-kit/skills/` | スキル本体。3つのツールが同じものを読む |
| `plugins/buppan-kit/plugin.json` | Antigravity 用の定義 |
| `plugins/buppan-kit/.codex-plugin/plugin.json` | Codex 用の定義 |
| `plugins/buppan-kit/.claude-plugin/plugin.json` | Claude Code 用の定義 |
| `.agents/plugins/marketplace.json` | Codex 用のプラグイン一覧 |
| `.claude-plugin/marketplace.json` | Claude Code 用のプラグイン一覧 |
| `scripts/check.mjs` | 手元の検査 |
| `scripts/pr.mjs` | 検査してからプルリクエストを作る |

## 変更の流れ

GitHub Actions は使いません。検査は手元で行います。

```sh
npm run setup                      # 最初の1回だけ。送信前の検査を有効にする
git switch -c add-xxx              # 1. ブランチを作る
                                   # 2. スキルを直し、3つの plugin.json の version を上げる
npm run check                      # 3. 手元で検査する
git add -A && git commit -m "..."  # 4. コミットする
npm run pr -- "変更の題名"          # 5. 検査 → 送信 → プルリクエスト作成
```

検査が NG のときは送信されません。`main` への直接の送信も止まります。マージは GitHub の画面で内容を見てから行います。

## 入れないもの

- パスワード・APIキー・ログイン情報
- 取引先や顧客の情報、仕入れや売上の実データ
