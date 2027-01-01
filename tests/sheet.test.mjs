// 表の読み書き。Google の代わりに、ファイルを表に見立てた代役の gwscli を使う
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { HEADS } from '../plugins/buppan-kit/skills/run-buppan-sheet/scripts/tameru.mjs';
import { root } from '../scripts/harness.mjs';

const SCRIPT = join(root, 'plugins/buppan-kit/skills/run-buppan-sheet/scripts/sheet.mjs');
const A = 'A'.repeat(44), B = 'B'.repeat(44);
const url = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`;
const K = ['番号', '項目', '対象', '値', '単位', '何に使うか', '状態', '聞く場所', '使い始める日', '決めた人', '最小', '最大'];
const J = ['番号', '頼んだ日時', '店の番号', '商品の番号', 'すること', '新しい値', '理由', '頼んだ人', '承認が要るか', '状態', '実行した日時', '結果'];
const TRIAL = ['仕入れ値（税抜）', '仕入れ値（税込）', '単価の範囲内か', 'BASEで必要な売値', 'BASEで残る金額'];

const goodsHeader = ['番号', '商品名', 'ジャンル', '仕入れ先', '仕入れ先のURL', '出品先', '仕入れ値（税抜）', '売れた値段（真ん中の値）', '売れた記録の件数', '相場の出どころ', '売値の案（税込）', '送料と梱包', '広告費などの見込み', '手数料の率', '手数料の定額', '残る金額', '使った基準', '残す金額の基準', '結果', '画像を使ってよいか', '在庫', '最低注文額', '状態', '担当者', '承認した人', '調べた日時', '店の番号', '消費税の納め方', '割合（%）', '消費税の見込み', '差額（税込同士）', '残す金額の数え方', '必要な件数', '今の最安値（税込）', '説明文', '画像の置き場', '承認した日時', '承認した売値', '店の商品番号', '店で確かめた日時', 'メモ'];
const storeHeader = ['番号', '出品先', '店のURL', '使うか', 'つなぎ方', 'つなげないとき', '画面操作（AIがブラウザを動かす）', '登録したときの状態', '公開を押す人', '手数料の率', '手数料の定額（円）', '状態', '鍵を入れたか', '鍵の期限', '注意', '根拠のURL', '確認日', 'あと何が要るか'];
const time = (min = 0) => {
  const d = new Date(Date.now() + min * 60000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ');
};
const rules = [
  ['K01', 10000], ['K02', 30000], ['K03', 5000], ['K04', 0, '%'], ['K05', 1800], ['K06', 0],
  ['K07', 'はい', 'はい/いいえ'], ['K12', 3, '件'], ['K14', 60, '分'], ['K15', 30, '%'],
  ['K22', '実額', '実額/割合'], ['K24', '残る金額', '残る金額/差額'],
].map(([id, v, unit = '円']) => [id, '項目', '全体', v, unit, '', '確認済み']);
const example = () => ['I001', '机', '雑貨', '仕入A', 'https://example.com/a', '出品A', 10000, 40000, 4, '記録', 20500,
  1800, 0, '9.5%', 40, 5193, 'K03・K05', 5000, '基準を満たす', '使ってよい', 4, 0, '承認済み', '',
  '見本', time(), 'SHOP-01', '実額', '', '', '', '残る金額', 3, '', '机の説明', '見本画像', time(), 20500];
function offline(s) {
  for (const group of [A, B]) {
    for (const [name, rows] of Object.entries(s.book()[group])) {
      writeFileSync(join(s.dir, name + '.tsv'), rows.map((r) => r.join('\t')).join('\n'));
    }
  }
  return ['--from', s.dir];
}
const orderHead = [
  '注文番号', '商品の番号', '売れた日時', '店の番号', '状態', '仕入れた日', '実際の仕入れ値（税抜）', '入金した日',
  '仕入れ直前の値段（税抜）', '仕入れてよいと答えた人', '検品した日', '発送した日', '返金した金額',
];
const book = () => ({
  login: true,
  [A]: {
    店の情報: [['説明'], ['番号', '項目', '値', '状態', '説明'], ['N01', '店の番号', 'SHOP-01', '仮'], ['N09', '停止', 'いいえ', '確認済み']],
    必要な版: [['説明'], ['プラグインの名前', '版', '必ず更新するか', '配った日'], ['見本', '0.3.0']],
    認めた気づき: [['説明'], ['番号', '場面', '学び', '根拠', '見直す日', '認めた人'], ['G001', '検品', '色を確認']],
    見るサイト: [['説明'], ['番号', '名前', 'URL', '役割', '', '', '売れてから買えるか', '', '状態'], ['M01', '仕入A', '', '仕入れ', '', '', 'できる', '', '確認済み']],
    出品先: [['説明'], [...storeHeader], ['S01', '出品A', '', '使う', '', '', '', '', '', 0.095, 40, '確認済み', '', '', '', '', '', 'そろった']],
    組み合わせ: [['説明'], ['番号', '出品先', '仕入れ先', '判定'], ['P01', '出品A', '仕入A', '使える']],
    基準: [['説明'], [...K],
      ['K01', '仕入れ値の下限', '全体', '10,000', '円', '', '仮', '', '', '', '0', '1,000,000'],
      ['K03', '残す金額', '全体', 5000, '円', '', '確認済み', '', '', '', 0, 1000000],
      ['K05', '送料', '全体', '', '円', '', '確認済み', '', '', '', 0, 50000],
      ['K14', '間隔', '全体', 5, '分', '', '確認済み', '', '', '', 30, 1440],
      ['K07', '消費税', '全体', 'たぶん', 'はい/いいえ', '', '確認済み']],
    試算: [['説明'], [], ['1. 必要な売値'], TRIAL, [20000, 22000, '範囲内', 32420, 5000], [], ['計算に使った値'], ['基準はすべて確認済み。']],
  },
  [B]: {
    注文: [['説明'], [...orderHead]],
    できごと: [['説明'], [...HEADS.できごと]],
    商品: [['説明'], [...goodsHeader], example()],
    頼みごと: [['説明'], J, ['J001', '2026-12-31 10:10', 'SHOP-01', 'I001', '非公開で登録', '', '', '見本', '要らない', '待ち']],
  },
});
const FAKE = `
import { readFileSync, writeFileSync } from 'node:fs';
const f = process.env.FAKE_BOOK, b = JSON.parse(readFileSync(f, 'utf8')), a = process.argv.slice(2);
const opt = (k) => a[a.indexOf('--' + k) + 1];
const fail = (text) => { console.log(JSON.stringify({ content: [{ text, type: 'text' }], isError: true })); process.exit(1); };
if (a[0] === 'auth') { console.log(b.login ? 'Logged in as someone@example.invalid' : 'No logged in user found.'); process.exit(0); }
if (!b.login) { console.error('Error: failed to obtain token source: no valid cached token found.'); process.exit(1); }
const sheet = opt('range').split('!')[0], rows = b[opt('spreadsheetId')]?.[sheet];
if (b.offline) fail('Post "https://oauth2.googleapis.com/token": dial tcp: lookup oauth2.googleapis.com: no such host');
if (!rows) fail(b.lost ? 'Requested entity was not found. someone@example.invalid' : 'Unable to parse range: ' + sheet);
if (a[1] === 'get_values') console.log(JSON.stringify({ range: sheet, values: rows }));
if (a[1] === 'append_values') {
  const add = JSON.parse(opt('values'));
  if (b.race) rows.push([...add[0]]);
  if (b.shift) add[0].unshift('');
  rows.push(...add); b.writes = (b.writes ?? 0) + 1;
  writeFileSync(f, JSON.stringify(b)); console.log(JSON.stringify({ content: { status: 'ok' } }));
}
`;
function setup(t, change = () => {}, connected = true) {
  const dir = mkdtempSync(join(tmpdir(), 'buppan-sheet-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'book.json'), b = book();
  b[A].基準.push(...rules.filter(([id]) => !b[A].基準.some(([key]) => key === id)));
  change(b);
  writeFileSync(file, JSON.stringify(b));
  writeFileSync(join(dir, 'gwscli.mjs'), FAKE);
  if (connected) writeFileSync(join(dir, 'sheets.json'), JSON.stringify({ settings: A, work: B }));
  const run = (args, input, cwd) => {
    const p = spawn(process.execPath, [SCRIPT, ...args], { cwd, env: { ...process.env, BUPPAN_HOME: dir, BUPPAN_GWSCLI: join(dir, 'gwscli.mjs'), FAKE_BOOK: file } });
    let text = '';
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { text += d; });
    p.stdin.end(input ?? '');
    return new Promise((done) => { p.on('close', (status) => done({ status, text })); });
  };
  return { dir, run, book: () => JSON.parse(readFileSync(file, 'utf8')), save: (x) => writeFileSync(file, JSON.stringify(x)) };
}
const PRICE = ['request', '--do', '値段を変える', '--item', 'I001', '--value', '31,900', '--by', '見本', '--reason', '仕入れ値が上がった'];
const code = (text) => text.match(/--confirm ([0-9a-f]{8})/)?.[1];

// 1件ごとに別の表を使うので、同時に動かしてよい
describe('表の読み書き', { concurrency: 4 }, () => {
test('ログイン前と、表を決める前は、次にすることを示して止まる', async (t) => {
  const a = (await setup(t, (b) => { b.login = false; }).run(['status']));
  assert.equal(a.status, 3); assert.match(a.text, /ログインしていません/);
  const c = (await setup(t, undefined, false).run(['read', '基準']));
  assert.equal(c.status, 3); assert.match(c.text, /使う表を決める/);
});

test('2つの表を覚える。取り違えたら覚えない', async (t) => {
  const s = setup(t, undefined, false);
  const wrong = await s.run(['connect', url(B), url(A)]);
  assert.equal(wrong.status, 3); assert.match(wrong.text, /URLが逆/);
  assert.equal(existsSync(join(s.dir, 'sheets.json')), false);
  assert.equal((await s.run(['connect', url(A), url(B)])).status, 0);
  const r = (await s.run(['status']));
  assert.equal(r.status, 0, r.text); assert.match(r.text, /つながっています/); assert.doesNotMatch(r.text, /@/);
});

test('基準は、仮・確認済み・空・範囲外を分ける', async (t) => {
  const { text, status } = (await setup(t).run(['read', '基準']));
  assert.equal(status, 0, text);
  assert.match(text, /K01\t.*10,000円\t試算だけ/);
  assert.match(text, /K03\t.*5000円\t判断に使える/);
  assert.match(text, /K05\t.*聞く（値が空）/);
  assert.match(text, /K14\t.*聞く（最小30〜最大1440の外）/);
  assert.match(text, /K07\t.*聞く/);
  assert.match(text, /読んだ日時: \d{4}-\d\d-\d\d \d\d:\d\d/);
});

test('貼り付けた文字でも、同じ判定になる', async (t) => {
  const s = setup(t);
  const tsv = s.book()[A].基準.map((r) => r.join('\t')).join('\n');
  const tail = (x) => x.text.split('\n').slice(1).join('\n');
  assert.equal(tail((await s.run(['read', '基準', '--stdin'], tsv))), tail((await s.run(['read', '基準']))));
});

test('列がずれた表、計算できていない表、読めない表では止まる', async (t) => {
  const moved = (await setup(t, (b) => { b[A].基準[1].splice(1, 0, 'メモ'); }).run(['read', '基準']));
  assert.equal(moved.status, 4); assert.match(moved.text, /見出しが違います/);
  const broken = (await setup(t, (b) => { b[A].試算[4][1] = '#REF!'; }).run(['read', '試算']));
  assert.equal(broken.status, 4); assert.match(broken.text, /計算できていない/);
  const gone = (await setup(t, (b) => { delete b[A].基準; b.lost = true; }).run(['read', '基準']));
  assert.equal(gone.status, 3); assert.doesNotMatch(gone.text, /@/); assert.match(gone.text, /共有されているか/);
});

const published = (b) => {
  fixed(b);
  b[B].商品[2][22] = '公開中';
};
test('下書きでは書かず、合い言葉が合ったときだけ1行書く', async (t) => {
  const s = setup(t, published);
  const draft = (await s.run(PRICE));
  assert.equal(draft.status, 0, draft.text);
  assert.match(draft.text, /J002/); assert.match(draft.text, /承認待ち/);
  assert.equal(s.book().writes, undefined);
  const other = (await s.run([...PRICE.map((x) => (x === '31,900' ? '3190' : x)), '--confirm', code(draft.text)]));
  assert.equal(other.status, 4); assert.equal(s.book().writes, undefined);
  const done = (await s.run([...PRICE, '--confirm', code(draft.text)]));
  assert.equal(done.status, 0, done.text);
  const row = s.book()[B].頼みごと.at(-1);
  assert.equal(row.length, J.length); assert.equal(row[5], 31900); assert.equal(row[8], '要る');
  // 同じ合い言葉をもう一度使っても、二重には書かない
  assert.equal((await s.run([...PRICE, '--confirm', code(draft.text)])).status, 4);
  assert.equal(s.book().writes, 1);
});

test('書いた後に列がずれていたら、書けたと言わない', async (t) => {
  const s = setup(t, (b) => { published(b); b.shift = true; });
  const r = (await s.run([...PRICE, '--confirm', code((await s.run(PRICE)).text)]));
  assert.equal(r.status, 4); assert.match(r.text, /もう一度書かない/); assert.doesNotMatch(r.text, /書きました/);
});

test('頼めないこと、足りない値、書いてはいけないものは、下書きにしない', async (t) => {
  const s = setup(t);
  const stops = async (args, re) => { const r = (await s.run(['request', ...args])); assert.notEqual(r.status, 0, r.text); assert.match(r.text, re); };
  await stops(['--do', '公開する', '--item', 'I001', '--by', '見本'], /頼めません/);
  await stops(['--do', '値段を変える', '--item', 'I001', '--by', '見本'], /新しい値がありません/);
  await stops(['--do', '値段を変える', '--item', 'I001', '--by', '見本', '--value', '-5'], /1以上の整数/);
  await stops(['--do', '在庫を0にする', '--item', 'I999', '--by', '見本'], /I999 がありません/);
  await stops(['--do', '在庫を0にする', '--item', 'I001', '--by', '見本', '--reason', '=1+1'], /先頭が記号/);
  await stops(['--do', '在庫を0にする', '--item', 'I001', '--by', '見本', '--reason', '電話 090-0000-0000'], /電話番号/);
});

test('表につながらなくても、貼り付ける1行を作れる', async (t) => {
  const s = setup(t, (b) => { published(b); b.login = false; }, false);
  const r = (await s.run([...PRICE, ...offline(s), '--paste', '--last-id', 'J007', '--shop', 'SHOP-01']));
  assert.equal(r.status, 0, r.text);
  const line = r.text.split('\n').find((l) => l.startsWith('J008\t'));
  assert.equal(line.split('\t').length, J.length);
  assert.match(r.text, /まだ確かめていないこと/); assert.match(r.text, /承認が要る/);
});

const fixed = (b) => {
  b[A].基準.splice(2, Infinity, ...structuredClone(rules));
};
test('計算済みの金額にも、判断に使えるかを付ける', async (t) => {
  const says = async (change, name, re) => { const r = await setup(t, change).run(['read', name]); assert.equal(r.status, 0, r.text); assert.match(r.text, re); };
  for (const name of ['試算', '商品']) {
    await says(fixed, name, /判定: 判断に使える/);
    await says((b) => { fixed(b); b[A].基準[4][6] = '仮'; }, name, /判定: 試算だけ（基準の K03: まだ仮の値）/);
    await says((b) => { fixed(b); b[A].基準[4][3] = ''; }, name, /判定: 聞く（基準の K03/);
  }
  await says((b) => { fixed(b); b[A].試算.at(-1)[0] = '仮か未定の値が残っている。'; }, '試算', /判定: 試算だけ/);
  await says((b) => { fixed(b); b[B].商品[2][16] = 'K03（仮）'; }, '商品', /判定: 試算だけ/);
  await says(undefined, '店の情報', /「仮」の行が1件/);
  const s = setup(t), moved = await s.run(['read', '試算', '--stdin'], '説明\n\n題\n仕入れ値（税抜）\tBASEで必要な売値\n20000\t1');
  assert.equal(moved.status, 4); assert.match(moved.text, /4行目の見出しが違います/);
  assert.equal((await s.run(['read', '試算', '--stdin'], '')).status, 4);
});

test('通信の失敗を、ログインの問題と取り違えない', async (t) => {
  const r = await setup(t, (b) => { b.offline = true; }).run(['read', '基準']);
  assert.equal(r.status, 3); assert.match(r.text, /通信を許可/); assert.doesNotMatch(r.text, /3\. ログイン/);
});

test('文の終わりの空白で、書けたことを失敗と取り違えない。仮の店の番号には注意を出す', async (t) => {
  const s = setup(t, published), args = [...PRICE.slice(0, -1), '値上げ '], draft = await s.run(args);
  assert.match(draft.text, /店の番号 SHOP-01 は、まだ「仮」/);
  const r = await s.run([...args, '--confirm', code(draft.text)]);
  assert.equal(r.status, 0, r.text);
});

test('フォルダを読めない設定のツールでも、落ちずに次にすることを示す', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, (t) => {
  const home = mkdtempSync(join(tmpdir(), 'buppan-home-')), npm = join(home, '.gwscli', 'npm');
  mkdirSync(npm, { recursive: true }); chmodSync(npm, 0o000);
  t.after(() => { chmodSync(npm, 0o700); rmSync(home, { recursive: true, force: true }); });
  const r = spawnSync(process.execPath, [SCRIPT, 'status'], { encoding: 'utf8', env: { HOME: home, PATH: '' } });
  assert.equal(r.status, 3, r.stdout + r.stderr); assert.match(r.stdout, /制限/); assert.match(r.stdout, /貼り付けで進める/);
});

const act = (name, value) => ['request', '--do', name, '--item', 'I001', '--by', '見本', ...(value ? ['--value', value] : [])];
const register = act('非公開で登録'), zero = act('在庫を0にする');
const candidate = (cost, price) => Object.fromEntries(goodsHeader.map((h, i) => [h, {
  ...example(), 0: '', 6: cost, 10: price, 22: '候補', 24: '', 36: '', 37: '',
}[i]]).filter(([, v]) => v !== undefined && v !== ''));
function local(t, change = () => {}) {
  const s = setup(t, (b) => { fixed(b); b.login = false; change(b); }, false);
  const from = offline(s);
  return (args, input) => s.run([...args, ...from], input);
}
test('金額を最後だけ丸める。2つの必要額、境目、式と貼る位置を確かめる', async (t) => {
  const run = local(t);
  const calc = (cost, price) => run(['calc', '--in', '-'], JSON.stringify(candidate(cost, price)));
  const r = await calc(10000);
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /必要な売値.*16000円.*20266円/);
  assert.match(r.text, /判定: 判断に使える/);
  const row = r.text.split('\n').find((line) => line.startsWith('I002\t')).split('\t');
  assert.equal(row.length, 41);
  assert.equal(row[10], '20266');
  assert.match(row[15], /^=IF\(OR\(COUNT\(G4,K4,L4,M4,N4,O4\)<6,AB4=\"\"\),\"\",INT\(ROUND\(K4.*\/11.*4\)\)\)$/);
  assert.doesNotMatch(row[15], /AD4/);
  assert.match(row[18], /^=IF\(A4/);
  assert.match(row[29], /ROUND/);
  assert.match(row[30], /K4-G4/);
  assert.match((await calc(10000, 20265)).text, /見送り.*残る金額/);
  assert.match((await calc(10000, 16000)).text, /差額 5000円、残る金額 1490円/);
  assert.match((await calc(20000)).text, /売値の案 32420円/);
  assert.match((await calc(20000, 32419)).text, /見送り/);
});

test('差額を使うときも、残る金額を出す。売値はファイルでも省略できる', async (t) => {
  const s = setup(t, (b) => {
    fixed(b);
    b[A].基準.at(-1)[3] = '差額';
    b[B].商品[2][0] = 'I010';
  });
  const input = join(s.dir, 'input.json');
  const data = candidate(10000);
  delete data[goodsHeader[31]];
  writeFileSync(input, JSON.stringify(data));
  const r = await s.run(['calc', '--in', input, ...offline(s)]);
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /売値の案 16000円.*残る金額 1490円/);
  assert.match(r.text, /I011\t/);
  assert.match(r.text, /判断に使える/);
  assert.equal(s.book().writes, undefined);
  const stale = await s.run(['calc', '--in', '-', ...offline(s)], JSON.stringify(candidate(10000, 16000)));
  assert.match(stale.text, /判定: 聞く.*数え方/);
});

test('もう表にある商品は、変わった値だけで計算し直し、直す欄を出す', async (t) => {
  const run = local(t);
  const again = (value) => run(['calc', '--in', '-'], JSON.stringify(value));
  const r = await again({ 番号: 'I001', '仕入れ値（税抜）': 13000, 在庫: 0 });
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /見送り（在庫なし/);
  assert.match(r.text, /G列 仕入れ値（税抜）: 10000 → 13000/);
  assert.match(r.text, /U列 在庫: \d+ → 0/);
  assert.doesNotMatch(r.text, /貼る1行|I002/);
  assert.match(r.text, /Y列 承認した人: .* → （空）/);
  assert.match((await again({ 番号: 'I001' })).text, /の行と同じ/);
  const none = await again({ 番号: 'I999' });
  assert.equal(none.status, 4); assert.match(none.text, /I999 の行がありません/);
});

test('条件つきの組み合わせは、承認するまで聞き、登録の前にも条件を見せる', async (t) => {
  const run = local(t, (b) => { Object.assign(b[A].組み合わせ[2], { 3: '条件つき', 5: '販売後注文可の商品だけ' }); });
  const draft = await run(register);
  assert.equal(draft.status, 0, draft.text); assert.match(draft.text, /条件: 販売後注文可の商品だけ/);
  const fresh = await run(['calc', '--in', '-'], JSON.stringify(candidate(10000)));
  assert.match(fresh.text, /判定: 聞く（組み合わせが条件つき（承認する人が確かめる: 販売後注文可/);
});

test('古い行でも今の基準で計算し、当たった理由を全部出す', async (t) => {
  const run = local(t, (b) => {
    const r = b[B].商品[2];
    r[10] = 17000;
    r[20] = 0;
    r[21] = 15000;
    r[25] = time(-100);
    r[33] = 15500;
    b[A].基準.find(([id]) => id === 'K05')[3] = 2000;
    b[A].組み合わせ[2][3] = '禁止';
  });
  const r = await run(['read', '商品']);
  assert.equal(r.status, 0, r.text);
  for (const reason of ['見送り', '古い', '送料', '在庫なし', '最低注文額', '最安値', '禁止', '足りない']) assert.ok(r.text.includes(reason), r.text);
});

test('数字や日時をつなぎ直さない。率の列だけ%を許す', async (t) => {
  const run = local(t);
  for (const value of ['3,19', '1件2', '31900%', '1円2', '1 2', '1.5', '1個']) {
    const r = await run(act('値段を変える', value));
    assert.notEqual(r.status, 0, value);
  }
  const dates = ['2025-02-31 10:00', '2025-02-28 24:00', '2026-01-01 10:60', time(5), ''];
  const list = local(t, (b) => {
    b[B].商品.splice(2, 1, ...dates.map((d, i) => {
      const r = example();
      r[0] = 'I00' + i;
      r[25] = d;
      return r;
    }));
  });
  const r = await list(['read', '商品']);
  assert.equal(r.text.match(/判定: 聞く/g)?.length, dates.length, r.text);
  assert.match(r.text, /未来/);
  const k = [['説明'], K, ...['2025-02-31', '2024-02-29'].map((d, i) => ['K0' + i, '値', '全体', '1,300円', '円', '', '確認済み', '', d])];
  const check = await run(['read', '基準', '--stdin'], k.map((r) => r.join('\t')).join('\n'));
  assert.match(check.text, /K00.*聞く/);
  assert.match(check.text, /K01.*判断に使える/);
});

test('停止中は在庫を0だけ通す。別の店と重複は停止でも通さない', async (t) => {
  const run = local(t, (b) => { b[A].店の情報[3][2] = 'はい'; b[B].商品[2][20] = 0; });
  const r = await run(zero);
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /止まっている.*店の画面/);
  for (const args of [PRICE, register, act('説明を直す', '新版'), act('在庫を増やす', '3')]) {
    const blocked = await run(args);
    assert.equal(blocked.status, 4, blocked.text);
    assert.match(blocked.text, /N09/);
  }
  for (const change of [(b) => { b[B].商品[2][26] = 'SHOP-02'; }, (b) => b[B].商品.push(example())]) {
    const stop = local(t, change);
    assert.equal((await stop(zero)).status, 4);
    assert.equal((await stop(PRICE)).status, 4);
  }
});

test('差額で数えても、赤字の商品は見送り、売値の案は赤字にならない額にする', async (t) => {
  const gap = (b) => { b[A].基準.at(-1)[3] = '差額'; };
  const run = local(t, gap);
  const data = { ...candidate(30000), [goodsHeader[7]]: 60000 };
  delete data[goodsHeader[31]];
  const ask = (value) => run(['calc', '--in', '-'], JSON.stringify(value));
  // 3万円だと、差額5,000円の38,000円では赤字になる
  assert.match((await ask({ ...data, '売値の案（税込）': 38000 })).text, /差額 5000円.*残る金額 -\d+円[\s\S]*見送り（残る金額が0円未満/);
  assert.match((await ask(data)).text, /売値の案 38498円.*残る金額 0円/);
  const share = local(t, (b) => { gap(b); b[A].基準.find((r) => r[0] === 'K04')[3] = 20; });
  const good = await share(['calc', '--in', '-'], JSON.stringify(data));
  assert.ok(Number(good.text.match(/残る金額 (-?\d+)円/)[1]) >= 6000, good.text);
  assert.doesNotMatch(good.text, /K04未満/);
});

test('同じ商品を二重に登録しない。店に無い商品と、多すぎる在庫は戻さない', async (t) => {
  const twice = await local(t, (b) => { b[B].商品[2][38] = 'X-1'; })(register);
  assert.equal(twice.status, 4); assert.match(twice.text, /二重に登録しない/);
  const add = (n, change) => local(t, (b) => change(b[B].商品[2]))(act('在庫を増やす', n));
  const [notYet, all, over, early, later] = await Promise.all([
    add('1', () => {}), add('4', (p) => { p[22] = '公開中'; }), add('5', (p) => { p[22] = '公開中'; }),
    add('1', (p) => { p[22] = '停止'; p[39] = ''; }), add('1', (p) => { p[22] = '停止'; p[36] = time(-1); p[39] = time(-9); }),
  ]);
  assert.match(notYet.text, /店に登録した商品ではない/);
  assert.equal(all.status, 0, all.text);
  assert.match(over.text, /仕入れ先の在庫 4 より多い/);
  assert.match(early.text, /止めた後の承認が無い/);
  assert.equal(later.status, 0, later.text);
});

test('仕入れ値がK15ちょうどなら通し、超えたら聞く。日時だけの更新は受けない', async (t) => {
  const run = local(t), again = async (v) => run(['calc', '--in', '-'], JSON.stringify({ 番号: 'I001', ...v }));
  const [same, up, down, blind] = await Promise.all([
    again({ '仕入れ値（税抜）': 13000, 在庫: 4 }), again({ '仕入れ値（税抜）': 13001, 在庫: 4 }), again({ '仕入れ値（税抜）': 6999, 在庫: 4 }),
    again({ '仕入れ値（税抜）': 10000, 在庫: null, 調べた日時: time() }),
  ]);
  assert.doesNotMatch(same.text, /K15/);
  for (const r of [up, down]) assert.match(r.text, /K15（30%）を超えて動いた/);
  assert.match(blind.text, /判定: 聞く.*在庫が不明/);
  for (const r of await Promise.all([{}, { 在庫: 4 }, { '仕入れ値（税抜）': 10000 }].map((v) => again({ ...v, 調べた日時: time() })))) {
    assert.equal(r.status, 2, r.text); assert.match(r.text, /今見た/);
  }
});

test('注文の合計を上限と比べ、二重の注文番号と、空の仕入れ値を知らせる', async (t) => {
  const head = ['注文番号', '商品の番号', '売れた日時', '仕入れた日', '実際の仕入れ値（税抜）', '状態', '店の番号', '入金した日', '仕入れ直前の値段（税抜）', '仕入れてよいと答えた人', '検品した日', '発送した日', '返金した金額'];
  const orders = (rows) => local(t, (b) => {
    b[A].基準.push(...[['K08', 30000], ['K09', 15000], ['K10', 2, '件']].map(([id, v, unit = '円']) => [id, '項目', '全体', v, unit, '', '確認済み']));
    b[B].注文 = [['説明'], head, ...rows];
  })(['read', '注文', '--last', '1']);
  const today = time().slice(0, 10);
  const row = (id, day, cost, state = '仕入れた', paid = '') => [id, 'I001', '2026-01-01 10:00', day, cost, state, 'SHOP-01', paid, cost];
  const r = await orders([row('S1', '2026-01-02', 12000), row('S2', today, 16000), row('S3', '2026-01-02', 9000, '完了', '2026-01-09')]);
  assert.match(r.text, /2件）: 28000円（税込なら約 30800円）.*あと 2000円/);
  assert.match(r.text, /今日の仕入れ（税抜）: 16000円.*もう超えている/);
  assert.match(r.text, /件数: 1件.*あと 1件/);
  const odd = await orders([row('S1', today, ''), row('S1', '', 5000)]);
  for (const say of [/二重に仕入れない/, /分からない/, /仕入れた日が空/]) assert.match(odd.text, say);
});

test('貼り付けた表の、改行の入ったセルとURLの中の数字を取り違えない', async (t) => {
  const s = setup(t);
  const text = ['説明', '番号\t場面\t学び\t根拠\t見直す日\t認めた人', 'G1\t検品\t"1行目\n2行目の""色"""\t\t\t', 'G2\t発送\t箱\t\t\t'].join('\n');
  const r = await s.run(['read', '認めた気づき', '--stdin'], text);
  assert.equal(r.status, 0, r.text); assert.match(r.text, /1行目.*2行目の"色"/); assert.match(r.text, /番号: G2/);
  const run = local(t), v = { ...candidate(10000), '仕入れ先のURL': 'https://example.com/item/0312345678' };
  assert.equal((await run(['calc', '--in', '-'], JSON.stringify(v))).status, 0);
  assert.notEqual((await run(['calc', '--in', '-'], JSON.stringify({ ...v, 商品名: '机 03-1234-5678' }))).status, 0);
});

test('入っている版と必要な版を、数として比べる', async (t) => {
  const note = async (version, must = 'いいえ') => (await local(t, (b) => { b[A].必要な版[2] = ['buppan-kit', version, must]; })(['status'])).text;
  const [low, high, bad, none] = await Promise.all([note('0.0.9'), note('0.100.0', 'はい'), note('最新'), local(t)(['status'])]);
  assert.match(low, /0\.0\.9 を満たす/);
  assert.match(high, /0\.100\.0 より古い。先に更新する/);
  assert.match(bad, /比べられない/);
  assert.match(none.text, /必要な版の決まりは無い/);
});

test('非公開登録は承認・時刻・出品先・計算を全部確認する', async (t) => {
  const ok = await local(t)(register);
  assert.equal(ok.status, 0, ok.text);
  const run = local(t, (b) => {
    const p = b[B].商品[2];
    p[22] = '候補';
    p[24] = '';
    p[36] = '2025-02-31 10:30';
    p[37] = 999;
    p[25] = time(-200);
    p[13] = '1%';
    p[19] = '未確認';
    b[A].出品先[2][17] = '準備中';
    b[A].組み合わせ[2][3] = '返事待ち';
  });
  const bad = await run(register);
  assert.equal(bad.status, 4, bad.text);
  for (const msg of ['承認済み', '承認した人', '承認した日時', '承認した売値', '古い', '手数料', '画像', '準備中', '返事待ち']) assert.ok(bad.text.includes(msg), bad.text);
  assert.doesNotMatch(bad.text, /J002\t/);
});

test('値下げの赤字を止め、変動幅が境目なら超過にしない。在庫0の待ちを優先する', async (t) => {
  const run = local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].頼みごと.push(['J003', '', 'SHOP-01', 'I001', '在庫を0にする', 0, '', '', '', '待ち']);
  });
  const cheap = await run(act('値段を変える', '1'));
  assert.equal(cheap.status, 4, cheap.text);
  assert.match(cheap.text, /0円未満/);
  const big = await run(PRICE);
  assert.equal(big.status, 0, big.text);
  assert.match(big.text, /20500円.*31900円.*差額.*残る金額/);
  assert.match(big.text, /聞く.*K15/);
  assert.doesNotMatch((await run(act('値段を変える', '26650'))).text, /聞く.*K15/);
  assert.match((await run(act('値段を変える', '20265'))).text, /聞く.*K03/);
  assert.equal((await run(act('在庫を増やす', '1'))).status, 4);
});

test('下書きの後に商品か設定の表が変わったら作り直す', async (t) => {
  const s = setup(t), draft = await s.run(zero);
  const confirm = [...zero, '--confirm', code(draft.text)];
  const b = s.book(), p = b[B].商品[2];
  for (const [col, v] of [[1, '別の商品'], [10, 1], [22, '停止']]) {
    const original = p[col];
    p[col] = v;
    s.save(b);
    const r = await s.run(confirm);
    assert.equal(r.status, 4, r.text);
    p[col] = original;
  }
  const other = 'C'.repeat(44);
  b[other] = b[A];
  s.save(b);
  writeFileSync(join(s.dir, 'sheets.json'), JSON.stringify({ settings: other, work: B }));
  assert.equal((await s.run(confirm)).status, 4);
  assert.equal(s.book().writes, undefined);
});

test('同時に書かれた同じ番号の2行は残し、片方を直すよう伝える', async (t) => {
  const s = setup(t, (b) => { b.race = true; });
  const r = await s.run([...zero, '--confirm', code((await s.run(zero)).text)]);
  assert.equal(r.status, 4, r.text);
  assert.match(r.text, /どちらかの番号を直す/);
  assert.equal(s.book()[B].頼みごと.filter(([id]) => id === 'J002').length, 2);
});

test('接続すると作業フォルダに案内を置く。元の中身は残し、二度は足さない', async (t) => {
  const s = setup(t, undefined, false), work = join(s.dir, '仕事');
  mkdirSync(work);
  const at = (f) => readFileSync(join(work, f), 'utf8'), marks = (f) => at(f).split('<!-- 物販キット -->').length - 1;
  writeFileSync(join(work, 'CLAUDE.md'), '元の決まり');
  const r = await s.run(['connect', url(A), url(B)], '', work);
  assert.equal(r.status, 0, r.text); assert.match(r.text, /AGENTS\.md と CLAUDE\.md に案内を足した/);
  assert.match(at('CLAUDE.md'), /^元の決まり\n\n<!-- 物販キット -->/);
  assert.match(at('AGENTS.md'), /run-buppan-mujaiko/);
  assert.match((await s.run(['folder'], '', work)).text, /案内はもうある/);
  assert.deepEqual([marks('AGENTS.md'), marks('CLAUDE.md')], [1, 1]);
  assert.doesNotMatch((await s.run(['status'], '', work)).text, /folder を動かす/);
});

test('案内の無いフォルダでは status が知らせる。ホームには置かず、置けなくても接続は済む', { skip: process.platform === 'win32' || process.getuid?.() === 0 }, async (t) => {
  const s = setup(t, undefined, false), work = join(s.dir, '仕事');
  mkdirSync(work, { mode: 0o500 });
  const r = await s.run(['connect', url(A), url(B)], '', work);
  assert.equal(r.status, 0, r.text); assert.match(r.text, /案内を置けなかった/);
  assert.match((await s.run(['status'], '', work)).text, /次にすること: folder を動かす/);
  const home = spawnSync(process.execPath, [SCRIPT, 'folder'], { cwd: s.dir, encoding: 'utf8', env: { ...process.env, HOME: s.dir } });
  assert.match(home.stdout, /案内は置いていない/); assert.equal(existsSync(join(s.dir, 'AGENTS.md')), false);
});

test('CLAUDE.md が AGENTS.md への近道なら、案内は1つだけ足す', { skip: process.platform === 'win32' }, async (t) => {
  const s = setup(t), work = join(s.dir, '仕事');
  mkdirSync(work); writeFileSync(join(work, 'AGENTS.md'), '決まり\n'); symlinkSync('AGENTS.md', join(work, 'CLAUDE.md'));
  await s.run(['folder'], '', work);
  assert.equal(readFileSync(join(work, 'AGENTS.md'), 'utf8').split('<!-- 物販キット -->').length, 2);
});

test('接続前に版・学び・停止を読む。不足はコピー元を示し、ずれた列は使わない', async (t) => {
  const s = setup(t, (b) => { b.login = false; }, false);
  const missing = await s.run(['calc', '--in', '-', '--from', s.dir], '{}');
  assert.match(missing.text, /作業の表.*商品.*コピー.*商品\.tsv/);
  const args = offline(s);
  const r = await s.run(['status', ...args]);
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /N09.*いいえ/); assert.match(r.text, /0\.3\.0/); assert.match(r.text, /色を確認/);
  const b = s.book();
  b[B].商品[1][20] = '個数';
  s.save(b);
  assert.equal((await s.run([...zero, ...offline(s)])).status, 4);
  assert.equal((await s.run([...PRICE, ...args, '--confirm', '00000000'])).status, 2);
  assert.equal(s.book().writes, undefined);
});

test('同じ行でも基準の更新、期限、数の書き方、店の準備で結果が変わる', async (t) => {
  const run = local(t, (b) => {
    b[B].商品.splice(2, 1, ...[
      {}, { 11: 0, 13: '1%', 14: 0, 17: 1, 31: '差額', 32: 1 },
      { 21: '1件2', 20: '', 6: '1,00' }, { 10: 41000, 6: 45000 }, { 25: time(-65) },
    ].map((values, i) => Object.assign(example(), { 0: 'I01' + i }, values)));
  });
  const r = await run(['read', '商品']);
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /判定: 判断に使える/);
  assert.match(r.text, /判定: 聞く.*送料.*手数料.*基準.*数え方.*件数/);
  assert.match(r.text, /判定: 聞く.*仕入れ値.*最低注文額.*在庫/);
  assert.match(r.text, /判定: 見送り.*K01.*売値が相場/);
  assert.match(r.text, /判定: 調べ直す（調べた日時が古い/);
  const stale = local(t, (b) => { b[B].商品[2][25] = time(-90); });
  assert.equal((await stale(register)).status, 4);
});

test('割合・納めない・負の税、K04と使い始める日を確かめる', async (t) => {
  const run = local(t, (b) => {
    b[A].基準.find(([id]) => id === 'K22')[3] = '割合';
    b[A].基準.push(['K23', '割合', '全体', 20, '%', '', '確認済み']);
    b[A].基準.find(([id]) => id === 'K04')[3] = 60;
    b[A].基準[2][8] = '2025-02-31';
    const p = b[B].商品[2];
    p[27] = '割合'; p[28] = 20;
    b[B].商品.push(Object.assign(example(), { 0: 'I002', 10: 1 }), Object.assign(example(), { 0: 'I003', 27: '納めない' }));
  });
  const r = await run(['read', '商品']);
  assert.match(r.text, /K04.*K01.*日/);
  assert.match(r.text, /残る金額 5339円/);
  assert.match(r.text, /残る金額 -11672円/);
  assert.match(r.text, /残る金額 5712円/);
});

test('列の入れ替えと式の貼り付けを防ぎ、商品を増やしても表に書かない', async (t) => {
  const run = local(t);
  const bad = await run(['calc', '--in', '-'], JSON.stringify({ 商品名: '=1+1' }));
  assert.notEqual(bad.status, 0, bad.text);
  assert.equal((await run(['calc', '--in', '-'], '{')).status, 2);
  const moved = local(t, (b) => { b[A].出品先[1][9] = '違う列'; });
  assert.equal((await moved(register)).status, 4);
  const hold = local(t, (b) => { b[A].基準[4][6] = '未定'; });
  assert.match((await hold(['read', '商品'])).text, /試算だけ.*K03/);
  assert.equal((await hold(register)).status, 4);
});

test('店の準備と承認後の変更を別々に止める。N09が読めなくても在庫0は通す', async (t) => {
  for (const change of [
    (b) => { b[B].商品[2][37] = 20501; },
    (b) => { b[B].商品[2][24] = ''; },
    (b) => { b[B].商品[2][36] = time(10); },
    (b) => { b[A].出品先[2][17] = 'あと1つ'; },
    (b) => { b[A].基準[4][3] = 5500; },
    (b) => { b[A].基準[4][6] = '仮'; },
    (b) => { b[A].基準[4][8] = '2025-02-31'; },
  ]) {
    const r = await local(t, change)(register);
    assert.equal(r.status, 4, r.text);
    assert.doesNotMatch(r.text, /^J\d+\t/m);
  }
  const run = local(t, (b) => { b[A].店の情報[3][2] = ''; });
  assert.equal((await run(zero)).status, 0);
  assert.equal((await run(PRICE)).status, 4);
});

test('同じ下書きでも作業の表、店の設定、在庫が変われば再確認する', async (t) => {
  const s = setup(t, fixed);
  const before = await s.run(register);
  assert.equal(before.status, 0, before.text);
  const args = [...register, '--confirm', code(before.text)], b = s.book();
  const other = 'D'.repeat(44);
  b[other] = b[B];
  s.save(b);
  writeFileSync(join(s.dir, 'sheets.json'), JSON.stringify({ settings: A, work: other }));
  assert.equal((await s.run(args)).status, 4);
  writeFileSync(join(s.dir, 'sheets.json'), JSON.stringify({ settings: A, work: B }));
  b[A].店の情報[3][2] = 'はい';
  s.save(b);
  assert.equal((await s.run(args)).status, 4);
  b[A].店の情報[3][2] = 'いいえ';
  b[B].商品[2][20] = 0;
  s.save(b);
  assert.equal((await s.run(args)).status, 4);
  assert.equal(s.book().writes, undefined);
});

test('古い手数料でも新しい設定で赤字なら値下げを止める', async (t) => {
  const run = local(t, (b) => { b[B].商品[2][22] = '公開中'; b[A].出品先[2][10] = 9000; });
  const r = await run(act('値段を変える', '20266'));
  assert.equal(r.status, 4, r.text);
  assert.match(r.text, /残る金額 5000円/);
  assert.match(r.text, /今の設定.*残る金額 -/);
});

const sample = join(root, 'plugins/buppan-kit/assets/sample');
const calcOne = (run, values) => run(['calc', '--in', '-'], JSON.stringify(values));
const changeItem = (t, values) => local(t, (b) => Object.assign(b[B].商品[2], values));

const sampleRows = (name) => readFileSync(join(sample, name + '.tsv'), 'utf8').trimEnd().split('\n').map((line) => line.split('\t'));
test('A1 高い送料と広告費を残し、安いときは聞く', async (t) => {
  const sampleRun = local(t, (b) => {
    b[B].商品 = sampleRows('商品');
    b[B].商品[5][11] = '6000';
    for (const name of ['基準', '店の情報', '見るサイト', '出品先', '組み合わせ']) b[A][name] = sampleRows(name);
  });
  const bag = await calcOne(sampleRun, { 番号: 'I004', '仕入れ値（税抜）': 12000, 在庫: 8, 調べた日時: time() });
  assert.match(bag.text, /差額 7300円、残る金額 -728円.*見送り/s);
  assert.doesNotMatch(bag.text, /L列/);
  const run = changeItem(t, { 11: 6000, 12: 200 });
  const r = await calcOne(run, { 番号: 'I001', '仕入れ値（税抜）': 10000, 在庫: 4, 調べた日時: time() });
  assert.match(r.text, /残る金額 1193円.*\n判定: 見送り/s);
  assert.doesNotMatch(r.text, /[LM]列/);
  assert.equal((await changeItem(t, { 11: 1900, 12: 50 })(register)).status, 0);
  assert.match((await changeItem(t, { 11: 100 })(register)).text, /送料.*今の設定と違う/);
});

const pending = ['S001', 'I001', '', 'SHOP-01', '仕入れ前'];
test('A2 同じ店で同じ商品の仕入れ前の分を取り置く', async (t) => {
  const run = local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].商品.push(['I002', '別の商品', '', '', 'https://example.com/b']);
    b[B].注文.push(pending, ['S002', 'I001', '', 'SHOP-02', '仕入れ前'], ['S003', 'I002', '', 'SHOP-01', '仕入れ前']);
  });
  const add = (n) => run(act('在庫を増やす', n));
  const over = await add('4');
  assert.equal(over.status, 4, over.text);
  assert.match(over.text, /仕入れ前.*S001/);
  assert.equal((await add('3')).status, 0);
  assert.equal((await run(zero)).status, 0);
});

test('A3 返金と読めない入金日、買う返事をした分、別の店を確かめる', async (t) => {
  const today = time().slice(0, 10);
  const run = local(t, (b) => {
    b[A].基準.push(['K08', '合計', '全体', 20000, '円', '', '確認済み'],
      ['K09', '今日', '全体', 20000, '円', '', '確認済み'], ['K10', '件数', '全体', 4, '件', '', '確認済み']);
    b[B].注文.push(
      ['S002', 'I001', time(), 'SHOP-01', '返金した', today, 10000, '', 10000],
      ['S003', 'I001', time(), 'SHOP-01', '発送した', today, 2000, '未入金', 2000],
      ['S004', 'I001', time(), 'SHOP-01', '返金した', today, 3000, today, 3000],
      [...pending, '', '', '', 4000, '決める人'], ['S005', 'I001', time(), 'SHOP-02', '仕入れ前']);
  });
  const r = await run(['read', '注文']);
  assert.match(r.text, /3件）: 16000円.*K08.*あと 4000円/);
  assert.match(r.text, /今日の仕入れ（税抜）: 19000円.*K09.*あと 1000円/);
  assert.match(r.text, /件数: 4件.*K10.*あと 0件/);
  assert.match(r.text, /仕入れ前.*1件/);
  assert.match(r.text, /N01.*S005/);
});

test('A4 仕入れの行を名前で1つに決め、仮のときは試算だけにする', async (t) => {
  for (const [role, state, use] of [
    ['仕入れ', '仮', '試算だけ'], ['仕入れ', '未定', '試算だけ'],
    ['相場', '確認済み', '聞く'], ['仕入れ', '使わない', '聞く'],
  ]) {
    const run = local(t, (b) => Object.assign(b[A].見るサイト[2], { 3: role, 8: state }));
    assert.match((await calcOne(run, { 番号: 'I001' })).text, new RegExp('判定: ' + use));
    assert.equal((await run(register)).status, 4);
  }
  const twice = local(t, (b) => b[A].見るサイト.push([...b[A].見るサイト[2]]));
  assert.match((await calcOne(twice, { 番号: 'I001' })).text, /聞く.*仕入れ先.*重複/);
});

test('A5 公開中に在庫が無い、読めない、禁止のときは先に止める', async (t) => {
  for (const n of [0, '', 4]) {
    const run = local(t, (b) => {
      Object.assign(b[B].商品[2], { 20: n, 22: '公開中' });
      if (n === 4) b[A].組み合わせ[2][3] = '禁止';
    });
    const r = await run(PRICE);
    assert.equal(r.status, 4, r.text);
    assert.match(r.text, /先に.*在庫を0/);
  }
  assert.equal((await changeItem(t, { 20: 0, 22: '停止' })(PRICE)).status, 0);
});

test('A6 差額の売値が赤字のときだけ、赤字にならない境目も出す', async (t) => {
  const run = local(t, (b) => { b[A].基準.at(-1)[3] = '差額'; });
  const r = await calcOne(run, { ...candidate(30000), 送料と梱包: 6000 });
  assert.match(r.text, /差額なら 38000円.*赤字にならない.*43139円/s);
  assert.doesNotMatch((await calcOne(run, candidate(10000))).text, /赤字にならない/);
});

test('A7 説明文と画像の置き場がそれぞれ要る', async (t) => {
  for (const i of [34, 35]) {
    const r = await changeItem(t, { [i]: '' })(register);
    assert.equal(r.status, 4, r.text);
    assert.ok(r.text.includes(goodsHeader[i]));
  }
});

test('A8 同じURLと出品先を知らせ、見送りは除く', async (t) => {
  const run = local(t, (b) => {
    b[B].商品.push(Object.assign(example(), { 0: 'I002' }), Object.assign(example(), { 0: 'I003', 22: '見送り' }));
  });
  for (const r of [await calcOne(run, candidate(10000)), await run(register)]) {
    assert.equal(r.status, 0);
    assert.match(r.text, /注意: .*I002/);
    assert.doesNotMatch(r.text, /注意: .*I003/);
  }
});

test('A9 版が空なら決まりなし。更新が必須なら在庫0だけ通す', async (t) => {
  const version = (v) => local(t, (b) => { b[A].必要な版[2] = ['buppan-kit', v, 'はい']; });
  assert.match((await version('')(['status'])).text, /必要な版の決まりは無い/);
  const run = version('999.0.0');
  for (const action of [register, PRICE, act('在庫を増やす', '1'), act('説明を直す', '修正')]) {
    const r = await run(action);
    assert.equal(r.status, 4, r.text);
    assert.match(r.text, /先に更新/);
  }
  assert.equal((await run(zero)).status, 0);
});

test('A10 初めての人に順番と見本を案内する', async (t) => {
  const s = setup(t, (b) => { b.login = false; });
  const missing = spawnSync(process.execPath, [SCRIPT, 'status'], { encoding: 'utf8', env: { PATH: '', HOME: s.dir } });
  assert.match(missing.stdout, /次にすること: 招待の合い言葉.*join.*つなぎ方を選ぶ.*見本/);
  // もう表を覚えている人には、招待を聞き直さず、次の一手だけを出す
  const known = (await s.run(['status'])).text;
  assert.match(known, /次にすること: 接続ファイルをまだ登録していなければ.*client.*login/);
  assert.doesNotMatch(known, /招待の合い言葉/);
});

test('A11 承認済みで仕入れ先・URL・仕入れ値・売値が変わると承認を空にする', async (t) => {
  const run = local(t);
  for (const values of [{ 仕入れ先: '別' }, { 仕入れ先のURL: '別' }, { '仕入れ値（税抜）': 10001 }, { '売値の案（税込）': 21000 }]) {
    const r = await calcOne(run, { 番号: 'I001', ...values });
    for (const col of ['Y', 'AK', 'AL']) assert.match(r.text, new RegExp(col + '列 .* → （空）'));
  }
  for (const check of [run, changeItem(t, { 22: '公開中' })]) {
    const r = await calcOne(check, { 番号: 'I001', 在庫: 3, '仕入れ値（税抜）': check === run ? '10,000' : 11000 });
    assert.doesNotMatch(r.text, /承認した/);
  }
});

test('A12 見本の差額と残る金額、値上がりと在庫切れを計算する', async (t) => {
  const { run, dir } = setup(t);
  const calc = (id, cost, stock) => run(['calc', '--in', '-', '--from', sample], JSON.stringify({
    番号: id, '仕入れ値（税抜）': cost, 在庫: stock, 調べた日時: time(),
  }));
  const [, head, first] = sampleRows('商品');
  const input = Object.fromEntries(head.slice(1, 34).map((h, i) => [h, first[i + 1]]));
  for (const i of [15, 18, 29, 30]) delete input[head[i]];
  input.仕入れ先のURL = input.仕入れ先のURL.replace('I001', 'I005');
  input.調べた日時 = time();
  const file = join(dir, 'I005.json');
  writeFileSync(file, JSON.stringify(input));
  const fresh = await run(['calc', '--in', file, '--from', sample]);
  assert.match(fresh.text, /判断に使える.*I005\t/s, fresh.text);
  const base = sampleRows('基準');
  assert.equal(base.find(([id]) => id === 'K03')[3], '5000');
  assert.equal(base.find(([id]) => id === 'K24')[3], '差額');
  for (const row of sampleRows('商品').slice(2)) {
    const r = await calc(row[0], row[6], row[20]);
    assert.deepEqual([row[17], row[31]], ['5000', '差額']);
    assert.ok(r.text.includes('差額 ' + row[30] + '円、残る金額 ' + row[15] + '円'), r.text);
    assert.ok(r.text.includes(row[18] === '基準を満たす' ? '判断に使える' : row[18]), r.text);
  }
  assert.match((await calc('I004', 14500, 8)).text, /差額 4550円、残る金額 863円.*見送り.*差額が足りない/s);
  assert.match((await calc('I004', 12000, 0)).text, /在庫なし/);
});

test('A13 見本に止める人、値上がりの決まり、承認と価格の記録がある', async (t) => {
  const info = sampleRows('店の情報');
  assert.ok(info.find(([id]) => id === 'N10')?.[2]);
  assert.equal(info.find(([id]) => id === 'N11')?.[2], '赤字でなければ買う。赤字なら買わずに返金する');
  assert.ok(sampleRows('価格の記録').slice(2).every((r) => r[4] === 'はい'));
  assert.equal((await setup(t).run(['read', '承認', '--from', sample])).status, 0);
});

test('C1 注文の合計に使う見出しが無いか2つあれば、残りの枠を出さずに名前を出して止まる', async (t) => {
  const limits = [['K08', 200000], ['K09', 40000], ['K10', 2, '件']].map(([id, v, unit = '円']) => [id, '上限', '全体', v, unit, '', '確認済み']);
  const change = (edit) => local(t, (b) => {
    b[A].基準.push(...limits);
    b[B].商品[2][22] = '公開中';
    b[B].注文.push(['S1', 'I001', '', 'SHOP-01', '仕入れた', time().slice(0, 10), 190000]);
    edit(b[B].注文[1]);
  });
  const used = ['店の番号', '状態', '仕入れた日', '実際の仕入れ値（税抜）', '入金した日', '仕入れ直前の値段（税抜）', '仕入れてよいと答えた人'];
  await Promise.all([...used.map((h) => [h, '無い', (head) => { head[head.indexOf(h)] = '別の名前'; }]), ['状態', '2つ', (head) => head.push('状態')]].map(async ([h, why, edit]) => {
    const run = change(edit);
    for (const r of [await run(['read', '注文']), await run(act('在庫を増やす', '1'))]) {
      assert.equal(r.status, 4, r.text);
      assert.ok(r.text.includes(`「${h}」が${why}`), r.text);
      assert.doesNotMatch(r.text, /あと \d/);
    }
  }));
  assert.match((await change(() => {})(['read', '注文'])).text, /1件）: 190000円.*K08.*あと 10000円/);
});

const priceHead = ['日時', '商品の番号', '仕入れ値（税抜）', '在庫', '読めたか', '取った場所'];
const seenRow = (min, cost, stock, read = 'はい', id = 'I001') => [time(min), id, cost, stock, read, ''];
const withRecord = (t, rows, state) => local(t, (b) => {
  Object.assign(b[B].商品[2], { 22: state, 25: time(-30) });
  if (rows) b[B].価格の記録 = rows.length ? [['説明'], priceHead, ...rows] : [[]];
});
test('C4 新しい価格の記録が、在庫0・不明・読めない・違う仕入れ値なら、売れる状態にしない', async (t) => {
  const actions = [['承認済み', register], ['公開中', act('在庫を増やす', '1')]];
  const stops = [
    [[seenRow(-20, 10000, 0)], /在庫が0/], [[seenRow(-20, 10000, '')], /在庫が不明/], [[seenRow(-20, '', '', 'いいえ')], /読めていない/],
    [[seenRow(-20, 11000, 4)], /仕入れ値が「商品」と違う/], [[seenRow(-10, 10000, 0), seenRow(-20, 10000, 4)], /在庫が0/], [[['きのう', 'I001', 10000, 4, 'はい', '']], /日時が読めない/],
  ];
  const passes = [undefined, [], [seenRow(-20, 10000, 4)], [seenRow(-40, 10000, 0)], [seenRow(-20, 10000, 0), seenRow(-10, 10000, 4)], [seenRow(-20, 10000, 0, 'はい', 'I002')]];
  await Promise.all(actions.map(async ([state, action]) => {
    for (const [rows, why] of stops) {
      const run = withRecord(t, rows, state), r = await run(action);
      assert.equal(r.status, 4, r.text); assert.match(r.text, /価格の記録/); assert.match(r.text, why); assert.doesNotMatch(r.text, /^J\d+\t/m);
      assert.equal((await run(zero)).status, 0);
    }
    for (const rows of passes) { const r = await withRecord(t, rows, state)(action); assert.equal(r.status, 0, r.text); }
  }));
  // つないだ表でも、シートが無ければ今までどおり。通信の失敗は「無い」と見なさない
  const linked = (rows) => setup(t, (b) => { fixed(b); b[B].商品[2][25] = time(-30); if (rows) b[B].価格の記録 = [['説明'], priceHead, ...rows]; }).run(register);
  assert.equal((await linked()).status, 0);
  assert.match((await linked([seenRow(-20, 10000, 0)])).text, /在庫が0/);
});

test('C6 上限が決まっていなければ、買う前に決める人に聞くと同じ出力で伝える', async (t) => {
  const orders = (state, from = '') => local(t, (b) => {
    b[A].基準.push(...[['K08', 200000], ['K09', 40000], ['K10', 2, '件']].map(([id, v, unit = '円']) => [id, '上限', '全体', v, unit, '', id === 'K08' ? '確認済み' : state, '', from]));
  })(['read', '注文']);
  for (const state of ['仮', '未定']) assert.match((await orders(state)).text, /K09、K10 は、まだ決まった上限ではない.*買う前に決める人に聞く/);
  assert.match((await orders('確認済み', '2999-01-01')).text, /K08、K09、K10 は、まだ決まった/);
  assert.doesNotMatch((await orders('確認済み')).text, /まだ決まった上限ではない/);
});

test('C7 「要るシート」の表に書いたシートだけで動き、1枚でも欠けると止まる', async (t) => {
  const guide = readFileSync(join(root, 'plugins/buppan-kit/skills/run-buppan-sheet/references/setup.md'), 'utf8');
  const need = (start) => { const row = guide.split('\n').find((l) => l.startsWith('| ' + start)); assert.ok(row, start); return row.split('|')[2].trim().split('、'); };
  const all = need('`read 商品`、`calc`'), last = need('`request` 非公開で登録');
  assert.deepEqual(last, ['`calc` の分と', '頼みごと', '必要な版。在庫を増やすなら', '注文とできごとも']);
  const put = [...all, '頼みごと', '必要な版'];
  const source = setup(t, (b) => { fixed(b); b[B].商品[2][22] = '公開中'; b[B].提案 = [['説明'], ['日時', '書いた人', '種類', '内容']]; });
  offline(source);
  await Promise.all([
    [['status'], need('`status`')], [['read', '商品'], all], [['calc', '--in', '-'], all], [['read', '注文'], need('`read 注文`')], [['read', '試算'], need('`read 試算`')],
    [['read', '提案'], ['提案']], [zero, need('`request` 在庫を0にする')], [act('説明を直す', '新版'), need('`request` 説明を直す')], [PRICE, put], [act('在庫を増やす', '1'), [...put, '注文', 'できごと']],
  ].map(async ([args, names]) => {
    const { dir, run } = setup(t, () => {}, false);
    const go = () => run([...args, '--from', dir], '{"番号":"I001"}');
    for (const name of names) writeFileSync(join(dir, name + '.tsv'), readFileSync(join(source.dir, name + '.tsv')));
    const ok = await go();
    assert.equal(ok.status, 0, args.join(' ') + ok.text);
    for (const name of names) {
      if (args[1] === '注文' && name === '商品') continue; // 入金まで終わった注文の、残った金額にだけ使う
      const file = join(dir, name + '.tsv'), text = readFileSync(file);
      rmSync(file);
      const r = await go();
      assert.equal(r.status, 4, args.join(' ') + name); assert.ok(r.text.includes(name), r.text);
      writeFileSync(file, text);
    }
  }));
});

test('A14 見本の注文では今の値としてよいか先に聞く', () => {
  const guide = readFileSync(join(root, 'plugins/buppan-kit/skills/run-buppan-mujaiko/references/sample.md'), 'utf8');
  assert.match(guide, /今.*見た.*先に聞く/);
  assert.match(guide, /新しい候補.*calc --in/);
  assert.match(guide, /14,500.*4,550.*863/);
});

test('D1 在庫の少ない記録は同じ時刻でも見落とさない', async (t) => {
  for (const [state, action] of [['承認済み', register], ['公開中', act('在庫を増やす', '1')]]) {
    for (const [min, stock] of [[-20, 1], [-30, 0], [-30, ''], [-30, 2], [-30, 4], [-20, 6]]) {
      const run = local(t, (b) => {
        Object.assign(b[B].商品[2], { 20: 4, 22: state, 25: time(-30) });
        b[B].価格の記録 = [['説明'], priceHead, [b[B].商品[2][25], 'I001', 10000, 4, 'はい'],
          [min === -30 ? b[B].商品[2][25] : time(min), 'I001', 10000, stock, 'はい']];
        b[B].注文.push(pending);
      });
      const r = await run(action);
      assert.equal(r.status, stock >= 4 ? 0 : 4, r.text);
      if (stock < 4) assert.match(r.text, /価格の記録.*在庫/);
      await checkZero(run);
    }
  }
});

test('D2 新しい記録で在庫が0なら公開中は先に止め、停止中は値段を相談できる', async (t) => {
  for (const state of ['公開中', '停止']) {
    const run = withRecord(t, [seenRow(-20, 10000, 0)], state);
    const r = await run(PRICE);
    assert.equal(r.status, state === '公開中' ? 4 : 0, r.text);
    if (state === '公開中') assert.match(r.text, /先に店の画面で在庫を0にする.*価格の記録/);
    else assert.match(r.text, /承認待ち/);
    await checkZero(run);
  }
});

test('D3 読めない日時の値を知らせる', async (t) => {
  const run = withRecord(t, [['きのうの朝', 'I001', 10000, 4, 'はい']], '承認済み');
  const r = await run(register);
  assert.equal(r.status, 4);
  assert.match(r.text, /止まりました.*日時.*きのうの朝/);
  await checkZero(run);
});

test('D4 店や状態を確かめたい注文と、まだ返金していない注文を知らせて止める', async (t) => {
  const more = act('在庫を増やす', '1');
  for (const [shop, state, name] of [['', '仕入れ前', '店の番号'], ['SHOP-01', '', '状態'], ['SHOP-01', '不明', '状態'],
    ['SHOP-01', '仕入れできない', '仕入れできない'], ['SHOP-01', '購入者へ連絡した', '購入者へ連絡した'], ['SHOP-01', '仕入れ前', '商品の番号']]) {
    const run = local(t, (b) => {
      b[B].商品[2][22] = '公開中';
      if (name === '商品の番号') b[B].注文[1].push(name);
      b[B].注文.push(['S010', 'I001', '', shop, state]);
    });
    const r = await run(more);
    assert.equal(r.status, 4, r.text);
    assert.ok(r.text.includes('S010') && r.text.includes(name), r.text);
    await checkZero(run);
  }
  const ok = local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    for (const state of ['返金した', '取り消し', '完了', '仕入れた', '検品した', '発送した']) b[B].注文.push(['S' + state, ...pending.slice(1, 4), state]);
    b[B].注文.push(['S011', 'I001', '', 'SHOP-02', '不明']);
  });
  const r = await ok(act('在庫を増やす', '4'));
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /注意.*S011/);
});

test('D5 仕入れ値があり入金が確かでない分は、上限までの残りから引く', async (t) => {
  const today = time().slice(0, 10);
  const run = local(t, (b) => {
    b[A].基準.push(['K08', '上限', '全体', 100000, '円', '', '確認済み']);
    b[B].注文.push(
      ['S011', ...pending.slice(1, 4), '返金した', '', 30000],
      ['S012', ...pending.slice(1, 4), '完了', today, 20000],
      ['S013', ...pending.slice(1, 4), '発送した', today, 10000, '2999-01-01'],
      ['S014', ...pending.slice(1, 4), '取り消し'], ['S015', ...pending.slice(1, 4), '返金した'],
      ['S016', ...pending.slice(1, 4), '完了', today, 5000, today]);
  });
  const r = await run(['read', '注文', '--last', '1']);
  assert.match(r.text, /3件）: 60000円.*K08.*あと 40000円/);
  for (const id of ['S011', 'S012', 'S013']) assert.match(r.text, new RegExp('注意.*' + id));
  await checkZero(run);
});

test('D6 登録前に写した設定が変わると承認を空にする。書き方だけなら残す', async (t) => {
  for (const [col, value] of [[11, 500], [12, ''], [13, '1%'], [14, 0], [17, 1], [27, '納めない'], [28, 3], [31, '差額'], [32, 1]]) {
    const run = local(t, (b) => {
      b[B].商品[2][col] = value;
      if (col === 28) {
        b[B].商品[2][27] = '割合';
        b[A].基準.find(([id]) => id === 'K22')[3] = '割合';
        b[A].基準.push(['K23', '割合', '全体', 5, '%', '', '確認済み']);
      }
    });
    const r = await calcOne(run, { 番号: 'I001' });
    assert.match(r.text, /承認の3つの欄/, r.text);
    for (const key of ['Y', 'AK', 'AL']) assert.match(r.text, new RegExp(key + '列 .* → （空）'));
    await checkZero(run);
  }
  for (const changes of [{ 13: 0.095, 11: '1,800円', 32: '3件' }, { 22: '公開中', 11: 500 }, { 20: 1, 33: 20000 }]) {
    assert.doesNotMatch((await calcOne(changeItem(t, changes), { 番号: 'I001' })).text, /承認の3つの欄/);
  }
});

test('D7 古い日時や読めない日時のまま値段を変えない', async (t) => {
  for (const value of [time(-61), 'きのう', '', time(5)]) {
    const run = changeItem(t, { 22: '公開中', 25: value, 6: 12000 });
    const r = await run(act('値段を変える', '18300'));
    assert.equal(r.status, 4, r.text);
    assert.match(r.text, /調べた日時.*仕入れ値.*在庫.*calc/s);
    assert.doesNotMatch(r.text, /承認待ち|^J\d+\t/m);
    await checkZero(run);
  }
});

async function checkZero(run, status = 0, args = zero) {
  const result = await run(args);
  assert.equal(result.status, status, result.text);
  assert.match(result.text, /^先に店の画面で.*在庫を0/);
  assert.equal(result.text.match(/先に店の画面で/g)?.length, 1);
  if (!status) assert.match(result.text, /^J\d+\t.*在庫を0にする\t0\t/m);
}

test('D8 在庫を0にする案内は、途中で止まるときも最初に1回だけ出す', async (t) => {
  const run = local(t);
  await checkZero(run, 4, [...zero, '--shop', 'SHOP-02']);
  await checkZero(run, 4, act('在庫を0にする').map((v) => v === 'I001' ? 'I999' : v));
  await checkZero(run, 2, [...zero, '--reason', '=1']);
  await checkZero(local(t, (b) => { b[B].商品[1][1] = '別'; }), 4);
  await checkZero(local(t, (b) => { delete b[B].商品; }), 4);
  await checkZero(local(t, (b) => {
    b[A].店の情報[3][2] = 'はい';
    b[A].必要な版[2] = ['buppan-kit', '999.0.0', 'はい'];
    delete b[B].価格の記録;
    delete b[B].注文;
  }));
});

test('D9 最安値より高くても、認めた売値なら注意して通す', async (t) => {
  for (const [state, action] of [['承認済み', register], ['公開中', act('在庫を増やす', '1')]]) {
    for (const [values, status, why] of [
      [{ 33: 20000 }, 0, /今の最安値より高い。承認した人が知っているかを確かめる/],
      [{ 33: '' }, 0, /最安値は確かめていない/],
      [{ 33: 20000, 37: 20900 }, 4, /承認した売値/], [{ 33: 20000, 24: '' }, 4, /承認した人/],
      [{ 33: 20000, 19: '' }, 4, /画像/], [{ 33: '不明' }, 4, /最安値が読めない/],
    ]) {
      const run = changeItem(t, { 22: state, ...values });
      const r = await run(action);
      assert.equal(r.status, status, r.text);
      assert.match(r.text, why);
      await checkZero(run);
    }
  }
});

test('D10 貼る行の金額と個数を数にそろえる', async (t) => {
  const run = local(t);
  const values = { 6: '10,000円', 7: '４０，０００円', 8: '4件', 10: '20,500円', 11: '1,800円', 12: '0円',
    13: '9.5%', 14: '40円', 17: '5,000円', 20: '4個', 21: '0円', 32: '3件', 33: '21,000円' };
  const input = candidate(10000, 20500);
  for (const [i, value] of Object.entries(values)) input[goodsHeader[i]] = value;
  const r = await calcOne(run, input);
  assert.match(r.text, /差額 9500円、残る金額 5193円/);
  const row = r.text.split('\n').find((line) => line.startsWith('I002\t')).split('\t');
  assert.equal(row.length, goodsHeader.length);
  assert.deepEqual(Object.keys(values).map((i) => row[i]), ['10000', '40000', '4', '20500', '1800', '0', '0.095', '40', '5000', '4', '0', '3', '21000']);
  await checkZero(run);
});

test('D11 値段を変えられるのは店に登録した商品だけ', async (t) => {
  for (const state of ['候補', '見送り', '承認済み', '', '公開中', '非公開で登録', '停止']) {
    const run = changeItem(t, { 22: state });
    const r = await run(PRICE);
    assert.equal(r.status, ['公開中', '非公開で登録', '停止'].includes(state) ? 0 : 4, r.text);
    if (r.status) assert.doesNotMatch(r.text, /^J\d+\t/m);
    await checkZero(run);
  }
});

test('F1 仕入れ先のURLが別の行の物なら聞く。どの行にも無ければ注意だけ', async (t) => {
  const run = local(t, (b) => {
    b[A].見るサイト[2][2] = 'https://example.com/a';
    b[A].見るサイト.push(['M02', '仕入D', 'https://www.example.com/d/', '仕入れ', '', '', '', '', '確認済み'], ['M03', '仕入れ全体', 'https://example.com', '相場', '', '', '', '', '確認済み']);
  });
  const other = /判定: 聞く（仕入れ先のURLが、「見るサイト」の別の行（仕入D）に当てはまる）/, note = /注意: 仕入れ先のURLが、「見るサイト」のどの行にも当てはまらない/;
  for (const [link, want, not] of [
    ['https://example.com/d/desk', other, note], ['http://shop.example.com/a/../d/desk', other, note],
    ['https://example.com/a/desk', /判定: 判断に使える/, note], ['https://example.com/abc', /別の行（仕入れ全体）/, note],
    ['https://example.net/desk', /判定: 判断に使える\n注意: /, /別の行/], ['https://notexample.com/d/desk', note, /別の行/],
  ]) {
    const r = await calcOne(run, { ...candidate(10000, 20500), 仕入れ先のURL: link });
    assert.match(r.text, want, link); assert.doesNotMatch(r.text, not, link);
  }
  const listed = changeItem(t, { 4: 'https://example.com/d/desk' });
  assert.match((await listed(['read', '商品'])).text, note);
  const stopped = await local(t, (b) => { b[A].見るサイト.push(['M02', '仕入D', 'https://example.com/a', '仕入れ', '', '', '', '', '確認済み']); })(register);
  assert.equal(stopped.status, 4); assert.match(stopped.text, /別の行（仕入D）/);
});

test('F2 見本で試算を頼まれたら、calc を案内する', async (t) => {
  const r = await setup(t, () => {}, false).run(['read', '試算', '--from', sample]);
  assert.equal(r.status, 4); assert.match(r.text, /売値の計算は calc でできる/);
});

test('G1 待ちの自分の下書きをもう一度作り、承認の間に売れた分を引く', async (t) => {
  const action = act('在庫を増やす', '4');
  const run = (sold) => local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].頼みごと.push(['J002', time(), 'SHOP-01', 'I001', '在庫を増やす', 4, '', '見本', '要る', '承認待ち']);
    if (sold) b[B].注文.push(pending);
  })(action);
  const own = await run(false);
  assert.equal(own.status, 0, own.text);
  assert.match(own.text, /同じ頼みごと.*待ち.*J002/);
  const late = await run(true);
  assert.equal(late.status, 4, late.text);
  assert.match(late.text, /仕入れ前.*S001/);
});

test('G2 仕入れ値が違えば値段を変えず、公開中に在庫が不明なら先に止める', async (t) => {
  for (const state of ['公開中', '停止']) {
    const r = await withRecord(t, [seenRow(-5, 14500, 4)], state)(PRICE);
    assert.equal(r.status, 4, r.text);
    assert.match(r.text, /仕入れ値.*違う[\s\S]*calc/);
    assert.doesNotMatch(r.text, /承認待ち/);
  }
  const unknown = await withRecord(t, [seenRow(-5, 10000, '')], '公開中')(PRICE);
  assert.equal(unknown.status, 4, unknown.text);
  assert.match(unknown.text, /先に店の画面で在庫を0にする.*在庫が不明/);
  assert.equal((await withRecord(t, [seenRow(-5, 10000, '')], '停止')(PRICE)).status, 0);
});

test('G3 今日の枠は返金で戻さず、仕入れた日が分からない注文も確かめる', async (t) => {
  const today = time().slice(0, 10);
  const read = (...rows) => local(t, (b) => b[B].注文.push(...rows))(['read', '注文']);
  const r = await read([...pending.slice(0, 4), '返金した', today, 500, '', 12000],
    ['S002', ...pending.slice(1, 4), '仕入れた', today, 8000, '', 7000]);
  assert.match(r.text, /2件）: 8500円.*K08/);
  assert.match(r.text, /今日の仕入れ（税抜）: 20000円.*K09/);
  for (const day of ['', '不明']) {
    const lost = await read([...pending.slice(0, 4), '仕入れた', day, 1000]);
    assert.match(lost.text, /今日の仕入れ（税抜）: 分からない.*K09/);
    assert.match(lost.text, /件数: 分からない.*K10/);
    assert.match(lost.text, /仕入れた日.*S001/);
  }
  const old = await read([...pending.slice(0, 4), '完了', '', 2000, '2020-01-01']);
  assert.match(old.text, /今日の仕入れ（税抜）: 0円/);
  assert.match(old.text, /件数: 0件/);
  // 仕入れずに返金した注文は、入れる日が無いので、今日の枠を止めない
  const never = await read([...pending.slice(0, 4), '返金した', '', 0]);
  assert.match(never.text, /今日の仕入れ（税抜）: 0円/);
  assert.match(never.text, /件数: 0件/);
  assert.match((await read([...pending.slice(0, 4), '返金した', '不明', 0])).text, /今日の仕入れ（税抜）: 分からない/);
});

test('G4 別の番号でも同じURLの注文を取り置き、店が分からなければ止める', async (t) => {
  const run = local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].商品.push(['I002', '机', '', '', b[B].商品[2][4]]);
    b[B].注文.push(['S020', 'I002', ...pending.slice(2)]);
  });
  const over = await run(act('在庫を増やす', '4'));
  assert.equal(over.status, 4, over.text);
  assert.match(over.text, /仕入れ前.*S020/);
  assert.equal((await run(act('在庫を増やす', '3'))).status, 0);
  const saved = local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].商品.push(['I002', '机', '', '', 'https://example.com/b']);
    b[B].注文[1].push('仕入れ先のURL');
    b[B].注文.push(['S021', 'I002', ...pending.slice(2), ...Array(8).fill(''), b[B].商品[2][4]]);
  });
  assert.match((await saved(act('在庫を増やす', '4'))).text, /仕入れ前.*S021/);
  for (const shop of ['未定', '仮', '#N/A', '？？？']) {
    const r = await local(t, (b) => {
      b[B].商品[2][22] = '公開中';
      b[B].注文.push([...pending.slice(0, 3), shop, '仕入れ前']);
    })(act('在庫を増やす', '1'));
    assert.equal(r.status, 4, r.text);
    assert.match(r.text, /S001.*店の番号/);
  }
});

test('G5 完了でも入金が空なら知らせ、全額返金の0円だけを認める', async (t) => {
  const read = (cost, refund) => local(t, (b) => {
    b[B].注文.push([...pending.slice(0, 4), '完了', '', cost, '', '', '', '', '', refund]);
  })(['read', '注文']);
  for (const [cost, refund, amount] of [['', '', '分からない'], [0, 0, '分からない'], [0, 1, '0円']]) {
    const r = await read(cost, refund);
    assert.match(r.text, new RegExp('1件）: ' + amount + '.*K08'));
    assert.match(r.text, /注意.*S001.*入金/);
  }
});

test('G6 売れてから買えるかを計算と登録、在庫を戻す前に確かめる', async (t) => {
  for (const [value, result] of [['できない', '見送り'], ['', '聞く'], ['対象商品だけ', '判断に使える']]) {
    for (const [state, action] of [['承認済み', register], ['公開中', act('在庫を増やす', '1')]]) {
      const run = local(t, (b) => {
        b[A].見るサイト[2][6] = value;
        b[B].商品[2][22] = state;
      });
      assert.match((await calcOne(run, { 番号: 'I001' })).text, new RegExp('判定: ' + result));
      const r = await run(action);
      assert.equal(r.status, value === '対象商品だけ' ? 0 : 4, r.text);
      await checkZero(run);
    }
  }
});

test('G7 停止後の承認は条件が変わったときだけ空にする', async (t) => {
  const run = changeItem(t, { 22: '停止', 39: time(-10) });
  for (const change of [{ '仕入れ値（税抜）': 11000 }, { 仕入れ先: '別' }, { '売値の案（税込）': 21000 }, { 送料と梱包: 2200 }]) {
    const r = await calcOne(run, { 番号: 'I001', ...change });
    for (const key of ['Y', 'AK', 'AL']) assert.match(r.text, new RegExp(key + '列 .* → （空）'));
  }
  assert.match((await calcOne(changeItem(t, { 22: '停止', 13: '1%' }), { 番号: 'I001' })).text, /承認の3つの欄/);
  assert.doesNotMatch((await calcOne(run, { 番号: 'I001', 在庫: 1 })).text, /承認の3つの欄/);
  assert.equal((await run(act('在庫を増やす', '1'))).status, 0);
});

test('G8 最安値だけで聞くときも承認した売値を確かめる', async (t) => {
  for (const state of ['非公開で登録', '停止']) {
    const run = changeItem(t, { 22: state, 33: 20000, 39: time(-10) });
    assert.match((await calcOne(run, { 番号: 'I001' })).text, /判定: 聞く（今の最安値が売値より安い）/);
    assert.match((await run(act('在庫を増やす', '1'))).text, /注意: 今の最安値より高い/);
  }
});

test('G10 在庫を0にする案内は指定を読めないときも出し、全角でも受ける', async (t) => {
  const run = local(t);
  await checkZero(run, 2, [...zero, '--unknown']);
  await checkZero(run, 2, [...zero, '--reason']);
  await checkZero(run, 0, act('在庫を０にする'));
});

test('G11 停止と承認が同じ分なら、後の分に承認し直すよう伝える', async (t) => {
  const at = time(-1);
  const r = await changeItem(t, { 22: '停止', 36: at, 39: at })(act('在庫を増やす', '1'));
  assert.equal(r.status, 4, r.text);
  assert.match(r.text, /同じ分.*後の分.*承認した日時/);
});

test('G12 仕入れ前で商品の番号が見つからなければ注文番号を出す', async (t) => {
  for (const item of ['', 'Ｉ００１', 'i001']) {
    const run = local(t, (b) => {
      b[B].商品[2][22] = '公開中';
      b[B].注文.push(['S030', item, ...pending.slice(2)]);
    });
    const r = await run(act('在庫を増やす', '1'));
    assert.equal(r.status, 4, r.text);
    assert.match(r.text, /S030.*商品の番号/);
    await checkZero(run);
  }
});

test('G13 完了・返金の読めない仕入れ値は注文番号を出す', async (t) => {
  for (const state of ['完了', '返金した']) {
    const r = await local(t, (b) => b[B].注文.push([...pending.slice(0, 4), state, '', '30000円ぐらい']))(['read', '注文']);
    assert.match(r.text, /1件）: 分からない.*K08/);
    assert.match(r.text, /注意.*S001.*仕入れ値/);
  }
});

test('H1 日付や元の値段が無い全額返金で、今日の枠を空いて見せない', async (t) => {
  const today = time().slice(0, 10);
  const read = (...rest) => local(t, (b) => b[B].注文.push([...pending.slice(0, 4), '返金した', ...rest]))(['read', '注文']);
  for (const rest of [['', 0, '', 30000], ['', 0, today, '']]) {
    const r = await read(...rest);
    assert.match(r.text, /今日の仕入れ（税抜）: 分からない.*K09/);
    assert.match(r.text, /件数: 分からない.*K10/);
    assert.match(r.text, /仕入れた日.*S001.*仕入れていなければ/);
  }
  for (const before of ['', '30000円ぐらい']) {
    const r = await read(today, 0, '', before);
    assert.match(r.text, /今日の仕入れ（税抜）: 分からない.*K09/);
    assert.match(r.text, /件数: 1件/);
    assert.match(r.text, /注意.*S001.*仕入れ直前の値段/);
  }
});

test('H2 店の番号が決まっていない言葉や、全角と小文字なら止める', async (t) => {
  for (const shop of ['未確認', '未入力', '確認中', 'ＳＨＯＰ－０１', 'shop-01']) {
    const r = await local(t, (b) => {
      b[B].商品[2][22] = '公開中';
      b[B].注文.push([...pending.slice(0, 3), shop, '仕入れ前']);
    })(act('在庫を増やす', '1'));
    assert.equal(r.status, 4, shop + r.text);
    assert.match(r.text, /S001.*店の番号/);
  }
});

test('H3 仕入れ前のまま仕入れた日が入っていれば、状態を確かめる', async (t) => {
  const run = (state, item = 'I001') => local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].注文.push(['S001', item, time(), 'SHOP-01', state, time().slice(0, 10), state === '仕入れた' ? 10000 : '']);
  });
  for (const item of ['I001', '']) {
    const r = await run('仕入れ前', item)(act('在庫を増やす', '1'));
    assert.equal(r.status, 4, r.text); assert.match(r.text, /S001/);
    await checkZero(run('仕入れ前', item));
  }
  assert.equal((await run('仕入れた')(act('在庫を増やす', '1'))).status, 0);
});

test('H4 停止と承認は、秒が違っても同じ分なら承認し直す', async (t) => {
  const at = time(-3).slice(0, 16);
  for (const [stop, ok] of [['10', '20'], ['20', '10']]) {
    const r = await changeItem(t, { 22: '停止', 36: `${at}:${ok}`, 39: `${at}:${stop}` })(act('在庫を増やす', '1'));
    assert.equal(r.status, 4, r.text); assert.match(r.text, /同じ分.*後の分/);
  }
});

test('I1 店の番号は、自分の番号と同じ形のときだけ別の店とみなす', async (t) => {
  const run = (shop) => local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].注文.push([...pending.slice(0, 3), shop, '仕入れ前']);
  });
  for (const shop of ['調査中', '保留', 'なし', '-', 'SHOPー01', 'SHOP−01', 'SHOP01', 'SHOP-1', 'SHOP 01']) {
    const r = await run(shop)(act('在庫を増やす', '1'));
    assert.equal(r.status, 4, shop + r.text);
    assert.match(r.text, /S001.*店の番号/);
  }
  await checkZero(run('調査中'));
  const other = await run('SHOP-98')(act('在庫を増やす', '1'));
  assert.equal(other.status, 0, other.text);
  assert.match(other.text, /S001.*取り置きに数えていない/);
});

test('I2 返金、検品の日、未来の仕入れ日があっても、今日の枠を空いて見せない', async (t) => {
  const today = time().slice(0, 10), later = time(3 * 1440).slice(0, 10);
  const read = (state, bought, cost, before, checked = '') => local(t, (b) => {
    b[B].注文.push([...pending.slice(0, 4), state, bought, cost, '', before, '', checked]);
  })(['read', '注文']);
  const part = await read('返金した', today, 9000, '');
  assert.match(part.text, /今日の仕入れ（税抜）: 分からない.*K09/);
  assert.match(part.text, /注意.*S001.*仕入れ直前の値段/);
  assert.match((await read('返金した', today, 9000, 12000)).text, /今日の仕入れ（税抜）: 12000円/);
  for (const row of [['返金した', '', 0, '', today], ['返金した', '', '', '', today], ['仕入れた', later, 12000, 12000]]) {
    const r = await read(...row);
    assert.match(r.text, /今日の仕入れ（税抜）: 分からない.*K09/, row.join());
    assert.match(r.text, /件数: 分からない.*K10/);
    assert.match(r.text, /仕入れた日.*S001/);
  }
  assert.match((await read('返金した', '', 0, '')).text, /今日の仕入れ（税抜）: 0円/);
});

test('J1 仕入れ先だけから返金されても、今日の枠を空いて見せない', async (t) => {
  const today = time().slice(0, 10);
  const read = (state, before) => local(t, (b) => {
    b[B].注文.push([...pending.slice(0, 4), state, today, 8000, '', before]);
  })(['read', '注文']);
  for (const state of ['仕入れた', '完了']) {
    const r = await read(state, '');
    assert.match(r.text, /今日の仕入れ（税抜）: 分からない.*K09/, state);
    assert.match(r.text, /注意.*S001.*仕入れ直前の値段/);
    assert.match((await read(state, 12000)).text, /今日の仕入れ（税抜）: 12000円/);
  }
});

test('J2 仕入れた日が未来なら、入金が済んでいても確かめる', async (t) => {
  const r = await local(t, (b) => {
    b[B].注文.push([...pending.slice(0, 4), '完了', time(3 * 1440).slice(0, 10), 12000, time(-1440).slice(0, 10), 12000]);
  })(['read', '注文']);
  assert.match(r.text, /今日の仕入れ（税抜）: 分からない.*K09/);
  assert.match(r.text, /件数: 分からない.*K10/);
  assert.match(r.text, /未来の行.*S001/);
});

test('J3 合計に使う日と返金の見出しが違えば、数える前に止める', async (t) => {
  for (const name of ['検品した日', '発送した日', '返金した金額']) {
    const r = await local(t, (b) => { b[B].注文[1] = b[B].注文[1].map((h) => h === name ? '別の名前' : h); })(['read', '注文']);
    assert.equal(r.status, 4, name + r.text);
    assert.match(r.text, new RegExp(name + '.*無い'));
  }
});

test('J4 自分の店の番号に枝番が付いた注文は、別の店とみなさない', async (t) => {
  const r = await local(t, (b) => {
    b[B].商品[2][22] = '公開中';
    b[B].注文.push([...pending.slice(0, 3), 'SHOP-01-1', '仕入れ前']);
  })(act('在庫を増やす', '1'));
  assert.equal(r.status, 4, r.text);
  assert.match(r.text, /S001.*店の番号/);
});

test('K1 買い直した注文は、前の仕入れを別の行に残せば両方数える', async (t) => {
  const today = time().slice(0, 10);
  const r = await local(t, (b) => {
    b[A].基準.push(['K09', '今日', '全体', 40000, '円', '', '確認済み'], ['K10', '件数', '全体', 4, '件', '', '確認済み']);
    b[B].商品[2][22] = '公開中';
    b[B].注文.push(['S001前', 'I001', '', 'SHOP-01', '返金した', today, 12000, '', 12000],
      [...pending, '', '', '', 13000, '決める人']);
  })(['read', '注文']);
  assert.match(r.text, /2件）: 25000円.*K08/);
  assert.match(r.text, /今日の仕入れ（税抜）: 25000円.*あと 15000円/);
  assert.match(r.text, /件数: 2件.*K10/);
});

test('K2 仕入れ先だけから全額戻っても、元の値段があれば今日の枠を数える', async (t) => {
  const today = time().slice(0, 10);
  const read = (before) => local(t, (b) => {
    b[B].注文.push([...pending.slice(0, 4), '完了', today, 0, today, before]);
  })(['read', '注文']);
  const r = await read(12000);
  assert.match(r.text, /今日の仕入れ（税抜）: 12000円/);
  assert.match(r.text, /注意.*S001.*実際の仕入れ値を確かめる/);
  assert.match((await read('')).text, /今日の仕入れ（税抜）: 分からない/);
});

test('K3 買う返事をした注文の元の値段が空なら、注文番号を出す', async (t) => {
  const r = await local(t, (b) => { b[B].注文.push([...pending, '', '', '', '', '決める人']); })(['read', '注文']);
  assert.match(r.text, /今日の仕入れ（税抜）: 分からない/);
  assert.match(r.text, /注意.*S001.*仕入れ直前の値段/);
});

test('F6 仕入れ先から全額戻った注文は0円と数え、ほかの0円は分からないとする', async (t) => {
  const today = time().slice(0, 10);
  for (const [state, want] of [['返金した', /1件）: 0円.*K08/], ['仕入れた', /1件）: 分からない.*K08/]]) {
    const run = local(t, (b) => { b[B].注文.push(['S002', 'I001', time(), 'SHOP-01', state, today, 0, '', 12000]); });
    assert.match((await run(['read', '注文'])).text, want, state);
  }
});

});
