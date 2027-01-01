// 表の道具の試験で共通に使う物。Googleの代わりをする代役、見本から作る表、道具の動かし方
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { root } from '../scripts/harness.mjs';

export const KIT = join(root, 'plugins/buppan-kit'), SCRIPTS = join(KIT, 'skills/run-buppan-sheet/scripts'), SCRIPT = join(SCRIPTS, 'sheet.mjs');
const { tableText } = await import(SCRIPT);
export const { HEADS } = await import(join(SCRIPTS, 'tameru.mjs'));

// 読むことと足すことだけをする gwscli の代役。表は FAKE_BOOK のファイルに { 表の番号: { シート: 行 } } で置く
// 困った場面は、同じファイルに印を書いて作る:
//   login: false ログイン前 / dark 何も通じない / lost 表が見えない / broken そのシートだけ読めない
//   offline 足すときだけ通じない / cut 足した後に返事が切れる / race 同時に別の人も足す / shift 列がずれて入る
export const FAKE = `
import { readFileSync, writeFileSync } from 'node:fs';
const f = process.env.FAKE_BOOK, b = JSON.parse(readFileSync(f, 'utf8')), a = process.argv.slice(2);
const opt = (k) => a[a.indexOf('--' + k) + 1], say = (v) => console.log(JSON.stringify(v)), save = () => writeFileSync(f, JSON.stringify(b));
const fail = (text) => { say({ content: [{ text, type: 'text' }], isError: true }); process.exit(1); };
const out = b.login === false;
if (a[0] === 'auth') { console.log(out ? 'No logged in user found.' : 'Logged in as someone@example.invalid'); process.exit(0); }
if (out) { console.error('Error: failed to obtain token source: no valid cached token found.'); process.exit(1); }
if (b.dark) fail('Post "https://oauth2.googleapis.com/token": dial tcp: lookup oauth2.googleapis.com: no such host');
const id = opt('spreadsheetId'), sheet = opt('range').split('!')[0], rows = b[id]?.[sheet];
if (!rows) fail(b.lost ? 'Requested entity was not found. someone@example.invalid' : 'Unable to parse range: ' + sheet);
if (b.broken === sheet) fail('i/o timeout');
if (a[1] === 'get_values') say({ range: sheet, values: rows });
if (a[1] === 'append_values') {
  b.calls = [...(b.calls ?? []), id + '/' + sheet];
  if (b.offline) { save(); fail('dial tcp: no such host'); }
  const add = JSON.parse(opt('values'));
  if (b.race) rows.push([...add[0]]);
  if (b.shift) add[0].unshift('');
  rows.push(...add); b.writes = (b.writes ?? 0) + 1; save();
  if (b.cut) fail('i/o timeout');
  say({ content: { status: 'ok' } });
}
`;

// 見本の表から、本物の店の表に見える物を作る。A=設定の表、B=作業の表。記録と注文は空から始める
const SETTINGS = ['店の情報', '基準', '出品先', '見るサイト', '組み合わせ', '承認', '文章の型', '認めた気づき', '必要な版'];
export function sampleBook({ sample = false } = {}) {
  const b = { A: {}, B: {} }, dir = join(KIT, 'assets/sample');
  for (const f of readdirSync(dir)) {
    const name = f.normalize('NFC').replace('.tsv', ''), text = readFileSync(join(dir, f), 'utf8');
    b[SETTINGS.includes(name) ? 'A' : 'B'][name] = tableText(sample ? text : text.replace(/作り物の見本/g, '説明').replace(/SHOP-99/g, 'SHOP-01'));
  }
  for (const [name, head] of Object.entries(HEADS)) b.B[name] = [['説明'], [...head]];
  b.B.注文 = b.B.注文.slice(0, 2);
  return b;
}

// 道具を1回動かす。返すのは、終了番号と、画面に出た文の全部
export const start = (args, { input = '', cwd, env = {}, node = [] } = {}) => new Promise((done) => {
  const p = spawn(process.execPath, [...node, SCRIPT, ...args], { cwd, env: { ...process.env, ...env } });
  let text = '';
  for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (d) => { text += d; });
  p.stdin.end(input);
  p.on('close', (status) => done({ status, text }));
});
