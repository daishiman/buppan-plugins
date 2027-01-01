---
name: buppan-start
kind: ref
version: 0.1.0
owner: daishiman
source: internal
source-tier: internal
description: 物販キットが正しく入っているかを確かめたいとき、物販キットで何ができるかを知りたいときに使う。
completeness_exempt:
  - "references: 案内の手順が短く、このファイルに全部ある。"
  - "prompts: 案内だけで、ほかの担当へ渡す文を持たない。"
  - "schemas: 答えは短い文で、形はこのファイルにある。"
  - "manifest: 1回読んで答えるだけで、続く工程が無い。"
---

# 物販キットの確認と案内

1. このファイルがあるフォルダの2つ上（プラグインのルート）の `plugin.json` を読み、`version` を確かめる。
2. 同じプラグインの `skills/` にある各 `SKILL.md` の `name` と `description` を読む。
3. 次の形で答える。

```text
物販キット <version> が入っています。
使えるスキル:
- <name>: <description をやさしく1文で>
店とはまだつながっていません。店の操作、購入、返金は人がします。
```

## 守ること

- `skills/` に無い機能を「できる」と案内しない。
- ファイルを読めなかったときは、読めなかったパスをそのまま伝える。版の番号を推測で書かない。
- この案内の中では、購入・出品・送信などの操作をしない。
