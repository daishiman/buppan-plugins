// harness-creator を使って、プラグインやスキルを作る・直す・点検する会話を始める。
// 使い方: npm run skill -- <claude | codex | agy | grok> "作りたいこと・直したいこと"
import { spawnSync } from 'node:child_process';
import { getHarness, harnessPath, root } from './harness.mjs';
import { TOOLS, toolEnv, toolNames } from './tools.mjs';

const [name, ...words] = process.argv.slice(2);
const print = words[0] === '--print'; // 起動せず、渡す言葉だけを表示する
const request = words.slice(print ? 1 : 0).join(' ').trim();
const tool = TOOLS[name];
if (!tool || !request) {
  console.error(`使い方: npm run skill -- <${toolNames}> "作りたいこと・直したいこと"`);
  process.exit(2);
}
let version;
try { version = getHarness(); } catch (e) { console.error(e.message); process.exit(1); }

// どのツールにも harness-creator を入れておく必要がないよう、手順書の場所を直接渡す
const prompt = `このリポジトリの AGENTS.md に従って進めてください。
harness-creator ${version} の手順書 ${harnessPath}/skills/run-build-skill/SKILL.md を読み、依頼に合うモード（create・improve・audit）で使ってください。

依頼: ${request}`;
if (print) { console.log(prompt); process.exit(0); }
const r = spawnSync(tool.cmd, tool.open(prompt), { cwd: root, env: toolEnv(), stdio: 'inherit' });
if (r.error?.code === 'ENOENT') console.error(`${tool.label}（${tool.cmd}）が入っていません`);
process.exit(r.status ?? 1);
