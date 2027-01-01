// まとまったファイル（CSV）からの取り込み。表は見本、店の注文の照合は代役の gwscli を使う
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { root } from '../scripts/harness.mjs';

const SCRIPTS = join(root, 'plugins/buppan-kit/skills/run-buppan-sheet/scripts'), SAMPLE = join(root, 'plugins/buppan-kit/assets/sample');
const { csv, decode } = await import(join(SCRIPTS, 'toru.mjs'));
const { HEADS } = await import(join(SCRIPTS, 'tameru.mjs'));
const { tableText } = await import(join(SCRIPTS, 'sheet.mjs'));
const FAKE = `
import { readFileSync, writeFileSync } from 'node:fs';
const f = process.env.FAKE_BOOK, b = JSON.parse(readFileSync(f, 'utf8')), a = process.argv.slice(2), opt = (k) => a[a.indexOf('--' + k) + 1];
if (a[0] === 'auth') { console.log('Logged in'); process.exit(0); }
const rows = b[opt('range').split('!')[0]];
if (a[1] === 'get_values') console.log(JSON.stringify({ range: 'x', values: rows }));
if (a[1] === 'append_values') { rows.push(...JSON.parse(opt('values'))); writeFileSync(f, JSON.stringify(b)); console.log(JSON.stringify({ content: { status: 'ok' } })); }`;
function setup(t, change = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'toru-')), home = join(dir, 'home'), file = join(dir, 'book.json'), b = {};
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(home);
  for (const f of readdirSync(SAMPLE)) b[f.normalize('NFC').replace('.tsv', '')] = tableText(readFileSync(join(SAMPLE, f), 'utf8').replace(/作り物の見本/g, '説明').replace(/SHOP-99/g, 'SHOP-01'));
  for (const [name, head] of Object.entries(HEADS)) b[name] = [['説明'], [...head]];
  b.注文 = b.注文.slice(0, 2);
  change(b);
  writeFileSync(file, JSON.stringify(b)); writeFileSync(join(dir, 'gwscli.mjs'), FAKE);
  writeFileSync(join(home, 'sheets.json'), JSON.stringify({ settings: 'A', work: 'B' }));
  const run = (args, input) => new Promise((done) => {
    const p = spawn(process.execPath, [join(SCRIPTS, 'sheet.mjs'), ...args], { cwd: dir, env: { ...process.env, BUPPAN_HOME: home, BUPPAN_GWSCLI: join(dir, 'gwscli.mjs'), FAKE_BOOK: file } });
    let text = ''; for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { text += d; });
    p.stdin.end(input ?? ''); p.on('close', (status) => done({ status, text }));
  });
  const put = (name, body) => { writeFileSync(join(dir, name), body); return join(dir, name); };
  return { dir, run, put, events: () => JSON.parse(readFileSync(file, 'utf8')).できごと.slice(2),
    take: (body, ...more) => run(['take', '--in', put('a.csv', body), '--site', '仕入れ先B', ...more]),
    orders: (body, ...more) => run(['orders', '--in', put('o.csv', body), ...more]),
    log: (q) => run(['log', '--in', '-'], JSON.stringify({ 言った人: '担当A', ...q })) };
}

test('CSVの囲み・改行・タブ・文字の種類を読み、途中で切れた物は止める', () => {
  assert.deepEqual(csv('\uFEFF"a","b"\r\n"1,000","二\n行 ""x"""\r\n\r\n'), [['a', 'b'], ['1,000', '二\n行 "x"']]);
  assert.deepEqual(csv('a\tb,c\td\n1\t2,3\t4'), [['a', 'b,c', 'd'], ['1', '2,3', '4']]);
  assert.deepEqual(csv('大きさ,a\n5" の板,1'), [['大きさ', 'a'], ['5" の板', '1']]);
  assert.equal(decode(Buffer.from([0x8f, 0xa4, 0x95, 0x69, 0x96, 0xbc])), '商品名');
  assert.equal(decode(Buffer.from('商品名')), '商品名');
  assert.throws(() => csv('a,b\n"1,2'), /途中で切れ/);
});

const HEAD = '商品ID,商品名,卸単価,セット毎数量,品切れ,販売後注文可,参考上代,カテゴリ,商品URL\n';
test('仕入れ先の一覧をふるいにかけ、外した理由と、調べる順を出す', async (t) => {
  const s = setup(t);
  const r = await s.take(HEAD + [
    '1,余裕が小さい,12000,1,,○,19000,,https://example.com/b/1', '2,余裕が大きい,"12,000",1,,○,40000,,https://example.com/b/2', '3,上代なし,12000,1,,○,,,https://example.com/b/3',
    '4,安い,500,1,,○,,,', '5,高い,9999999,1,,○,,,', '6,切れた,12000,1,品切れ,○,,,', '7,切れた印,12000,1,1,○,,,', '8,組の物,12000,6,,○,,,', '9,後から買えない,12000,1,,×,,,', '10,値段なし,,1,,○,,,', '11,印なし,12000,1,,,,,',
  ].join('\n'));
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /11件 → 調べる候補 4件/);
  for (const why of ['在庫なし 2件', '1個では買えない.* 1件', '売れてから買えない 1件', '下限 .* 1件', '上限 .* 1件', '仕入れ値が空か読めない 1件']) assert.match(r.text, new RegExp(`外した: .*${why}`));
  assert.match(r.text, /余裕が大きい[\s\S]*余裕が小さい[\s\S]*上代なし/);
  assert.match(r.text, /印なし.*売れてから買えるか未確認/);
  assert.match(r.text, /「卸単価」の列を、税抜として/);
  assert.match(r.text, /売れた値段はまだ見ていない/);
  assert.equal(s.events().length, 0);
});

test('税込の列は税抜に直し、見出しが分からなければ推測せずに聞く', async (t) => {
  const s = setup(t);
  assert.match((await s.take('商品名,卸価格（税込）\n棚,13200')).text, /1\.1 で割って[\s\S]*仕入れ値 12000円/);
  const lost = await s.take('商品名,価格\n棚,13200');
  assert.equal(lost.status, 4); assert.match(lost.text, /仕入れ値の列を見つけられません.*価格[\s\S]*--map/);
  assert.match((await s.take('商品名,価格\n棚,13200', '--map', '仕入れ値=価格')).text, /仕入れ値 13200円/);
  assert.match((await s.take('商品名,卸値,卸値\n棚,1,2')).text, /2つあり、どちらか決められません/);
  assert.match((await s.take('PK\u0003\u0004')).text, /Excelの形/);
});

test('仕入れ先と本人の設定と、もうある商品を見る', async (t) => {
  const s = setup(t), body = 'PRODUCT NAME,卸値,ジャンル,URL\n木箱,12000,文具,https://example.com/new\n皿,12000,食器,https://example.com/new2\n';
  const go = (...a) => s.run(['take', '--in', s.put('a.csv', body), ...a]);
  assert.match((await go()).text, /どの仕入れ先のファイルか[\s\S]*仕入れ先B/);
  assert.match((await go('--site', '仕入れ先D')).text, /売れてから買えない仕入れ先/);
  assert.match((await go('--site', '仕入れ先B', '--seen', 'きのう')).text, /--seen を読めない/);
  await s.run(['me', '--name', '担当A', '--genre', '文具']);
  const r = await go('--site', '仕入れ先B', '--seen', '2026-12-31 09:00');
  assert.match(r.text, /候補 1件[\s\S]*あなたの設定では見送り 1件[\s\S]*2026-12-31 09:00[\s\S]*木箱/);
  const had = tableText(readFileSync(join(SAMPLE, '商品.tsv'), 'utf8'))[2];
  assert.match((await s.take(`商品名,卸値,URL\n別の名前,12000,${had[4]}`)).text, /候補 0件[\s\S]*もう「商品」にある|前に見送った/);
});

const SHOP = '注文ID,注文日時,氏(請求先),住所(請求先),電話番号,商品コード,商品名,価格,数量,発送状況\n';
const line = (id, { at = '2026-12-20 10:00:00', item = 'I001', n = 1, state = '未発送' } = {}) => `${id},${at},山田太郎,東京都港区1-1,090-1234-5678,${item},名前,20000,${n},${state}\n`;
test('店の注文と照らし、溜め忘れを見せてから溜める。お客の情報は出さず残さない', async (t) => {
  const s = setup(t), body = SHOP + line('9001') + line('9002', { n: 2 }) + line('9003', { state: 'キャンセル' });
  const look = await s.orders(body);
  assert.match(look.text, /注文 3件[\s\S]*まだ溜めていない 3件.*溜めなくてよい 1件/);
  assert.match(look.text, /9002-1[\s\S]*9002-2/); assert.equal(s.events().length, 0);
  const put = await s.orders(body, '--confirm', 'はい');
  assert.equal(put.status, 0, put.text);
  assert.deepEqual(s.events().map((e) => e[5]), ['9001', '9002-1', '9002-2']);
  assert.match((await s.orders(body)).text, /合っている 2件、まだ溜めていない 0件/);
  assert.doesNotMatch(look.text + put.text + JSON.stringify(s.events()), /山田|港区|090-/);
});

test('取り消し・発送済み・番号待ち・ファイルに無い注文を、人に見せる', async (t) => {
  const s = setup(t);
  for (const id of ['8001', '8002', '8004']) { const r = await s.log({ きっかけ: '売れた', 注文番号: id, 商品の番号: 'I001', 売値: 20000, 売れた日時: '2026-12-20 10:00' }); assert.equal(r.status, 0, r.text); }
  await s.log({ きっかけ: '売れた', 商品の番号: 'I002', 売値: 20000, 売れた日時: '2026-12-20 11:00' });
  const r = await s.orders(SHOP + line('8001', { at: '2026-12-19 10:00:00', state: 'キャンセル' }) + line('8002', { state: '発送済み' }) + line('8003', { at: '2026-12-21 10:00:00', item: 'I002' }));
  assert.match(r.text, /注文 8001: 店では取り消し.*買わない/);
  assert.match(r.text, /注文 8002: 店では発送済み/);
  assert.match(r.text, /注文 8003: 番号待ちの注文 仮.*番号が分かった/);
  assert.match(r.text, /注文 8004: 表にはあるが、ファイルに無い/);
  assert.match(r.text, /まだ溜めていない 0件/);
});

test('海外の形の一覧と時差、番号の列の取り違えを扱う', async (t) => {
  const s = setup(t);
  const r = await s.orders(`Name,Email,Financial Status,Fulfillment Status,Created at,Lineitem quantity,Lineitem name,Lineitem price,Lineitem sku,Cancelled at\n#1001,${['a', 'example.com'].join('@')},paid,unfulfilled,2026-12-20 10:00:00 +0900,1,x,20000,I001,\n#1001,${['a', 'example.com'].join('@')},,,,1,y,18000,I002,\n`);
  assert.match(r.text, /1001-1　I001　売値 20000円[\s\S]*1001-2　I002　売値 18000円/); assert.doesNotMatch(r.text, /@/);
  const wrong = await s.orders('名前,住所\n山田太郎,東京都', '--map', '注文番号=名前');
  assert.equal(wrong.status, 4); assert.match(wrong.text, /番号の形ではありません/); assert.doesNotMatch(wrong.text, /山田/);
});
