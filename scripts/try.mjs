// 手元のプラグインを、普段の設定に入れずに実際に動かす。ログインは普段のものを使い、AI の利用枠を使う。
// 使い方: npm run try -- <claude | codex | agy | grok> ["話しかける言葉"]（言葉を省くと会話の画面が開く）
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { root } from './harness.mjs';
import { TOOLS, toolNames } from './tools.mjs';

const [name, ...words] = process.argv.slice(2);
const tool = TOOLS[name];
if (!tool) { console.error(`使い方: npm run try -- <${toolNames}> ["話しかける言葉"]`); process.exit(2); }
const plugin = process.env.PLUGIN ?? 'buppan-kit';
if (!readdirSync(join(root, 'plugins')).includes(plugin)) { console.error(`plugins/${plugin} がありません`); process.exit(2); }
const prompt = words.join(' ').trim();

// 空の作業フォルダで動かすので、このリポジトリのファイルは変わらない
const work = realpathSync(mkdtempSync(join(tmpdir(), 'buppan-try-')));
let status = 1;
try {
  const args = [];
  if (name === 'claude') args.push('--plugin-dir', join(root, 'plugins', plugin));
  else cpSync(join(root, 'plugins', plugin), join(work, '.agents'), { recursive: true }); // 3つとも .agents/skills/ を読む
  args.push(...(prompt ? tool.once(prompt) : []));
  console.error(`${tool.label} で ${plugin} を動かします`);
  // Grok は、信頼していないフォルダのスキルを黙って読まない。`--trust` は普段の設定に記録が残るので、この起動だけ確認を外す
  const env = name === 'grok' ? { ...process.env, GROK_FOLDER_TRUST: '0' } : process.env;
  const r = spawnSync(tool.cmd, args, { cwd: work, env, stdio: ['inherit', 'inherit', 'inherit'] });
  if (r.error?.code === 'ENOENT') console.error(`${tool.label}（${tool.cmd}）が入っていません`);
  status = r.status ?? 1;
} finally { rmSync(work, { recursive: true, force: true }); }
process.exit(status);
