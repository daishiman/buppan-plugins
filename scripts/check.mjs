// 検査。手元では送る前に、GitHub Actions ではプルリクエストのたびに、同じものを動かす。
// 使い方: npm run check                        … 全部。入っていないツールは SKIP
//         npm run check -- --only rules,codex  … 指定した分だけ。ツールが入っていなければ NG
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getHarness, root, sync } from './harness.mjs';

const PARTS = ['rules', 'harness', 'claude', 'codex', 'agy', 'grok'];
const at = process.argv.indexOf('--only');
const only = at === -1 ? null : (process.argv[at + 1] ?? '').split(',').filter(Boolean);
if (only && (only.length === 0 || only.some((p) => !PARTS.includes(p)))) {
  console.error(`--only に書けるもの: ${PARTS.join(', ')}（カンマ区切り）`);
  process.exit(2);
}
const wants = (part) => !only || only.includes(part);

const errors = [];
const ok = (m) => console.log(`OK    ${m}`);
const ng = (m) => { errors.push(m); console.log(`NG    ${m}`); };
const skipped = [];
const skip = (m) => { if (only) return ng(m); skipped.push(m); console.log(`SKIP  ${m}`); };

function readJson(rel) {
  try { return JSON.parse(readFileSync(join(root, rel), 'utf8')); }
  catch (e) { ng(`${rel}: 読めません (${e.message})`); return null; }
}
function git(...args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return r.status === 0 ? r.stdout : null;
}

const names = readdirSync(join(root, 'plugins'), { withFileTypes: true })
  .filter((d) => d.isDirectory()).map((d) => d.name).sort();
if (names.length === 0) ng('plugins/ にプラグインがありません');

function checkRules() {
  // 1. プラグインの定義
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
    if (vs.size > 1) ng(`${name}: 3つの plugin.json の version がそろっていません (${[...vs].join(' / ')})。npm run sync でそろいます`);
    versions[name] = found[0]?.[1].version;

    const skillsDir = join(root, 'plugins', name, 'skills');
    const skills = existsSync(skillsDir)
      ? readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];
    if (found.length && !found.some(([f, j]) => f.startsWith('.claude-plugin/') && j.author?.name)) ng(`${name}/.claude-plugin/plugin.json: author（作った人の名前）がありません`);
    if (skills.length === 0) ng(`${name}: skills/ にスキルがありません`);
    for (const s of skills) {
      const rel = `plugins/${name}/skills/${s}/SKILL.md`;
      if (!existsSync(join(root, rel))) { ng(`${rel} がありません`); continue; }
      const fm = readFileSync(join(root, rel), 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
      if (!fm) { ng(`${rel}: 先頭の --- で囲む欄がありません`); continue; }
      // harness-creator の生成器は値を "" で囲むので、囲みの有無はどちらも通す
      if (fm.match(/^name:\s*(["']?)(.+?)\1\s*$/m)?.[2] !== s) ng(`${rel}: name がフォルダ名と違います`);
      if (!fm.match(/^description:[ \t]*["']?[^\s"']/m)) ng(`${rel}: description がありません`);
    }
    if (errors.length === before) ok(`${name} ${versions[name]}（スキル ${skills.length} 件）`);
  }

  // 2. 一覧（marketplace.json）とフォルダの一致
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
  if (git('rev-parse', '--verify', 'origin/main') === null) skip('版の比較（origin/main がありません）');
  else {
    // 分岐した時点と比べる。main が先に進んでいても、自分が変えていない分では止めない。
    const base = (git('merge-base', 'HEAD', 'origin/main') ?? 'origin/main').trim();
    for (const name of names) {
      const changed = (git('diff', '--name-only', base, '--', `plugins/${name}`) ?? '')
        + (git('ls-files', '--others', '--exclude-standard', '--', `plugins/${name}`) ?? '');
      if (!changed.trim()) continue;
      const old = git('show', `origin/main:plugins/${name}/.claude-plugin/plugin.json`);
      if (old === null) { ok(`${name}: 新しいプラグイン`); continue; }
      const oldVersion = JSON.parse(old).version;
      const num = (v) => v.split('.').map(Number);
      const [a, b] = [num(versions[name] ?? '0.0.0'), num(oldVersion)];
      const diff = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
      if (diff > 0) ok(`${name}: ${oldVersion} → ${versions[name]}`);
      else ng(`${name}: 中身が変わっています。.claude-plugin/plugin.json の version を ${oldVersion} より上げて npm run sync を実行してください`);
    }
  }

  // 4. 公開してはいけないものの混入（値は表示しない）
  const files = (git('-c', 'core.quotepath=off', 'ls-files', '-co', '--exclude-standard') ?? '').split('\n').filter(Boolean);
  const text = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
  const secret = /(sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
  const personal = /(\/(Users|home)\/[A-Za-z0-9_.-]+\/|(?<![\w.+-])(?!git@|noreply@)[\w.+-]+@[\w-]+(\.[\w-]+)*\.(com|net|org|jp|io|dev)\b)/;
  const leaked = files.filter((f) => (/(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example')) || secret.test(text(f)));
  const named = files.filter((f) => personal.test(text(f)));
  if (files.length === 0) ng('公開前の検査: 対象のファイルが 0 件です');
  if (leaked.length) ng(`秘密情報らしいものがあります: ${leaked.join(', ')}`);
  if (named.length) ng(`メールアドレスか、パソコンの利用者名が入ったパスがあります: ${named.join(', ')}`);
  if (files.length && !leaked.length && !named.length) ok(`秘密情報・個人の情報の混入なし（${files.length} ファイル）`);
}

function checkHarness() {
  let version;
  try { version = getHarness(); } catch (e) { return ng(e.message); }
  const r = sync(true);
  if (r.ok) ok(`harness-creator ${version}: 各ツール用の定義がそろっている`);
  else ng(`harness-creator ${version}: 各ツール用の定義がずれています。npm run sync を実行してください\n${r.text}`);
}

// 5. 各ツール自身の検査。空の設定フォルダを使い、普段の設定は触らない
const exec = (cmd, args, env) => new Promise((done) => {
  const p = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  // spawn の timeout は、コマンドが無いときもタイマーが残って終わるのが遅れる。自分で止める
  const timer = setTimeout(() => p.kill(), 120000);
  const finish = (r) => { clearTimeout(timer); done(r); };
  let text = '';
  p.stdout.on('data', (d) => { text += d; });
  p.stderr.on('data', (d) => { text += d; });
  p.on('error', (e) => finish({ missing: e.code === 'ENOENT', status: 1, text: e.message }));
  p.on('close', (status) => finish({ status: status ?? 1, text }));
});
const plugin = (name) => join(root, 'plugins', name);
const skillNames = (name) => readdirSync(join(plugin(name), 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
const CLI = {
  claude: ['Claude Code', () => [
    ['一覧', 'claude', ['plugin', 'validate', '.', '--strict']],
    ...names.map((n) => [`${n} の検査`, 'claude', ['plugin', 'validate', plugin(n), '--strict']]),
  ]],
  codex: ['Codex', (home) => [
    ['一覧の登録', 'codex', ['plugin', 'marketplace', 'add', root], { CODEX_HOME: home }],
    ...names.map((n) => [`${n} の導入`, 'codex', ['plugin', 'add', `${n}@buppan`], { CODEX_HOME: home }]),
  ]],
  agy: ['Antigravity', () => names.map((n) => [`${n} の検査`, 'agy', ['plugin', 'validate', plugin(n), '--strict']])],
  grok: ['Grok', (home) => names.flatMap((n) => [
    [`${n} の検査`, 'grok', ['plugin', 'validate', plugin(n)], { GROK_HOME: home }],
    [`${n} の導入`, 'grok', ['plugin', 'install', plugin(n), '--trust'], { GROK_HOME: home }],
    // 導入できても、スキルが見えていないことがある。HOME も分け、普段入れているものを数えない
    [`${n} のスキルが見える`, 'grok', ['inspect'], { GROK_HOME: home, HOME: home }, (text) => skillNames(n)
      .filter((s) => !text.split('\n').some((l) => l.includes(` ${s} `) && l.includes(`plugin: ${n}`)))],
  ])],
};
async function checkTool(part) {
  const [label, steps] = CLI[part];
  const home = mkdtempSync(join(tmpdir(), `buppan-${part}-`));
  try {
    for (const [what, cmd, args, env, missing] of steps(home)) {
      const r = await exec(cmd, args, env);
      if (r.missing) return skip(`${label}（${cmd} が入っていません）`);
      if (r.status !== 0) return ng(`${label}: ${what}\n${r.text.trimEnd()}`);
      const lost = missing?.(r.text) ?? [];
      if (lost.length) return ng(`${label}: ${what} — 見えていないスキル: ${lost.join(', ')}`);
      ok(`${label}: ${what}`);
    }
  } finally { rmSync(home, { recursive: true, force: true }); }
}

if (wants('rules')) checkRules();
if (wants('harness')) checkHarness();
await Promise.all(Object.keys(CLI).filter(wants).map(checkTool));

if (errors.length) { console.log(`\n検査 NG: ${errors.length} 件`); process.exit(1); }
console.log(skipped.length ? `\n検査 OK（省いた検査 ${skipped.length} 件: ${skipped.join('、')}）` : '\n検査 OK');
