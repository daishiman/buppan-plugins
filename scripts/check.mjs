// 手元の検査。GitHub Actions の代わりに、送る前にここで止める。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const errors = [];
const ok = (m) => console.log(`OK    ${m}`);
const ng = (m) => { errors.push(m); console.log(`NG    ${m}`); };
const skip = (m) => console.log(`SKIP  ${m}`);

function readJson(rel) {
  try { return JSON.parse(readFileSync(join(root, rel), 'utf8')); }
  catch (e) { ng(`${rel}: 読めません (${e.message})`); return null; }
}
function git(...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
}

// 1. プラグインの定義
const names = readdirSync(join(root, 'plugins'), { withFileTypes: true })
  .filter((d) => d.isDirectory()).map((d) => d.name).sort();
if (names.length === 0) ng('plugins/ にプラグインがありません');

const versions = {};
for (const name of names) {
  const before = errors.length;
  const found = ['plugin.json', '.claude-plugin/plugin.json', '.codex-plugin/plugin.json']
    .map((f) => [f, readJson(`plugins/${name}/${f}`)]).filter(([, j]) => j);
  for (const [f, j] of found) {
    if (j.name !== name) ng(`${name}/${f}: name が「${j.name}」でフォルダ名と違います`);
    if (!/^\d+\.\d+\.\d+$/.test(j.version ?? '')) ng(`${name}/${f}: version は 1.2.3 の形にしてください`);
  }
  const vs = new Set(found.map(([, j]) => j.version));
  if (vs.size > 1) ng(`${name}: 3つの plugin.json の version がそろっていません (${[...vs].join(' / ')})`);
  versions[name] = found[0]?.[1].version;

  const skillsDir = join(root, 'plugins', name, 'skills');
  const skills = existsSync(skillsDir)
    ? readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
  if (skills.length === 0) ng(`${name}: skills/ にスキルがありません`);
  for (const s of skills) {
    const rel = `plugins/${name}/skills/${s}/SKILL.md`;
    if (!existsSync(join(root, rel))) { ng(`${rel} がありません`); continue; }
    const fm = readFileSync(join(root, rel), 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
    if (!fm) { ng(`${rel}: 先頭の --- で囲む欄がありません`); continue; }
    if (fm.match(/^name:\s*(.+)$/m)?.[1].trim() !== s) ng(`${rel}: name がフォルダ名と違います`);
    if (!fm.match(/^description:\s*\S/m)) ng(`${rel}: description がありません`);
  }
  if (errors.length === before) ok(`${name} ${versions[name]}（スキル ${skills.length} 件）`);
}

// 2. カタログ（marketplace.json）とフォルダの一致
for (const f of ['.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json']) {
  const j = readJson(f);
  if (!j) continue;
  const listed = (j.plugins ?? []).map((p) => p.name).sort();
  if (listed.join() === names.join()) ok(`${f}（${listed.length} 件）`);
  else ng(`${f}: 一覧 [${listed}] と plugins/ [${names}] が違います`);
  for (const p of j.plugins ?? []) {
    const path = typeof p.source === 'string' ? p.source : p.source?.path;
    if (path !== `./plugins/${p.name}`) ng(`${f}: ${p.name} の場所が ./plugins/${p.name} になっていません`);
  }
}

// 3. 中身を変えたら版も上げる（上げないと入れ直しても古いまま残ることがある）
if (git('rev-parse', '--verify', 'origin/main') === null) skip('版の比較（origin/main がまだありません）');
else {
  // 分岐した時点と比べる。main が先に進んでいても、自分が変えていない分では止めない。
  const base = (git('merge-base', 'HEAD', 'origin/main') ?? 'origin/main').trim();
  for (const name of names) {
    const changed = (git('diff', '--name-only', base, '--', `plugins/${name}`) ?? '')
      + (git('ls-files', '--others', '--exclude-standard', '--', `plugins/${name}`) ?? '');
    if (!changed.trim()) continue;
    const old = git('show', `origin/main:plugins/${name}/plugin.json`);
    if (old === null) { ok(`${name}: 新しいプラグイン`); continue; }
    const oldVersion = JSON.parse(old).version;
    const num = (v) => v.split('.').map(Number);
    const [a, b] = [num(versions[name] ?? '0.0.0'), num(oldVersion)];
    const diff = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
    if (diff > 0) ok(`${name}: ${oldVersion} → ${versions[name]}`);
    else ng(`${name}: 中身が変わっています。3つの plugin.json の version を ${oldVersion} より上げてください`);
  }
}

// 4. 秘密情報の混入（値は表示しない）
const files = (git('-c', 'core.quotepath=off', 'ls-files', '-co', '--exclude-standard') ?? '').split('\n').filter(Boolean);
const secret = /(sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
const leaked = files.filter((f) => {
  if (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example')) return true;
  return existsSync(join(root, f)) && secret.test(readFileSync(join(root, f), 'utf8'));
});
if (files.length === 0) ng('秘密情報の検査: 対象のファイルが 0 件です');
else if (leaked.length) ng(`秘密情報らしいものがあります: ${leaked.join(', ')}`);
else ok(`秘密情報の混入なし（${files.length} ファイル）`);

// 5. 各ツール自身の検査。入っていないツールは飛ばす
function tool(label, cmd, args, env = {}) {
  const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 120000, env: { ...process.env, ...env } });
  if (r.error?.code === 'ENOENT') { skip(`${label}（${cmd} が入っていません）`); return false; }
  if (r.status === 0) { ok(label); return true; }
  ng(`${label}\n${(r.stdout ?? '') + (r.stderr ?? '')}`.trimEnd());
  return false;
}
tool('Claude Code: カタログ', 'claude', ['plugin', 'validate', '.', '--strict']);
for (const name of names) {
  tool(`Claude Code: ${name}`, 'claude', ['plugin', 'validate', `plugins/${name}`, '--strict']);
  tool(`Antigravity: ${name}`, 'agy', ['plugin', 'validate', `plugins/${name}`, '--strict']);
}
// Codex には検査コマンドが無いので、空の設定フォルダへ実際に入れてみる（普段の設定は触らない）
const home = mkdtempSync(join(tmpdir(), 'buppan-codex-'));
try {
  const env = { CODEX_HOME: home };
  if (tool('Codex: カタログの登録', 'codex', ['plugin', 'marketplace', 'add', root], env)) {
    for (const name of names) tool(`Codex: ${name} の導入`, 'codex', ['plugin', 'add', `${name}@buppan`], env);
  }
} finally { rmSync(home, { recursive: true, force: true }); }

if (errors.length) { console.log(`\n検査 NG: ${errors.length} 件`); process.exit(1); }
console.log('\n検査 OK');
