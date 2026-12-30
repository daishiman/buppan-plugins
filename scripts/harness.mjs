// harness-creator（プラグインとスキルを作る・直すための道具）を、harness.json に書いた版で .harness/ に置き、呼び出す。
// 使うツールやパソコンが違っても、GitHub Actions でも、同じ版で同じ結果になるようにするため。
// 使い方: node scripts/harness.mjs get | sync | sync --check
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pin = JSON.parse(readFileSync(join(root, 'harness.json'), 'utf8'));
const store = join(root, '.harness');
export const harnessPath = `.harness/${pin.path}`; // リポジトリのルートから見た場所

// 送信の直前（pre-push）に呼ばれると GIT_DIR がこのリポジトリを指している。外さないと .harness/ でなくこちらを書き換えてしまう
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
const git = (...args) => {
  const r = spawnSync('git', ['-C', store, ...args], { encoding: 'utf8', timeout: 120000, env });
  if (r.status !== 0) throw new Error(`harness-creator を取得できません（git ${args[0]}）: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout.trim();
};

export function harnessVersion() {
  return JSON.parse(readFileSync(join(root, harnessPath, 'plugin.json'), 'utf8')).version;
}

// 指定の版がまだ無いときだけ取りに行く
export function getHarness() {
  if (existsSync(join(store, '.git')) && existsSync(join(root, harnessPath, 'plugin.json')) && git('rev-parse', 'HEAD') === pin.commit) return harnessVersion();
  mkdirSync(store, { recursive: true });
  if (!existsSync(join(store, '.git'))) git('init', '-q');
  git('config', 'core.sparseCheckout', 'true');
  git('sparse-checkout', 'set', '--no-cone', `/${pin.path}/`);
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', pin.repository, pin.commit);
  git('-c', `remote.origin.url=${pin.repository}`, '-c', 'remote.origin.promisor=true', 'checkout', '-q', '--force', '--detach', pin.commit);
  return harnessVersion();
}

// .claude-plugin/plugin.json を元に、Codex・Antigravity 用の定義と Codex 用の一覧を作る（check なら比べるだけ）
export function sync(check = false) {
  const r = spawnSync('python3', ['-I', join(root, harnessPath, 'scripts/sync-plugin-platforms.py'),
    '--repo-root', root, '--all', '--marketplace-name', 'buppan', check ? '--check' : '--apply'], { encoding: 'utf8', timeout: 120000 });
  return { ok: r.status === 0, text: ((r.stdout ?? '') + (r.stderr ?? '') + (r.error?.message ?? '')).trim() };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [cmd, flag] = process.argv.slice(2);
  if (!['get', 'sync'].includes(cmd)) { console.error('使い方: node scripts/harness.mjs get | sync | sync --check'); process.exit(2); }
  try { console.log(`harness-creator ${getHarness()}（${harnessPath}）`); }
  catch (e) { console.error(e.message); process.exit(1); }
  if (cmd === 'sync') {
    const r = sync(flag === '--check');
    if (!r.ok) { console.error(r.text); process.exit(1); }
    console.log(flag === '--check' ? '各ツール用の定義はそろっています' : '各ツール用の定義をそろえました');
  }
}
