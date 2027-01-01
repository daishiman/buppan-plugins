// ひな形から表を作る・足す。Google の代わりに、渡された xlsx を読み、足す命令をまねる代役の gwscli を使う
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { KIT, SCRIPT, start } from './daiyaku.mjs';

const { tableText } = await import(SCRIPT);
const hinagata = (f) => JSON.parse(readFileSync(join(KIT, 'assets/hinagata', `${f}.json`), 'utf8'));
// 代役の中の表: { 番号: { title, sheets: [{ sheetId, title, rows, columnCount }] } }
const FAKE = `
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
const f = process.env.FAKE_STATE, b = JSON.parse(readFileSync(f, 'utf8')), a = process.argv.slice(2);
const all = (k) => a.flatMap((v, i) => (a[i - 1] === '--' + k ? [v] : [])), opt = (k) => all(k)[0];
const save = () => writeFileSync(f, JSON.stringify(b)), say = (v) => console.log(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(v) }] }));
const fail = (text) => { save(); console.log(JSON.stringify({ content: [{ text, type: 'text' }], isError: true })); process.exit(1); };
if (a[0] === 'auth') { console.log(b.out ? 'No logged in user found.' : 'Logged in as someone@example.invalid'); process.exit(0); }
b.calls.push([a[1], opt('title') ?? '']); b.sent.push(a.join(' ').length);
if (b.off) fail('Google Drive MCP API has not been used in project 1 before or it is disabled. 403');
if (b.failOn === a[1] + '/' + (opt('title') ?? '')) fail('i/o timeout');
const num = (c) => [...c].reduce((n, x) => n * 26 + x.charCodeAt(0) - 64, 0);
const un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
function unzip(z) {
  const out = {};
  for (let p = 0; z.readUInt32LE(p) === 0x04034b50;) {
    const size = z.readUInt32LE(p + 18), n = z.readUInt16LE(p + 26), at = p + 30 + n;
    out[z.toString('utf8', p + 30, at)] = inflateRawSync(z.subarray(at, at + size)).toString(); p = at + size;
  }
  return out;
}
const set = (s, r, c, v) => { while (s.rows.length <= r) s.rows.push([]); while (s.rows[r].length <= c) s.rows[r].push(''); s.rows[r][c] = v; };
// 画面に出る値。本物と同じで、空の行の式は何も出さない
const seen = (v) => (String(v).startsWith('=') ? (String(v).startsWith('=IF(') ? '' : '0') : String(v));
const put = (v) => ({ userEnteredValue: typeof v === 'number' ? { numberValue: v } : String(v).startsWith('=') ? { formulaValue: v } : { stringValue: v } });
const val = (c) => { const v = c.userEnteredValue; return v ? v.numberValue ?? v.formulaValue ?? v.stringValue : ''; };
if (a[1] === 'create_file') {
  const id = (opt('contentMimeType').endsWith('folder') ? 'F' : 'T').repeat(40) + b.next++;
  const t = { title: opt('title'), parent: opt('parentId') ?? null, sheets: [] };
  if (opt('filePath')) {
    const z = unzip(readFileSync(opt('filePath')));
    [...z['xl/workbook.xml'].matchAll(/<sheet name="([^"]*)"/g)].forEach((m, i) => {
      const s = { sheetId: i, title: un(m[1]), rows: [], columnCount: 26 };
      for (const [, at, n, , inner] of z['xl/worksheets/sheet' + (i + 1) + '.xml'].matchAll(/<c r="([A-Z]+)(\\d+)"([^>]*?)(?:\\/>|>(.*?)<\\/c>)/gs)) {
        const text = inner?.match(/<t [^>]*>(.*?)<\\/t>/s), fx = inner?.match(/<f>(.*?)<\\/f>/s), v = inner?.match(/<v>(.*?)<\\/v>/);
        if (inner) set(s, n - 1, num(at) - 1, fx ? '=' + un(fx[1]) : text ? un(text[1]) : Number(v[1]));
      }
      t.sheets.push(s);
    });
  }
  b.files[id] = t; save();
  if (b.cutOn === opt('title')) fail('i/o timeout');
  say({ id, name: t.title }); process.exit(0);
}
const t = b.files[opt('spreadsheetId')]; if (!t) fail('404 not found');
if (a[1] === 'get_spreadsheet') say({ sheets: t.sheets.map((s, index) => ({ properties: { sheetId: s.sheetId, title: s.title, index, gridProperties: { rowCount: 1000, columnCount: s.columnCount } },
  ...(a.includes('--includeGridData') && !b.noGrid ? { data: [{ rowData: s.rows.map((r) => ({ values: r.map((v) => (v === '' ? {} : { formattedValue: seen(v), ...put(v) })) })) }] } : {}) })) });
if (a[1] === 'get_values') { const s = t.sheets.find((x) => x.title === opt('range')); if (!s) fail('Unable to parse range: ' + opt('range')); say({ range: opt('range'), values: s.rows.map((r) => r.map(seen)) }); }
if (a[1] === 'append_values') { const s = t.sheets.find((x) => x.title === opt('range').split('!')[0]); s.rows.push(...JSON.parse(opt('values'))); say({ content: { status: 'ok' } }); }
if (a[1] === 'update_spreadsheet') {
  const by = (id) => t.sheets.find((s) => s.sheetId === id) ?? fail('no sheet ' + id);
  for (const q of all('requests').map((x) => JSON.parse(x))) {
    const [k] = Object.keys(q), v = q[k]; b.did.push(k);
    if (k === 'addSheet') { if (t.sheets.some((s) => s.title === v.properties.title || s.sheetId === v.properties.sheetId)) fail('already exists'); t.sheets.splice(v.properties.index, 0, { sheetId: v.properties.sheetId, title: v.properties.title, rows: [], columnCount: v.properties.gridProperties.columnCount }); }
    else if (k === 'updateCells') v.rows.forEach((r, i) => r.values.forEach((c, j) => { const s = by(v.start.sheetId); if (v.start.columnIndex + j >= s.columnCount) fail('out of grid'); if (c.userEnteredValue) set(s, v.start.rowIndex + i, v.start.columnIndex + j, val(c)); }));
    else if (k === 'appendCells') by(v.sheetId).rows.push(...v.rows.map((r) => r.values.map(val)));
    else if (k === 'repeatCell' && v.fields.includes('userEnteredValue')) { const g = v.range, s = by(g.sheetId); if (g.endColumnIndex > s.columnCount) fail('out of grid'); for (let r = g.startRowIndex; r < g.endRowIndex; r += 1) set(s, r, g.startColumnIndex, val(v.cell)); }
    else if (k === 'appendDimension') by(v.sheetId).columnCount += v.length;
    else if (k === 'updateSheetProperties') by(v.properties.sheetId).title = v.properties.title;
    else if (!['updateDimensionProperties', 'repeatCell', 'mergeCells', 'setDataValidation', 'addConditionalFormatRule'].includes(k)) fail('知らない命令 ' + k);
  }
  say({ ok: true });
}
save();
`;
function setup(t, state = {}, os = '') {
  const dir = mkdtempSync(join(tmpdir(), 'buppan-tsukuru-')), home = join(dir, 'home'), cwd = join(dir, 'cwd'), keep = join(dir, 'buppan');
  for (const d of [home, cwd]) mkdirSync(d);
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const file = join(dir, 'state.json'), fake = join(dir, 'gwscli.mjs');
  const save = (b) => writeFileSync(file, JSON.stringify(b)), book = () => JSON.parse(readFileSync(file, 'utf8'));
  save({ files: {}, calls: [], did: [], sent: [], next: 1, ...state }); writeFileSync(fake, FAKE);
  const like = join(dir, 'os.mjs'); writeFileSync(like, `Object.defineProperty(process, 'platform', { value: '${os}' });`);
  const run = async (args, q) => {
    const env = { HOME: home, USERPROFILE: home, BUPPAN_HOME: keep, BUPPAN_GWSCLI: fake, FAKE_STATE: file, BUPPAN_NO_OPEN: '1', ...(os ? { TEMP: dir } : {}) };
    const r = await start(args, { input: q && JSON.stringify(q), cwd, env, node: os ? ['--import', pathToFileURL(like).href] : [] });
    return { code: r.status, out: r.text };
  };
  // 見せる → 返事をもらう → 行う
  const yes = async (args, q) => { const a = await run(args, q), code = wordIn(a.out); assert.ok(code, a.out); return run([...args, '--confirm', code], q); };
  const file2 = (name, v) => { const f = join(dir, name); writeFileSync(f, JSON.stringify(v)); return f; };
  const table = (title) => Object.entries(book().files).filter(([, x]) => x.title === title);
  const sheet = (title, name) => table(title)[0][1].sheets.find((s) => s.title === name);
  const change = (title, name, f) => { const b = book(), x = Object.values(b.files).find((v) => v.title === title); f(x.sheets.find((s) => s.title === name), x); save(b); };
  return { dir, keep, cwd, run, yes, book, save, table, sheet, change, file: file2, json: (n) => JSON.parse(readFileSync(join(keep, n), 'utf8')) };
}
const wordIn = (out) => out.match(/--confirm ([0-9a-f]{8})$/m)?.[1];
const SHOP = ['--shop', 'テスト店'], S = '設定の表（テスト店）', W = '作業の表（テスト店）';
const cell = (s, no, head) => s.rows.find((r) => r[0] === no)?.[s.rows[1].indexOf(head)];

describe('表を作る', { concurrency: 4 }, () => {
  test('ひな形は全部使える形で、見本の表と見出しがそろう', async (t) => {
    const s = setup(t), r = await s.run(['make', '--list']);
    assert.equal(r.code, 0, r.out);
    for (const n of ['設定の表', '作業の表', '不用品の表', '取引先の表', '店の一覧の表']) assert.ok(r.out.includes(n), n);
    const sheets = [...hinagata('settings').sheets, ...hinagata('work').sheets].filter((x) => x.columns);
    for (const f of readdirSync(join(KIT, 'assets/sample'))) {
      const name = f.normalize('NFC').replace('.tsv', ''), got = sheets.find((x) => x.name === name);
      assert.ok(got, name);
      const heads = tableText(readFileSync(join(KIT, 'assets/sample', f), 'utf8'))[1];
      assert.deepEqual(heads.filter((h) => !got.columns.some((c) => c.name === h)), [], name);
    }
  });
  test('見せてから作る。作った表は、そのまま読み書きに使える', async (t) => {
    const s = setup(t), a = await s.run(['make', ...SHOP]);
    assert.equal(a.code, 0, a.out); assert.match(a.out, /まだ何もしていません/); assert.match(a.out, /二重になるので作らない/);
    assert.deepEqual(s.book().files, {});
    assert.equal((await s.run(['make', ...SHOP, '--confirm', '00000000'])).code, 4);
    assert.deepEqual(s.book().files, {});
    const r = await s.run(['make', ...SHOP, '--confirm', wordIn(a.out)]);
    assert.equal(r.code, 0, r.out);
    const [[folder]] = s.table('物販（テスト店）'), [[settings, one]] = s.table(S), [[work, two]] = s.table(W);
    assert.deepEqual([one.parent, two.parent], [folder, folder]);
    assert.deepEqual(one.sheets.map((x) => x.title), hinagata('settings').sheets.map((x) => x.name));
    assert.deepEqual(two.sheets.map((x) => x.title), hinagata('work').sheets.map((x) => x.name));
    assert.deepEqual([s.json('sheets.json').settings, s.json('sheets.json').work], [settings, work]);
    assert.ok(r.out.includes(settings) && r.out.includes(work));
    const info = s.sheet(S, '店の情報');
    assert.deepEqual([cell(info, 'N01', '値'), cell(info, 'N02', '値'), cell(info, 'N05', '値')], ['SHOP-01', 'テスト店', `https://docs.google.com/spreadsheets/d/${work}/edit`]);
    const orders = s.sheet(W, '注文'), sums = ['実際に残った金額', '消費税の見込み'].map((h) => orders.rows[1].indexOf(h));
    assert.equal(orders.rows.length, 500);
    for (const r of orders.rows.slice(2)) assert.ok(r.every((v, i) => (sums.includes(i) ? String(v).startsWith('=IF(') : v === '')), '見本は、頼まれたときだけ。計算の式は、空の行にも');
    for (const f of ['AGENTS.md', 'CLAUDE.md']) assert.ok(a.out.includes(f) && existsSync(join(s.cwd, f)), f);
    assert.ok(!JSON.stringify(s.book().files).match(/\{(店の|作業の|版|今日|行|基準\.)/), '差し込みの残り');
    for (const name of ['基準', '店の情報', '注文', 'できごと']) { const x = await s.run(['read', name]); assert.equal(x.code, 0, `${name} ${x.out}`); }
    if (process.platform !== 'win32') assert.equal(statSync(join(s.keep, 'tables.json')).mode & 0o77, 0);
  });
  test('もう一度動かしても、二重に作らず、何も書かない', async (t) => {
    const s = setup(t); await s.yes(['make', ...SHOP]);
    const before = s.book(), r = await s.run(['make']);
    assert.equal(r.code, 0, r.out); assert.equal(wordIn(r.out), undefined); assert.match(r.out, /足す物は無い/);
    assert.deepEqual(s.book().files, before.files);
    assert.ok(s.book().calls.length - before.calls.length <= 3, 'Google への読み取りの回数');
    s.save({ ...before, noGrid: true }); // まとめて読めないときは、1枚ずつ読む
    assert.match((await s.run(['make'])).out, /足す物は無い/);
  });
  test('足りないシート・列・行だけを足し、人が書いた値は変えない', async (t) => {
    const s = setup(t); await s.yes(['make', ...SHOP, '--sample']);
    s.change(S, '基準', (x) => { x.rows.find((r) => r[0] === 'K02')[3] = 77777; x.rows = x.rows.filter((r) => r[0] !== 'K24'); });
    s.change(S, '試算', (x, all) => { all.sheets = all.sheets.filter((y) => y.title !== '試算'); });
    s.change(W, '注文', (x) => { x.rows.slice(1).forEach((r) => r.splice(20)); x.columnCount = 20; });
    s.change(W, '商品', (x) => { x.rows[2][1] = '人が直した名前'; x.rows[1].push('自分の列'); x.rows[2][x.rows[1].length - 1] = '自分のメモ'; });
    const before = s.book(), a = await s.run(['make']);
    for (const w of ['シート「試算」', '下に行: K24', '「注文」の右端に列: 仕入れ直前の値段']) assert.ok(a.out.includes(w), `${w}\n${a.out}`);
    const r = await s.run(['make', '--confirm', wordIn(a.out)]); assert.equal(r.code, 0, r.out);
    const base = s.sheet(S, '基準');
    assert.equal(cell(base, 'K02', '値'), 77777); assert.ok(cell(base, 'K24', '項目'));
    // 足した試算の式は、行が末尾に移った K24 を見に行く
    const row = base.rows.findIndex((x) => x[0] === 'K24') + 1, calc = JSON.stringify(s.sheet(S, '試算').rows);
    assert.ok(calc.includes(`基準!$D$${row}`), calc.slice(0, 400));
    assert.deepEqual(s.sheet(W, '注文').rows[1], hinagata('work').sheets.find((x) => x.name === '注文').columns.map((c) => c.name));
    assert.deepEqual(s.sheet(W, '商品'), Object.values(before.files).find((x) => x.title === W).sheets.find((x) => x.title === '商品'));
    assert.deepEqual(s.book().did.filter((k) => /delete|clear|cut|find/i.test(k)), []);
    assert.equal(wordIn((await s.run(['make'])).out), undefined);
  });
  test('見出しを変えてある・見出しの無い列に文字があるシートには触らない', async (t) => {
    const s = setup(t); await s.yes(['make', ...SHOP]);
    s.change(S, '基準', (x) => { x.rows[1][3] = '金額'; });
    s.change(W, '注文', (x) => { x.rows[1].splice(20); x.rows[2] = [...Array(21).fill(''), 'メモ書き']; });
    const before = s.book().files, r = await s.run(['make']);
    assert.match(r.out, /触らない: 「基準」は、2行目の見出しがひな形と違う（4列目「金額」/); assert.match(r.out, /見出しの無い列に文字がある/);
    assert.equal(wordIn(r.out), undefined); assert.deepEqual(s.book().files, before);
  });
  test('見せた後に表が変わっていたら、行わずに見せ直す', async (t) => {
    const s = setup(t); await s.yes(['make', ...SHOP]);
    s.change(S, '基準', (x) => { x.rows = x.rows.filter((r) => r[0] !== 'K24'); });
    const word = wordIn((await s.run(['make'])).out);
    s.change(S, '基準', (x) => { x.rows = x.rows.filter((r) => r[0] !== 'K23'); });
    const before = s.book().files;
    assert.equal((await s.run(['make', '--confirm', word])).code, 4); assert.deepEqual(s.book().files, before);
  });
  test('途中で失敗したら、作れた分は覚えていて、続きだけを作る', async (t) => {
    const s = setup(t, { failOn: `create_file/${S}` }), r = await s.yes(['make', ...SHOP]);
    assert.notEqual(r.code, 0); assert.match(r.out, /同じ名前が無いかを見る/);
    const b = s.book(); delete b.failOn; s.save(b);
    const again = await s.yes(['make', ...SHOP]); assert.equal(again.code, 0, again.out);
    for (const n of ['物販（テスト店）', S, W]) assert.equal(s.table(n).length, 1, n);
    assert.ok(existsSync(join(s.keep, 'sheets.json')));
  });
  test('始めの値は、範囲と選択肢を確かめてから入れる。もうある行は変えない', async (t) => {
    const s = setup(t), ok = s.file('v.json', { 基準: { K02: 30000, K03: { 値: 5000, 状態: '確認済み' } } });
    for (const [bad, why] of [[{ 基準: { K02: -1 } }, /外です/], [{ 基準: { K99: 1 } }, /K99 がありません/], [{ 基準: { K02: '三万円' } }, /数で渡す/], [{ ない: {} }, /「ない」/], [{ 店の情報: { N02: 'a@example.invalid' } }, /./]]) {
      const r = await s.run(['make', ...SHOP, '--values', s.file('bad.json', bad)]); assert.equal(r.code === 0, false, JSON.stringify(bad)); assert.match(r.out, why);
    }
    assert.equal((await s.yes(['make', ...SHOP, '--values', ok])).code, 0);
    const base = s.sheet(S, '基準');
    assert.deepEqual([cell(base, 'K02', '値'), cell(base, 'K03', '値'), cell(base, 'K03', '状態'), cell(base, 'K02', '状態')], [30000, 5000, '確認済み', '仮']);
    const r = await s.run(['make', '--values', s.file('v2.json', { 基準: { K02: 9000 } })]);
    assert.match(r.out, /もう表にある行は変えない: 基準 K02/); assert.equal(cell(s.sheet(S, '基準'), 'K02', '値'), 30000);
  });
  test('表が無いうちに話した事は、作ったその場で新しい表に入る', async (t) => {
    const s = setup(t), told = await s.run(['log', '--in', '-'], { きっかけ: '気づき', 言った人: '担当A', 場面: '検品', 内容: '納品書を抜く', 出どころ: '人が言った' });
    assert.match(told.out, /控えた/); const r = await s.yes(['make', ...SHOP]); assert.equal(r.code, 0, r.out);
    assert.match(s.sheet(W, '提案').rows.slice(2).map((x) => x.join('|')).join(), /^[^,]*納品書を抜く[^,]*$/); assert.doesNotMatch(r.out, /まだ表に無い/);
    assert.match((await s.run(['log', '--rest'])).out, /届いていない記録は無い/);
  });
  test('店が増えても混ざらず、店の一覧に並ぶ', async (t) => {
    const s = setup(t); await s.yes(['make', ...SHOP]);
    const first = s.json('sheets.json'), r = await s.yes(['make', '--shop', '2つ目の店']); assert.equal(r.code, 0, r.out);
    assert.match(r.out, /切り替えるときは: connect/); assert.deepEqual(s.json('sheets.json'), first);
    assert.equal(cell(s.sheet('設定の表（2つ目の店）', '店の情報'), 'N01', '値'), 'SHOP-02');
    assert.equal((await s.yes(['make', '店の一覧の表'])).code, 0);
    assert.deepEqual(s.sheet('店の一覧の表', '店').rows.slice(2).map((x) => x[1]), ['テスト店', '2つ目の店']);
    const u = setup(t); await u.yes(['make', ...SHOP]); rmSync(join(u.keep, 'tables.json')); // つないだだけで、このパソコンでは作っていない店も数える
    await u.yes(['make', '--shop', '2つ目の店']); assert.equal(cell(u.sheet('設定の表（2つ目の店）', '店の情報'), 'N01', '値'), 'SHOP-02');
    await s.yes(['make', '--shop', '3つ目']); assert.equal((await s.yes(['make', '店の一覧の表'])).code, 0);
    assert.equal(s.sheet('店の一覧の表', '店').rows.length, 5);
  });
  test('つながっていない、店の名前が無い、貼り付けの人には、次にすることを伝える', async (t) => {
    const s = setup(t, { out: true }), a = await s.run(['make', ...SHOP]);
    assert.equal(a.code, 3); assert.match(a.out, /--out/);
    const u = setup(t), b = await u.run(['make']); assert.equal(b.code, 4); assert.match(b.out, /店の名前/);
    mkdirSync(u.keep, { recursive: true }); writeFileSync(join(u.keep, 'sheets.json'), JSON.stringify({ settings: 'A'.repeat(44), work: 'B'.repeat(44), way: '貼り付け' }));
    assert.equal((await u.run(['make', ...SHOP])).code, 3); assert.deepEqual(u.book().calls, []);
  });
  test('つながらなくても、ファイルで作れる。上書きはしない', async (t) => {
    const s = setup(t, { out: true }), out = join(s.dir, 'hyo'), r = await s.run(['make', ...SHOP, '--out', out]);
    assert.equal(r.code, 0, r.out); assert.match(r.out, /店の番号は SHOP-01/); assert.deepEqual(readdirSync(out).map((f) => f.normalize('NFC')).sort(), [`${W}.xlsx`, `${S}.xlsx`].sort());
    assert.equal((await s.run(['make', ...SHOP, '--out', out])).code, 4); assert.deepEqual(s.book().files, {});
  });
});

describe('ほかの表', { concurrency: 4 }, () => {
  const MINE = { name: '相場の記録', sheets: [{ name: '相場', columns: [{ name: '番号', id: 'S' }, { name: '品名' }, { name: '値段', type: '数' }, { name: '税込', type: '数', formula: '={@値段}*1.1' }] }] };
  test('自分で決めた列から表を作り、名前で読み書きできる', async (t) => {
    const s = setup(t), r = await s.yes(['make', '--template', s.file('t.json', MINE)]); assert.equal(r.code, 0, r.out);
    assert.match((await s.run(['make', '--list'])).out, /相場の記録.*自分で作ったひな形/);
    const args = ['add', '相場', '--table', '相場の記録', '--in', '-'];
    for (const [bad, why] of [[{ 品名: 'A', 値段: '千円' }, /数で渡す/], [{ 番号: 'S1' }, /自動で入る/], [{ 色: '赤' }, /「色」はありません/], [{}, /形ではありません/]]) { const x = await s.run(args, bad); assert.equal(x.code, 2, x.out); assert.match(x.out, why); }
    const a = await s.run(args, [{ 品名: '棚', 値段: 1000 }, { 品名: '箱', 値段: 500 }]); assert.match(a.out, /まだ書いていません/); assert.equal(s.sheet('相場の記録', '相場').rows.length, 2);
    const w = await s.run([...args, '--confirm', wordIn(a.out)], [{ 品名: '棚', 値段: 1000 }, { 品名: '箱', 値段: 500 }]); assert.equal(w.code, 0, w.out);
    assert.deepEqual(s.sheet('相場の記録', '相場').rows.slice(2), [['S001', '棚', 1000, '=INDEX($C:$C,ROW())*1.1'], ['S002', '箱', 500, '=INDEX($C:$C,ROW())*1.1']]);
    assert.equal((await s.run([...args, '--confirm', wordIn(a.out)], [{ 品名: '棚', 値段: 1000 }, { 品名: '箱', 値段: 500 }])).code, 4); // 二度書かない
    assert.match((await s.run(['read', '相場', '--table', '相場の記録'])).out, /2件[\s\S]*品名: 棚/);
    // 列を増やしたひな形を渡すと、今ある表に列だけが増える
    const more = structuredClone(MINE); more.sheets[0].columns.push({ name: '店' });
    const m = await s.yes(['make', '--template', s.file('t2.json', more)]); assert.equal(m.code, 0, m.out);
    assert.equal(s.table('相場の記録').length, 1); assert.equal(s.sheet('相場の記録', '相場').rows[1].at(-1), '店'); assert.equal(s.sheet('相場の記録', '相場').rows[2][1], '棚');
  });
  test('手順書に載せた例は、そのまま動く', async (t) => {
    const [values, row, mine] = [...readFileSync(join(KIT, 'skills/run-buppan-sheet/references/hinagata.md'), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
    const s = setup(t);
    for (const args of [[...SHOP, '--values', s.file('v.json', values)], ['不用品の表'], ['--template', s.file('m.json', mine)]]) { const r = await s.yes(['make', ...args]); assert.equal(r.code, 0, r.out); }
    assert.equal(cell(s.sheet(S, '基準'), 'K03', '状態'), '確認済み');
    const a = await s.run(['add', '不用品', '--table', '不用品の表', '--in', '-'], row); assert.equal(a.code, 0, a.out); assert.match(a.out, /--confirm/);
  });
  test('使えないひな形は、直す所を言って止まる', async (t) => {
    const s = setup(t), sheet = (c, o = {}) => ({ name: 'x', sheets: [{ name: 'y', columns: c, ...o }] });
    for (const [bad, why] of [[{ name: 'x' }, /sheets/], [{ ...MINE, name: 'a/b' }, /name/], [sheet([]), /columns/], [sheet([{ name: 'a' }, { name: 'a' }]), /2つある/], [sheet([{ name: 'a', type: '日付' }]), /type/], [sheet([{ name: 'a', formula: '={@b}' }]), /「b」が無い/], [sheet([{ name: 'a', choices: [] }]), /choices/], [{ ...MINE, name: '設定の表' }, /初めからある/]]) {
      const r = await s.run(['make', '--template', s.file('b.json', bad)]); assert.equal(r.code, 2, r.out); assert.match(r.out, why);
    }
    assert.deepEqual(s.book().files, {});
  });
  test('ほかの人が作った表は、URLで覚えて同じ表に足す', async (t) => {
    const a = setup(t); await a.yes(['make', '不用品の表']);
    const [[id]] = a.table('不用品の表'), m = setup(t, { files: a.book().files }), url = `https://docs.google.com/spreadsheets/d/${id}/edit`;
    assert.equal((await m.run(['read', '不用品', '--table', '不用品の表'])).code, 4);
    assert.equal((await m.run(['make', '--have', `取引先の表=${url}`])).code, 4); // 形が違う
    assert.equal((await m.run(['make', '--have', `不用品の表=${url}`])).code, 0);
    const r = await m.yes(['add', '不用品', '--table', '不用品の表', '--in', '-'], { 品名: '卓上ライト', 送料と梱包: 750, 残したい額: 1000 }); assert.equal(r.code, 0, r.out);
    const s = m.sheet('不用品の表', '不用品'); assert.deepEqual([cell(s, 'F001', '品名'), cell(s, 'F001', '状態')], ['卓上ライト', '下書き']); assert.equal(m.table('不用品の表').length, 1);
  });
  test('人が足した行に計算の式が無ければ、見せてから式だけを入れる', async (t) => {
    const s = setup(t); await s.yes(['make', '不用品の表']); await s.yes(['make', ...SHOP]);
    const head = s.sheet('不用品の表', '不用品').rows[1], row = (o) => head.map((h) => o[h] ?? '');
    s.change('不用品の表', '不用品', (x) => { x.rows.push(row({ 番号: 'F001', 品名: '棚', 買った値段: 100, 送料と梱包: 750, 残したい額: 1000 }), row({ 番号: 'F002', 品名: '箱', 下限の売値: 5000 })); });
    assert.match((await s.run(['read', '不用品', '--table', '不用品の表'])).out, /3行目は、計算の式が抜けている/);
    const a = await s.run(['make', '不用品の表']); assert.match(a.out, /「不用品」の「下限の売値」に計算の式: 3行目/); assert.match(a.out, /「実際に残った額」に計算の式: 3〜4行目/);
    const r = await s.run(['make', '不用品の表', '--confirm', wordIn(a.out)]); assert.equal(r.code, 0, r.out);
    const now = s.sheet('不用品の表', '不用品'); assert.match(cell(now, 'F001', '下限の売値'), /^=IF/); assert.equal(cell(now, 'F002', '下限の売値'), 5000); assert.equal(cell(now, 'F001', '品名'), '棚');
    assert.match((await s.run(['make', '不用品の表'])).out, /足す物は無い/);
    // 手で書く「注文」は、空の行の式が消えていても戻す
    s.change(W, '注文', (x) => { x.rows.splice(2); });
    const b = await s.run(['make']); assert.match(b.out, /「実際に残った金額」に計算の式: 3〜500行目/);
    assert.equal((await s.run(['make', '--confirm', wordIn(b.out)])).code, 0); assert.match((await s.run(['make'])).out, /足す物は無い/);
  });
  test('ひな形に初めからある行と、後から増やした計算の列にも、式が入る', async (t) => {
    const s = setup(t), one = structuredClone(MINE); Object.assign(one.sheets[0], { fill: true, rows: [['S001', '棚', 1000], ['S002', '箱', 500]] });
    await s.yes(['make', '--template', s.file('t.json', one)]);
    assert.match(s.sheet('相場の記録', '相場').rows[3][3], /^=INDEX/);
    one.sheets[0].rows.push(['S003', '机', 9000]); one.sheets[0].columns.push({ name: '半額', type: '数', formula: '={@値段}/2' });
    const r = await s.yes(['make', '--template', s.file('t.json', one)]); assert.equal(r.code, 0, r.out);
    for (const x of s.sheet('相場の記録', '相場').rows.slice(2)) assert.deepEqual(x.slice(3), ['=INDEX($C:$C,ROW())*1.1', '=INDEX($C:$C,ROW())/2']);
  });
  test('見出しの名前を変えた表に、同じ列を二重に作らない', async (t) => {
    const s = setup(t); await s.yes(['make', '--template', s.file('t.json', MINE)]);
    s.change('相場の記録', '相場', (x) => { x.rows[1][1] = '商品の名前'; });
    const before = s.book().files, a = await s.run(['make', '相場の記録']);
    assert.match(a.out, /触らない: 「相場」は、見出し「品名」が無く、ひな形に無い「商品の名前」がある/); assert.equal(wordIn(a.out), undefined); assert.deepEqual(s.book().files, before);
    // 自分の列を足しただけなら、新しい版の列は足せる
    s.change('相場の記録', '相場', (x) => { x.rows[1][1] = '品名'; x.rows[1].push('自分の列'); });
    const more = structuredClone(MINE); more.sheets[0].columns.push({ name: '店' });
    const r = await s.yes(['make', '--template', s.file('t2.json', more)]); assert.equal(r.code, 0, r.out); assert.deepEqual(s.sheet('相場の記録', '相場').rows[1].slice(-2), ['自分の列', '店']);
  });
  test('ドライブ用のAPIが無効なら、有効にする場所を伝える', async (t) => {
    const s = setup(t, { off: true }), r = await s.yes(['make', ...SHOP]);
    assert.notEqual(r.code, 0); assert.match(r.out, /4つとも有効/); assert.doesNotMatch(r.out, /共有されているか/);
    assert.match(readFileSync(join(KIT, 'skills/run-buppan-sheet/references/setup.md'), 'utf8'), /sheets\.googleapis\.com,sheetsmcp\.googleapis\.com,drive\.googleapis\.com,drivemcp\.googleapis\.com/);
  });
  test('Windows でも、1回に渡す量が限りを超えない', async (t) => {
    const s = setup(t, {}, 'win32'), big = structuredClone(MINE); big.sheets[0].columns.push({ name: '店' }); await s.yes(['make', '--template', s.file('t.json', big)]);
    Object.assign(big.sheets[0], { fill: true, rows: Array.from({ length: 60 }, (_, i) => [`S${100 + i}`, `"長い"名前${'あ'.repeat(200)}`, i]) });
    const r = await s.yes(['make', '--template', s.file('t.json', big)]); assert.equal(r.code, 0, r.out);
    assert.equal(s.sheet('相場の記録', '相場').rows.length, 62); assert.ok(Math.max(...s.book().sent) < 30000, String(Math.max(...s.book().sent)));
    const add = await s.run(['add', '相場', '--table', '相場の記録', '--in', '-'], Array.from({ length: 50 }, () => ({ 品名: 'い'.repeat(190), 店: 'う'.repeat(190), 値段: 1 })));
    assert.equal(add.code, 2, add.out); assert.match(add.out, /半分ずつ/);
  });
  test('設定の表・作業の表には add を使わせない', async (t) => {
    const s = setup(t); await s.yes(['make', ...SHOP]);
    assert.equal((await s.run(['add', '基準', '--table', '設定の表', '--in', '-'], { 値: 1 })).code, 2);
  });
});
