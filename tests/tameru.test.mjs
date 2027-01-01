// 普段の作業だけで溜まるか。Google の代わりに、ファイルを表に見立てた代役の gwscli を使う
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { FAKE, HEADS, KIT, SCRIPTS, SCRIPT, sampleBook, start } from './daiyaku.mjs';

const SAMPLE = join(KIT, 'assets/sample');
const { now, tableText } = await import(SCRIPT);
const { roomNote, rules } = await import(join(SCRIPTS, 'tameru.mjs'));
test('「できごと」がいっぱいになる前に知らせる', () => {
  assert.equal(roomNote(799), '');
  assert.match(roomNote(800), /800行.*別の表へ移して/);
});
function setup(t, change = () => {}, { sample = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tameru-')), home = join(dir, 'home'), cwd = join(dir, 'cwd');
  t.after(() => { chmodSync(home, 0o700); chmodSync(cwd, 0o700); rmSync(dir, { recursive: true, force: true }); });
  mkdirSync(home); mkdirSync(cwd);
  const b = sampleBook({ sample });
  change(b);
  const file = join(dir, 'book.json'), save = (x) => writeFileSync(file, JSON.stringify(x)); save(b);
  writeFileSync(join(dir, 'gwscli.mjs'), FAKE);
  writeFileSync(join(home, 'sheets.json'), JSON.stringify({ settings: 'A', work: 'B' }));
  const run = (args, q) => start(args, { input: q && JSON.stringify(q), cwd, env: { BUPPAN_HOME: home, BUPPAN_GWSCLI: join(dir, 'gwscli.mjs'), FAKE_BOOK: file } });
  const book = () => JSON.parse(readFileSync(file, 'utf8')), who = (q) => ({ 言った人: '担当A', ...q });
  return { dir, home, cwd, run, book, save, calc: (q) => run(['calc', '--in', '-'], q),
    log: (q) => run(['log', '--in', '-'], Array.isArray(q) ? q.map(who) : who(q)),
    n: (s) => book().B[s].slice(2).length, box: () => (existsSync(join(home, '控え')) ? readdirSync(join(home, '控え')).length : 0),
    // 「注文」に、人が手で1行書いた形
    byHand: (values) => { const b = book(), head = b.B.注文[1]; b.B.注文.push(head.map((h) => values[h] ?? '')); save(b); } };
}
const seen = () => ({ 番号: 'I004', '仕入れ値（税抜）': 14500, 在庫: 8, 調べた日時: now() });
const sold = { きっかけ: '売れた', 注文番号: 'S9', 商品の番号: 'I004', 売値: 20000 };
const ok = { きっかけ: '仕入れてよい', 注文番号: 'S9', '仕入れ直前の値段（税抜）': 10000, '仕入れ直前の在庫': 3, 仕入れてよいと答えた人: '担当A' };
const bought = { きっかけ: '仕入れた', 注文番号: 'S9', '実際の仕入れ値（税抜）': 10000 };
const checked = { きっかけ: '検品した', 注文番号: 'S9' };
const sent = { きっかけ: '発送した', 注文番号: 'S9', '送料と梱包（実際）': 1500 };
const paid = { きっかけ: '入金した', 注文番号: 'S9', '店の手数料（実際）': 1900, その他の費用: 0 };

describe('溜める仕組み', { concurrency: 4 }, () => {
test('基準の表は、道具が書ける欄だけを使う', () => {
  const all = rules(join(SCRIPTS, '../references/tameru.md'));
  assert.equal(all.length, 21); assert.equal(all[0].what, '値を見た');
  const extra = { 価格の記録: ['調べた日時', '仕入れ先のURL'], 提案: ['場面', '内容', '出どころ', '種類', '理由'], できごと: ['仮の番号'] };
  for (const r of all) {
    assert.ok(HEADS[r.to], r.what);
    for (const h of [...r.need, ...(r.date ? [r.date] : [])]) assert.ok([...HEADS[r.to], ...extra[r.to]].includes(h), `${r.what} ${h}`);
    if (r.what !== '訂正' && r.to === 'できごと') assert.ok(r.next, `${r.what} の次にすること`);
  }
});
test('見本の見出しは、道具が書く欄とそろう', () => {
  for (const [name, head] of Object.entries(HEADS)) {
    const got = tableText(readFileSync(join(SAMPLE, `${name}.tsv`), 'utf8'))[1];
    assert.deepEqual(got, head, name);
  }
});
test('calc だけで1行溜まり、同じ値をもう一度見ても増えない', async (t) => {
  const s = setup(t), q = seen(), a = await s.calc(q);
  assert.equal(a.status, 0, a.text); assert.match(a.text, /溜めた: I004/);
  await s.calc(q); assert.equal(s.n('価格の記録'), 1); assert.equal(s.box(), 0);
});
test('もしもの計算と見本は溜めない', async (t) => {
  const s = setup(t), { 調べた日時: _, ...q } = seen(); await s.calc(q); assert.equal(s.book().calls, undefined);
  const m = setup(t, undefined, { sample: true }), a = await m.calc(seen());
  assert.match(a.text, /見本のため/); assert.match((await m.log(sold)).text, /見本のため/); assert.equal(m.book().calls, undefined);
});
test('通信できなくても計算は終わる。次の status で1回だけ届く', async (t) => {
  const s = setup(t, (b) => { b.offline = true; }), a = await s.calc(seen());
  assert.equal(a.status, 0, a.text); assert.match(a.text, /控えた/); assert.equal(s.box(), 1);
  s.save({ ...s.book(), offline: false }); const st = await s.run(['status']); assert.equal(st.status, 0, st.text);
  await s.run(['status']); assert.equal(s.n('価格の記録'), 1); assert.equal(s.box(), 0);
});
test('書けたのに返事が切れても二重にならない', async (t) => {
  const s = setup(t, (b) => { b.cut = true; }); await s.log(sold); assert.equal(s.n('できごと'), 1); assert.equal(s.box(), 1);
  s.save({ ...s.book(), cut: false }); await s.run(['status']); assert.equal(s.n('できごと'), 1); assert.equal(s.box(), 0);
});
test('ホームに書けなければ作業フォルダ、そこもだめなら貼る行を出す', { skip: process.platform === 'win32' }, async (t) => {
  const s = setup(t, (b) => { b.offline = true; }); chmodSync(s.home, 0o500);
  await s.log(sold); assert.equal(readdirSync(join(s.cwd, 'buppan-控え')).length, 1);
  const z = setup(t, (b) => { b.offline = true; }); chmodSync(z.home, 0o500); chmodSync(z.cwd, 0o500);
  const a = await z.log(sold); assert.equal(a.status, 0, a.text); assert.match(a.text, /どこにも控えられない/); assert.match(a.text, /R\d+\w+\t.*\tS9\t/);
});
test('売れてから入金まで、「注文」を直さずに今の姿と残った金額が出る', async (t) => {
  const s = setup(t), a = await s.log([sold, ok]); assert.equal(a.status, 0, a.text); assert.match(a.text, /次にすること/);
  assert.match((await s.run(['status'])).text, /S9 買えたか/);
  await s.log(bought); await s.log(bought); assert.equal(s.n('できごと'), 3); assert.equal(s.n('注文'), 0);
  const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text); assert.match(r.text, /入金がまだの仕入れ（税抜、1件）: 10000円/);
  const b = await s.log([checked, sent, paid]); assert.equal(b.status, 0, b.text);
  // 20000 − 1900 − 11000 − 1500 = 5600。消費税は 5600 ÷ 11
  assert.match(b.text, /実際に残った金額: 5090円/); assert.doesNotMatch(b.text, /まだ聞けていない/);
  const c = await s.run(['read', '注文']); assert.match(c.text, /状態: 完了/); assert.match(c.text, /入金がまだの仕入れ（税抜、0件）: 0円/);
  assert.doesNotMatch((await s.run(['status'])).text, /聞くこと/);
});
test('足りない値は聞く。後で聞けた値だけを足せて、状態は戻らない', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought, checked]);
  const { '送料と梱包（実際）': _, ...early } = sent; assert.match((await s.log(early)).text, /まだ聞けていない: 送料と梱包（実際）/);
  await s.log(paid); const a = await s.log(sent); assert.equal(a.status, 0, a.text);
  const r = await s.run(['read', '注文']); assert.match(r.text, /状態: 完了/); assert.match(r.text, /送料と梱包（実際）: 1500/);
});
test('表と記録が違えば合計を出さない。訂正しても、表の欄が違うままなら止まり続ける', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought]); s.byHand({ 注文番号: 'S9', '実際の仕入れ値（税抜）': 12000 });
  const a = await s.run(['read', '注文']); assert.equal(a.status, 4); assert.match(a.text, /表 12000、記録 10000/); assert.doesNotMatch(a.text, /K08 の上限/);
  const fix = (v) => ({ きっかけ: '訂正', 注文番号: 'S9', '実際の仕入れ値（税抜）': v, 理由: '領収書を見た' });
  await s.log(fix(11000)); assert.equal((await s.run(['read', '注文'])).status, 4);
  await s.log(fix(12000)); await s.log(fix(12000)); assert.equal(s.n('できごと'), 5);
  const c = await s.run(['read', '注文']); assert.equal(c.status, 0, c.text); assert.match(c.text, /12000円/);
});
test('2人が違う値を入れたら止まり、訂正で終わる', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought]);
  assert.equal((await s.log({ ...bought, '実際の仕入れ値（税抜）': 9000 })).status, 4);
  const b = s.book(), row = [...b.B.できごと.at(-1)]; row[0] = 'R9999999999999ab'; row[HEADS.できごと.indexOf('実際の仕入れ値（税抜）')] = 9000; b.B.できごと.push(row); s.save(b);
  const a = await s.run(['read', '注文']); assert.equal(a.status, 4); assert.match(a.text, /先の記録 10000、後の記録 9000/);
  const c = s.book(); c.B.できごと.at(-1)[0] = 'R0000000000001ab'; s.save(c); // 起きた順に並べ直しても、違いは隠さない
  assert.equal((await s.run(['read', '注文'])).status, 4);
  await s.log({ きっかけ: '訂正', 注文番号: 'S9', '実際の仕入れ値（税抜）': 9000, 理由: '領収書を見た' });
  assert.equal((await s.run(['read', '注文'])).status, 0);
});
test('人が表で先へ進めた注文は、古い記録で戻さない', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought]); s.byHand({ 注文番号: 'S9', 状態: '発送した', 発送した日: now().slice(0, 10) });
  const a = await s.run(['read', '注文']); assert.equal(a.status, 0, a.text); assert.match(a.text, /状態: 発送した/);
});
test('買い直すと、前の仕入れを立て替えに残して、やり直せる', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought]);
  await s.log({ きっかけ: '仕入れできない', 注文番号: 'S9', 理由: '違う物が届いた' });
  const a = await s.log({ きっかけ: '買い直す', 注文番号: 'S9', 仕入れ先のURL: 'https://example.com/b/1', 理由: '別の店にある' }); assert.equal(a.status, 0, a.text);
  const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text);
  assert.match(r.text, /注文番号: S9 .*状態: 仕入れ前/); assert.match(r.text, /注文番号: S9前 .*状態: 返金した/); assert.match(r.text, /入金がまだの仕入れ（税抜、1件）: 10000円/);
  const b = await s.log([{ ...ok, '仕入れ直前の値段（税抜）': 11000 }, { ...bought, '実際の仕入れ値（税抜）': 11000 }]); assert.equal(b.status, 0, b.text);
  assert.match((await s.run(['read', '注文'])).text, /入金がまだの仕入れ（税抜、2件）: 21000円/);
});
test('返事の無い承認、値の違う上書き、未来の日、数でない値、連絡先、勝手な状態は溜めない', async (t) => {
  const s = setup(t); await s.log(sold); const { 仕入れてよいと答えた人: _, ...q } = ok;
  for (const [x, status] of [[q, 4], [{ ...sold, 売値: 21000 }, 4], [{ ...bought, 仕入れた日: '2999-01-01' }, 4], [{ ...bought, '実際の仕入れ値（税抜）': '1万くらい' }, 4],
    [{ ...sold, 注文番号: 'S8', 理由: 'a@example.invalid' }, 2], [{ ...checked, 状態: '完了' }, 4], [{ ...checked, 住所: '東京' }, 4], [{ ...checked, 注文番号: 'S7' }, 4], [{ きっかけ: 'なにか' }, 4]]) {
    const a = await s.log(x); assert.equal(a.status, status, a.text); assert.doesNotMatch(a.text, /example\.invalid/);
  }
  assert.equal((await s.run(['log', '--in', '-'], checked)).status, 4); // 言った人が無い
  assert.equal(s.n('できごと'), 1);
});
test('店で動かした商品を溜め、「商品」が古いままなら知らせる', async (t) => {
  const s = setup(t), a = await s.log({ きっかけ: '止めた', 商品の番号: 'I004', 理由: '在庫切れ' }); assert.equal(a.status, 0, a.text);
  await s.log({ きっかけ: '止めた', 商品の番号: 'I004', 理由: '在庫切れ' }); assert.equal(s.n('できごと'), 1);
  assert.match((await s.run(['status'])).text, /「商品」の状態を直す: I004 .+ → 停止/);
  const b = s.book(), row = b.B.商品.find((r) => r[0] === 'I004'); row[22] = '停止'; s.save(b);
  assert.doesNotMatch((await s.run(['status'])).text, /「商品」の状態を直す/);
});
test('気づきは返事待ちに1回だけ。設定の表には書かない', async (t) => {
  const s = setup(t), q = { きっかけ: '気づき', 場面: '探す', 内容: '箱が大きいと送料が上がる', 出どころ: 'AIの推測' };
  await s.log(q); await s.log(q); assert.equal(s.n('提案'), 1); assert.match(s.book().B.提案.at(-1).join('|'), /AIの推測.*返事待ち/);
  assert.ok(s.book().calls.every((c) => c.startsWith('B/'))); assert.match((await s.run(['status'])).text, /AIの推測: 1件/);
});
test('要望も返事待ちに入る。同じ物は増えない', async (t) => {
  const s = setup(t), q = { きっかけ: '要望', 種類: 'プラグインを直したい', 内容: '3件まとめて止めたい', 理由: '1件ずつだと時間がかかる' };
  assert.equal((await s.log(q)).status, 0); await s.log(q); assert.equal(s.n('提案'), 1); assert.match(s.book().B.提案.at(-1).join('|'), /担当A\|プラグインを直したい\|3件まとめて止めたい.*返事待ち/);
  const { 理由: _, ...bare } = q; assert.equal((await s.log(bare)).status, 4);
});
test('「仕入れてよい」は取り下げられ、立て替えの合計から外れる', async (t) => {
  const s = setup(t); await s.log([sold, ok]); assert.match((await s.run(['read', '注文'])).text, /入金がまだの仕入れ（税抜、1件）: 10000円/);
  assert.equal((await s.log({ ...ok, 仕入れてよいと答えた人: '取り下げ' })).status, 4);
  const a = await s.log({ きっかけ: '訂正', 注文番号: 'S9', 仕入れてよいと答えた人: '取り下げ', 理由: '上限を超えた' }); assert.equal(a.status, 0, a.text);
  assert.match((await s.run(['read', '注文'])).text, /入金がまだの仕入れ（税抜、0件）: 0円/); assert.match((await s.run(['status'])).text, /S9 仕入れてよいか/);
  await s.log(ok); assert.match((await s.run(['status'])).text, /S9 買えたか/);
});
test('売り切れは、値段を聞いていなくても「読めた」と残り、続いても読めない扱いにしない', async (t) => {
  const s = setup(t);
  for (const min of [30, 20, 10]) await s.calc({ 番号: 'I004', '仕入れ値（税抜）': null, 在庫: 0, 調べた日時: now(new Date(Date.now() - min * 60000)) });
  const rows = s.book().B.価格の記録.slice(2);
  assert.deepEqual(rows.map((r) => [r[2], String(r[3]), r[4]]), Array(3).fill(['', '0', 'はい']));
  assert.equal(s.n('提案'), 0);
});
test('続けて読めない、返金、高い送料、赤字は、道具が返事待ちに足す', async (t) => {
  const s = setup(t), miss = (min) => ({ 番号: 'I004', '仕入れ値（税抜）': null, 在庫: null, 調べた日時: now(new Date(Date.now() - min * 60000)) });
  await s.calc(miss(20)); assert.equal(s.n('提案'), 0); await s.calc(miss(10)); await s.calc(miss(5)); assert.equal(s.n('提案'), 1);
  await s.log([sold, ok, bought, checked, { ...sent, '送料と梱包（実際）': 9000 }, paid]);
  const said = s.book().B.提案.slice(2).map((r) => r.join('|')); assert.equal(said.length, 3, said.join('\n'));
  assert.match(said[1], /送料が見込みを超えた.*9000円/); assert.match(said[2], /0円を下回った/);
  await s.log({ きっかけ: '返金した', 注文番号: 'S9', 返金した金額: 20000, 理由: '壊れていた' }); assert.match(s.book().B.提案.at(-1).join('|'), /【返金】.*壊れていた/);
});
test('貼って使う人は控えに入り、貼り直すと控えから外れる', async (t) => {
  const s = setup(t), from = join(s.dir, 'hand'), b = s.book(); mkdirSync(from);
  for (const x of [b.A, b.B]) for (const [k, v] of Object.entries(x)) writeFileSync(join(from, `${k}.tsv`), v.map((r) => r.join('\t')).join('\n'));
  const a = await s.run(['log', '--in', '-', '--from', from], { 言った人: '担当A', ...sold }); assert.match(a.text, /控えた/, a.text);
  const line = (await s.run(['log', '--rest', '--from', from])).text.split('\n').find((l) => /^R\d/.test(l));
  assert.match((await s.run(['read', '注文', '--from', from])).text, /S9/);
  writeFileSync(join(from, 'できごと.tsv'), [...b.B.できごと.map((r) => r.join('\t')), line].join('\n'));
  assert.match((await s.run(['log', '--rest', '--from', from])).text, /届いていない記録は無い/); assert.equal(s.book().calls, undefined);
});
test('途中に空き行がある表と、シートが無い表には書かず、控える', async (t) => {
  const s = setup(t, (b) => { b.B.できごと.push(HEADS.できごと.map(() => ''), ['R1', ...HEADS.できごと.slice(1).map(() => 'x')]); });
  assert.match((await s.log(sold)).text, /空き行/); assert.equal(s.book().calls, undefined); assert.equal(s.box(), 1);
  const z = setup(t, (b) => { delete b.B.できごと; }); assert.match((await z.log(sold)).text, /控えた/); assert.equal(z.box(), 1);
  assert.match((await z.run(['read', '注文'])).text, /S9/); // 控えの分も重ねて見せる
});
test('買い直した後、前の仕入れのお金が戻ったら、立て替えから外せる', async (t) => {
  const s = setup(t), again = { きっかけ: '買い直す', 注文番号: 'S9', 仕入れ先のURL: 'https://example.com/b/1', 理由: '別の店にある' };
  await s.log([sold, ok, bought, { きっかけ: '仕入れできない', 注文番号: 'S9', 理由: '違う物が届いた' }, again]);
  const n = s.n('できごと'); assert.match((await s.log(again)).text, /もう溜めてある/); assert.equal(s.n('できごと'), n); // 言い直しは増やさない
  assert.match((await s.run(['status'])).text, /S9前 仕入れ先からお金が戻ったか/);
  const a = await s.log({ きっかけ: '訂正', 注文番号: 'S9前', '実際の仕入れ値（税抜）': 0, 入金した日: now().slice(0, 10), 理由: '仕入れ先から全額戻った' }); assert.equal(a.status, 0, a.text);
  const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text); assert.match(r.text, /入金がまだの仕入れ（税抜、0件）: 0円/); assert.match(r.text, /注文番号: S9 .*状態: 仕入れ前/);
  assert.doesNotMatch((await s.run(['status'])).text, /S9前/);
});
test('間違えて溜めた事は「消す」で無かったことにでき、状態も戻る', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought, checked]);
  const a = await s.log({ きっかけ: '訂正', 注文番号: 'S9', 検品した日: '消す', 理由: '別の注文だった' }); assert.equal(a.status, 0, a.text);
  assert.match((await s.run(['read', '注文'])).text, /状態: 仕入れた/); assert.match((await s.run(['status'])).text, /S9 検品したか/);
  await s.log(checked); assert.match((await s.run(['read', '注文'])).text, /状態: 検品した/);
});
test('表を読めない間の話も控え、読めたら言われた順に溜める。間違いは返事待ちに出す', async (t) => {
  const s = setup(t, (b) => { b.dark = true; }), a = await s.log([sold, ok, { ...bought, 注文番号: 'S7' }]);
  assert.equal(a.status, 0, a.text); assert.match(a.text, /届くまで買わない/); assert.equal(s.box(), 3);
  await s.log(sold); assert.equal(s.box(), 3); assert.notEqual((await s.run(['read', '注文'])).status, 0);
  s.save({ ...s.book(), dark: false }); const st = await s.run(['status']); assert.equal(st.status, 0, st.text); assert.match(st.text, /S9 買えたか/);
  assert.equal(s.n('できごと'), 2); assert.equal(s.box(), 0); assert.match(s.book().B.提案.at(-1).join('|'), /【控え】.*仕入れた.*S7/);
});
test('使う表が決まる前の話も控え、見本では消さず、つながったら本物の表に入る', async (t) => {
  const s = setup(t), link = readFileSync(join(s.home, 'sheets.json'), 'utf8'), from = join(s.dir, 'hand'); rmSync(join(s.home, 'sheets.json')); mkdirSync(from);
  const a = await s.log(sold); assert.equal(a.status, 0, a.text); assert.match(a.text, /控えた[\s\S]*使う表がまだ決まっていません[\s\S]*次にすること: [\s\S]*make --shop/); assert.equal(s.box(), 1);
  const r = await s.run(['read', '注文', '--from', SAMPLE]); assert.equal(r.status, 0, r.text); assert.doesNotMatch(r.text, /S9/); assert.equal(s.box(), 1);
  const b = s.book(); for (const x of [b.A, b.B]) for (const [k, v] of Object.entries(x)) writeFileSync(join(from, `${k}.tsv`), v.map((l) => l.join('\t')).join('\n'));
  const p = setup(t); rmSync(join(p.home, 'sheets.json')); await p.log(sold); assert.match((await p.run(['log', '--rest', '--from', from])).text, /「できごと」の次の行[\s\S]*S9/); // 貼り付けで進めることに決めた人
  writeFileSync(join(s.home, 'sheets.json'), link); const st = await s.run(['status']); assert.equal(st.status, 0, st.text);
  assert.equal(s.n('できごと'), 1); assert.equal(s.box(), 0);
});
test('控えは、つないだその場と、溜める表を読むだけのときにも送られる', async (t) => {
  const s = setup(t), file = join(s.home, 'sheets.json'), link = readFileSync(file, 'utf8'); rmSync(file); await s.log(sold); writeFileSync(file, link);
  const r = await s.run(['read', 'できごと']); assert.equal(r.status, 0, r.text); assert.match(r.text, /S9/); assert.equal(s.n('できごと'), 1); assert.equal(s.box(), 0);
  const p = setup(t); rmSync(join(p.home, 'sheets.json')); await p.log(sold);
  const [S, W] = ['S', 'W'].map((x) => x.repeat(40)); const b = p.book(); p.save({ ...b, [S]: b.A, [W]: b.B });
  const c = await p.run(['connect', S, W]); assert.equal(c.status, 0, c.text); assert.equal(p.book()[W].できごと.length, 3); assert.equal(p.box(), 0);
});
test('表が決まる前の控えは、別の店に入らず、同じフォルダで動かしても二重に出ない', async (t) => {
  const s = setup(t), b = s.book(), other = { きっかけ: '気づき', 言った人: '担当A', 場面: '検品', 内容: '納品書を抜く', 出どころ: '人が言った', 店の番号: 'SHOP-02' }; rmSync(join(s.home, 'sheets.json'));
  for (const x of [b.A, b.B]) for (const [k, v] of Object.entries(x)) writeFileSync(join(s.cwd, `${k}.tsv`), v.map((l) => l.join('\t')).join('\n'));
  assert.notEqual((await s.calc(seen())).status, 0); assert.equal(s.box(), 0); // 値の記録は行き先の店が決まらないので控えない
  await s.log([other, sold]); assert.equal(s.box(), 2);
  const r = await s.run(['log', '--rest', '--from', s.cwd]); assert.equal(r.text.split('\n').filter((l) => /^R\d/.test(l)).length, 1, r.text); assert.doesNotMatch(r.text, /納品書/); assert.equal(s.box(), 1);
  writeFileSync(join(s.home, 'sheets.json'), JSON.stringify({ settings: 'A', work: 'B', way: '貼り付け' })); assert.equal((await s.log(sold)).status, 3); assert.equal(s.box(), 1); // 貼り付けの人には --from を案内する
});
test('注文番号が無くても「売れた」は溜まり、分かったら1つの注文につながる', async (t) => {
  const s = setup(t), { 注文番号: _, ...bare } = sold, a = await s.log(bare); assert.equal(a.status, 0, a.text);
  const id = a.text.match(/仮\d{4}-[0-9a-f]{4}/)[0]; await s.log(bare); assert.equal(s.n('できごと'), 1);
  assert.match((await s.run(['status'])).text, new RegExp(`${id} の注文番号`));
  assert.equal((await s.log({ ...ok, 注文番号: id })).status, 0);
  const b = await s.log({ きっかけ: '番号が分かった', 注文番号: 'S9', 仮の番号: id }); assert.equal(b.status, 0, b.text);
  assert.match(s.book().B.できごと.at(-1).join('|'), /番号が分かった.*\|S9\|.*仕入れ前/); // 「進め方」の件数は、この状態で数える
  await s.log({ ...bought, 注文番号: id }); // 仮の番号で言われても、本当の番号に入る
  const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text); assert.match(r.text, /注文番号: S9 .*状態: 仕入れた/); assert.doesNotMatch(r.text, /注文番号: 仮/);
  assert.equal((await s.log({ きっかけ: '番号が分かった', 注文番号: 'S8', 仮の番号: '仮0101-ffff' })).status, 4);
});
test('まとめて渡した1件がだめでも、ほかは溜まる', async (t) => {
  const s = setup(t), a = await s.log([{ ...checked, 注文番号: 'S7' }, sold, { きっかけ: 'なにか' }, ok]);
  assert.equal(a.status, 4); assert.match(a.text, /2件は溜まっていない/); assert.match(a.text, /S7/); assert.equal(s.n('できごと'), 2);
});
test('税込らしい額と、見た日時や場所の分からない値は、黙って流さない', async (t) => {
  const s = setup(t); await s.log([sold, ok]); assert.match((await s.log({ ...bought, '実際の仕入れ値（税抜）': 11000 })).text, /税込の額ではないか/);
  const a = await s.calc({ ...seen(), 調べた日時: 'さっき' }); assert.match(a.text, /溜めていない: 調べた日時/); assert.equal(s.n('価格の記録'), 0);
  const z = setup(t); await z.log([sold, ok]); assert.doesNotMatch((await z.log(bought)).text, /税込/);
});
test('完了しても費用が空なら聞き続け、古い報告では戻さない', async (t) => {
  const s = setup(t), { '店の手数料（実際）': _, ...part } = paid; await s.log([sold, ok, bought, checked, sent, part]);
  assert.match((await s.run(['status'])).text, /S9 の店の手数料（実際）/);
  await s.log(paid); assert.doesNotMatch((await s.run(['status'])).text, /聞くこと/);
  const a = await s.log({ きっかけ: '仕入れできない', 注文番号: 'S9', 理由: '売り切れ' }); assert.match(a.text, /状態は変えない/); assert.match((await s.run(['read', '注文'])).text, /状態: 完了/);
});
test('同じ事でも、別の注文で起きたら返事待ちに足す', async (t) => {
  const s = setup(t), back = (id) => ({ きっかけ: '返金した', 注文番号: id, 返金した金額: 20000, 理由: '壊れていた' });
  await s.log([sold, { ...sold, 注文番号: 'S8' }, back('S9'), back('S8'), back('S9')]); assert.equal(s.n('提案'), 2);
});
test('入金の後に返金したら、仕入れ先から戻るまで立て替えに数え直す', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought, checked, sent, paid]); assert.match((await s.run(['read', '注文'])).text, /、0件）: 0円/);
  await s.log({ きっかけ: '返金した', 注文番号: 'S9', 返金した金額: 20000, 理由: '壊れていた' });
  const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text); assert.match(r.text, /入金がまだの仕入れ（税抜、1件）: 10000円/);
});
test('「仕入れてよい」は、表に届き、ほかの人と重ならないときだけ進める', async (t) => {
  const s = setup(t); await s.log(sold); s.save({ ...s.book(), offline: true });
  const a = await s.log(ok); assert.equal(a.status, 0, a.text); assert.match(a.text, /まだ買わない/); assert.doesNotMatch(a.text, /次にすること/);
  s.save({ ...s.book(), offline: false }); await s.run(['status']); assert.equal(s.n('できごと'), 2);
  const b = await s.log({ ...ok, 仕入れてよいと答えた人: '担当B' }); assert.equal(b.status, 4); assert.match(b.text, /もう 担当A が/);
  const c = s.book(), row = [...c.B.できごと.at(-1)], at = (h) => HEADS.できごと.indexOf(h); // 2人が同時に溜めた形
  row[0] = 'R9999999999999ab'; row[at('仕入れてよいと答えた人')] = '担当B'; row[at('仕入れ直前の値段（税抜）')] = 9500; c.B.できごと.push(row); s.save(c);
  const d = await s.run(['read', '注文']); assert.equal(d.status, 4); assert.match(d.text, /担当A は 10000、担当B は 9500/);
});
test('2人が少し違う時刻に「売れた」を溜めても、食い違いにしない', async (t) => {
  const s = setup(t); await s.log(sold); const b = s.book(), row = [...b.B.できごと.at(-1)];
  row[0] = 'R9999999999999ab'; row[HEADS.できごと.indexOf('売れた日時')] = '2027-01-01 00:01'; b.B.できごと.push(row); s.save(b);
  const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text); assert.match(r.text, /S9/);
});
test('店で動かした事の間違いは、商品の番号で直せる', async (t) => {
  const s = setup(t); await s.log({ きっかけ: '止めた', 商品の番号: 'I004', 理由: '在庫切れ' });
  const fix = { きっかけ: '訂正', 商品の番号: 'I004', 状態: '公開中', 理由: '別の商品だった' }, a = await s.log(fix); assert.equal(a.status, 0, a.text);
  assert.doesNotMatch((await s.run(['status'])).text, /I004 .+ → 停止/); assert.equal((await s.log({ ...fix, 状態: '仕入れた' })).status, 4);
});
test('住所と鍵は、表にも控えにも入れない。電話に似た注文番号は通す', async (t) => {
  const s = setup(t, (b) => { b.offline = true; }), q = (内容) => ({ きっかけ: '気づき', 場面: '発送', 内容, 出どころ: '人が言った' });
  for (const x of ['東京都港区芝1-2-3に送ったら戻った', '〒105-0014 が違った', 'パスワードは abcd1234', 'キーは sk' + '-abcdefghijklmnopqrst']) {
    const a = await s.log(q(x)); assert.equal(a.status, 2, a.text); assert.doesNotMatch(a.text, /芝1|abcd|105-/);
  }
  assert.equal(s.box(), 0); await s.log(q('大阪市の倉庫は3日で届く')); assert.equal(s.box(), 1);
  s.save({ ...s.book(), offline: false }); assert.equal((await s.log({ ...sold, 注文番号: '09012345678' })).status, 0);
});
test('聞くことは、仕入れ前の注文から出し、残りは番号だけ出す', async (t) => {
  const s = setup(t), id = (q, n) => ({ ...q, 注文番号: n });
  await s.log([id(sold, 'S1'), id(ok, 'S1'), id(bought, 'S1'), id(sold, 'S2'), id(sold, 'S3'), id(sold, 'S4')]);
  assert.match((await s.run(['status'])).text, /聞くこと（全4件）: S2 仕入れてよいか \/ S3 仕入れてよいか \/ S4 仕入れてよいか　ほか: S1/);
});
test('列が欠けた「できごと」には足さず、理由を出す', async (t) => {
  const s = setup(t, (b) => { b.B.できごと[1].pop(); }), a = await s.log(sold); assert.match(a.text, /列が無い: 理由/); assert.equal(s.box(), 1); assert.equal(s.book().calls, undefined);
});
test('列が欠けた「提案」と「価格の記録」にも足さず、足す列を伝える', async (t) => {
  const s = setup(t, (b) => { b.B.提案[1] = b.B.提案[1].slice(0, 4); b.B.価格の記録[1] = b.B.価格の記録[1].slice(0, 5); });
  await s.log({ きっかけ: '気づき', 場面: '検品', 内容: '角を見る', 出どころ: '人が言った', 理由: 'S9' }); await s.calc(seen());
  assert.equal(s.book().calls, undefined); assert.equal(s.box(), 2);
  const r = await s.run(['log', '--rest']); assert.match(r.text, /「提案」.*見出し 理由、状態 を足して/); assert.match(r.text, /「価格の記録」.*取った場所/); assert.doesNotMatch(r.text, /角を見る/);
  const b = s.book(); for (const n of ['提案', '価格の記録']) b.B[n][1] = [...HEADS[n]]; s.save(b);
  await s.run(['status']); assert.equal(s.box(), 0); assert.match(s.book().B.提案.at(-1).join('|'), /角を見る\|S9\|返事待ち/);
});
const today = () => now().slice(0, 10), fix = (q) => ({ きっかけ: '訂正', 注文番号: 'S9', 理由: '言い間違い', ...q });
const again = { きっかけ: '買い直す', 注文番号: 'S9', 仕入れ先のURL: 'https://example.com/b/1', 理由: '別の店にある' };
const refund = { きっかけ: '返金した', 注文番号: 'S9', 返金した金額: 20000, 理由: '壊れていた' };
test('いくらで買ったか聞けていないまま買い直しても、前の仕入れが消えない', async (t) => {
  const s = setup(t), { '実際の仕入れ値（税抜）': _, ...unknown } = bought; await s.log([sold, ok, unknown, again]);
  assert.match((await s.run(['read', '注文'])).text, /入金がまだの仕入れ（税抜、1件）: 分からない/);
  assert.match((await s.run(['status'])).text, /S9前 の実際の仕入れ値（税抜）/);
  await s.log(fix({ 注文番号: 'S9前', '実際の仕入れ値（税抜）': 9000 }));
  assert.match((await s.run(['read', '注文'])).text, /入金がまだの仕入れ（税抜、1件）: 9000円/);
});
test('返金の後に前の入金をもう一度言っても、立て替えから消えない。片付いたら終わりになる', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought, checked, sent, paid, refund]);
  const a = await s.log({ ...paid, 入金した日: today() }); assert.equal(a.status, 0, a.text); assert.match(a.text, /返金した後なので/);
  const b = s.book(), row = HEADS.できごと.map((h) => ({ 記録の番号: 'R9999999999999ab', きっかけ: '入金した', 言った人: '担当B', 店の番号: 'SHOP-01', 注文番号: 'S9', 状態: '完了', 入金した日: today() })[h] ?? '');
  b.B.できごと.push(row); s.save(b); // 返金を知らない人が、同時に溜めた形
  assert.match((await s.run(['read', '注文'])).text, /入金がまだの仕入れ（税抜、1件）: 10000円/);
  b.B.できごと.pop(); s.save(b);
  await s.log(fix({ 入金した日: today(), 理由: '損と決めた' })); assert.equal(s.book().B.できごと.at(-1)[HEADS.できごと.indexOf('状態')], '完了');
  assert.match((await s.run(['read', '注文'])).text, /入金がまだの仕入れ（税抜、0件）: 0円/); assert.doesNotMatch((await s.run(['status'])).text, /S9/);
});
test('仕入れ先からお金が戻っても、今日の仕入れの枠は増えない。言い間違いなら直る', async (t) => {
  const s = setup(t), cost = (n) => fix({ '実際の仕入れ値（税抜）': n }); await s.log([sold, ok, { ...bought, '実際の仕入れ値（税抜）': 15000 }, cost(12000)]);
  assert.match((await s.run(['read', '注文'])).text, /今日の仕入れ（税抜）: 12000円/);
  await s.log([refund, cost(0)]); assert.match((await s.run(['read', '注文'])).text, /今日の仕入れ（税抜）: 12000円/);
  const z = setup(t); await z.log([sold, ok, { ...bought, '実際の仕入れ値（税抜）': 12000 }, again, fix({ 注文番号: 'S9前', '実際の仕入れ値（税抜）': 0 })]);
  assert.match((await z.run(['read', '注文'])).text, /今日の仕入れ（税抜）: 12000円/);
});
test('2人が同じ値段で「仕入れてよい」と答えても止まる', async (t) => {
  const s = setup(t); await s.log([sold, ok]); const b = s.book(), row = [...b.B.できごと.at(-1)];
  row[0] = 'R9999999999999ab'; row[HEADS.できごと.indexOf('仕入れてよいと答えた人')] = '担当B'; b.B.できごと.push(row); s.save(b);
  assert.equal((await s.run(['read', '注文'])).status, 4);
  await s.log(fix({ 仕入れてよいと答えた人: '担当B', 理由: '担当Bが買う' })); const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text);
});
test('「提案」だけ読めなくても、道具が見つけた気づきは控えに残る', async (t) => {
  const s = setup(t, (b) => { b.broken = '提案'; }); await s.log([sold, ok, bought, checked, { ...sent, '送料と梱包（実際）': 9000 }]); assert.equal(s.box(), 1);
  s.save({ ...s.book(), broken: '' }); await s.run(['status']); assert.equal(s.box(), 0); assert.match(s.book().B.提案.at(-1).join('|'), /【発送】/);
});
test('番号の分からない「買えた」も、返事待ちに残して聞く', async (t) => {
  const s = setup(t), { 注文番号: _, ...q } = bought, a = await s.log(q); assert.equal(a.status, 4); assert.match(a.text, /番号を聞く/);
  await s.log(q); assert.equal(s.n('提案'), setup(t).n('提案') + 1); assert.match(s.book().B.提案.at(-1).join('|'), /【控え】「仕入れた」.*10000/);
});
test('URLの無い別の商品は、同じ店と値段でも別に溜まる', async (t) => {
  const s = setup(t), q = { 仕入れ先: '架空店', '仕入れ値（税抜）': 8000, 在庫: 2, 調べた日時: now() };
  await s.calc({ ...q, 商品名: '白い置き時計' }); await s.calc({ ...q, 商品名: '黒い置き時計' }); await s.calc({ ...q, 商品名: '黒い置き時計' }); assert.equal(s.n('価格の記録'), 2);
});
test('AIの推測と同じ事を人が言ったら足す。逆と、同じ人の話は足さない', async (t) => {
  const s = setup(t), q = { きっかけ: '気づき', 場面: '検品', 内容: '角を見る', 出どころ: '人が言った', 理由: 'S9' }, n = s.n('提案');
  await s.log({ ...q, 出どころ: 'AIの推測' }); await s.log(q); await s.log(q); await s.log({ ...q, 出どころ: 'AIの推測' }); assert.equal(s.n('提案'), n + 2);
});
test('「届いた」は1回だけ溜まり、検品したことにはしない', async (t) => {
  const s = setup(t), got = { きっかけ: '届いた', 注文番号: 'S9' }; await s.log([sold, ok, bought]); const n = s.n('できごと');
  assert.match((await s.log(got)).text, /溜めた/); assert.match((await s.log(got)).text, /もう溜めてある/); assert.equal(s.n('できごと'), n + 1); assert.match((await s.run(['status'])).text, /S9 検品したか/);
});
test('商品も番号も分からない「売れた」は、日時を付けなければ増えない。先に商品と売値を聞く', async (t) => {
  const s = setup(t); await s.log({ きっかけ: '売れた' }); assert.match((await s.log({ きっかけ: '売れた' })).text, /同じ話とみた/); assert.equal(s.n('できごと'), 1);
  await s.log({ きっかけ: '売れた', 注文番号: 'S8' }); assert.match((await s.run(['status'])).text, /S8 の商品の番号・売値/);
});
test('県名の無い住所と、日本語の合言葉も止める。言い回しだけなら通す', async (t) => {
  const s = setup(t), q = (内容) => ({ きっかけ: '気づき', 場面: '発送', 内容, 出どころ: '人が言った' });
  for (const x of ['架空町1丁目2番3号には届かない', 'みどり市架空町1-2-3で戻った', 'パスワードはひらけごま']) assert.equal((await s.log(q(x))).status, 2, x);
  for (const x of ['パスワードは書かないように頼む', '市販の箱は30-40cmが使いやすい', '3-4日で届く店を先に見る']) { const a = await s.log(q(x)); assert.equal(a.status, 0, a.text); }
});
test('金額を直したら、前の額で作った気づきがあると知らせる', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought, checked, { ...sent, '送料と梱包（実際）': 9000 }]);
  assert.match((await s.log(fix({ '送料と梱包（実際）': 900 }))).text, /直す前の額が残っている.*【発送】/);
});
test('値段だけ見えて在庫が見えない日が続いても、「続けて読めない」にしない', async (t) => {
  const s = setup(t), n = s.n('提案'); for (const d of ['01', '02', '03', '04']) await s.calc({ ...seen(), 在庫: null, 調べた日時: `2026-12-${d} 09:00` });
  assert.equal(s.n('価格の記録'), 4); assert.equal(s.n('提案'), n);
});
test('「商品」が読めなくても、まだ表に無い件数は出す', async (t) => {
  const s = setup(t, (b) => { b.offline = true; }); await s.log(sold); s.save({ ...s.book(), broken: '商品' }); assert.match((await s.run(['status'])).text, /まだ表に無い記録: 1件/);
});

test('「商品」が無ければ、訂正する前の残った金額を見せない', async (t) => {
  const z = setup(t);
  await z.log([sold, ok, bought, checked, sent, paid]);
  const row = (text) => text.match(/実際に残った金額: ([^\n]*)/)?.[1];
  assert.match(row((await z.run(['read', '注文'])).text), /5090/);
  await z.log({ きっかけ: '訂正', 注文番号: 'S9', その他の費用: 300, 理由: '聞き間違い' });
  assert.match(row((await z.run(['read', '注文'])).text), /4818/);
  const b = z.book(); delete b.B.商品; z.save(b);
  const r = await z.run(['read', '注文']);
  assert.match(r.text, /S9/); assert.doesNotMatch(r.text, /5090|4818/);
});
test('本当の番号を間違えてつないでも、直せば1つの注文に戻る。その番号の別の注文とも混ざらない', async (t) => {
  const s = setup(t), { 注文番号: _, ...bare } = sold, id = (await s.log(bare)).text.match(/仮\d{4}-[0-9a-f]{4}/)[0];
  await s.log([{ きっかけ: '番号が分かった', 注文番号: 'S0110', 仮の番号: id }, { ...ok, 注文番号: 'S0110' }, { ...bought, 注文番号: 'S0110' }]);
  assert.match((await s.log({ きっかけ: '番号が分かった', 注文番号: 'S0101', 仮の番号: id })).text, /「仮の番号」に S0110 を渡して直す/);
  const fix = { きっかけ: '番号が分かった', 注文番号: 'S0101', 仮の番号: 'S0110' }, a = await s.log(fix); assert.equal(a.status, 0, a.text);
  assert.match((await s.log(fix)).text, /もう溜めてある/);
  const r = await s.run(['read', '注文']); assert.equal(r.status, 0, r.text);
  assert.match(r.text, /注文番号: S0101 .*状態: 仕入れた/); assert.doesNotMatch(r.text, /注文番号: S0110/);
  assert.equal((await s.log({ ...sold, 注文番号: 'S0110', 売値: 30000 })).status, 0);
  const two = await s.run(['read', '注文']); assert.match(two.text, /注文番号: S0110 .*売値: 30000/); assert.match(two.text, /注文番号: S0101 .*売値: 20000/);
});
test('1人の返事を2人が溜めても、買うのは1人。取り下げれば代われる', async (t) => {
  const s = setup(t), by = { ...ok, 仕入れてよいと答えた人: '店主' }; await s.log([sold, by]);
  const b = await s.log({ ...by, 言った人: '担当B' }); assert.equal(b.status, 4, b.text); assert.match(b.text, /もう 担当A が/); assert.doesNotMatch(b.text, /人が買う/);
  assert.match((await s.log(by)).text, /もう溜めてある[^]*人が買う/); // 同じ人の言い直しは進める
  // 同時に足されて、溜める前には見えなかったとき
  const book = s.book(), head = book.B.できごと[1], row = [...book.B.できごと.at(-1)]; row[0] = 'R9999999999999ffffff'; row[head.indexOf('言った人')] = '担当B'; book.B.できごと.push(row); s.save(book);
  assert.match((await s.run(['read', '注文'])).text, /担当A と 担当B の2人が溜めた/);
  await s.save({ ...book, B: { ...book.B, できごと: book.B.できごと.slice(0, -1) } });
  await s.log({ きっかけ: '訂正', 注文番号: 'S9', 仕入れてよいと答えた人: '取り下げ', 理由: '担当Bに代わる' });
  assert.match((await s.log({ ...by, 言った人: '担当B' })).text, /人が買う/);
});
test('買った後や届いていない返事を言い直しても、買う案内を出さない', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought]);
  const a = await s.log(ok); assert.match(a.text, /もう「仕入れた」なので、買わない/); assert.doesNotMatch(a.text, /人が買う/);
  assert.match((await s.log({ ...bought, 言った人: '担当B' })).text, /別に買ったのなら二重/);
  const z = setup(t); await z.log(sold); z.save({ ...z.book(), offline: true }); await z.log(ok);
  const b = await z.log(ok); assert.match(b.text, /まだ買わない/); assert.doesNotMatch(b.text, /次にすること/);
});
test('税込を1.1で割った小数は、1円未満を四捨五入して溜める', async (t) => {
  const s = setup(t), a = await s.log([sold, ok, { ...bought, '実際の仕入れ値（税抜）': 6980 / 1.1 }]); assert.equal(a.status, 0, a.text);
  assert.match(s.book().B.できごと.at(-1).join('|'), /\|6345\|/);
  await s.calc({ ...seen(), '仕入れ値（税抜）': 6980 / 1.1 }); assert.equal(s.book().B.価格の記録.at(-1)[2], 6345);
  assert.equal((await s.log({ ...sent, '送料と梱包（実際）': 900.5 })).status, 4); // 税込のままの欄は、聞き違いとみる
});
test('同じ買い直しをもう一度言われても、仕入れた注文を仕入れ前に戻さない', async (t) => {
  const s = setup(t), again = { きっかけ: '買い直す', 注文番号: 'S9', 仕入れ先のURL: 'https://example.com/b/1', 理由: '違う物' };
  await s.log([sold, ok, bought, again, ok, bought]); const n = s.n('できごと');
  const a = await s.log({ ...again, 理由: '届いた物が違った' }); assert.equal(a.status, 0, a.text); assert.match(a.text, /もう溜めてある（今は「仕入れた」）/); assert.equal(s.n('できごと'), n);
  assert.doesNotMatch((await s.run(['read', '注文'])).text, /S9前2/);
  await s.log([{ きっかけ: '仕入れできない', 注文番号: 'S9', 理由: 'また違う物' }, again]);
  assert.match((await s.run(['read', '注文'])).text, /注文番号: S9前2 /);
});
test('「価格の記録」や「商品」が読めなくても、見た値は1行だけ残る', async (t) => {
  for (const broken of ['価格の記録', '商品']) {
    const s = setup(t, (b) => { b.broken = broken; }), q = seen(), a = await s.calc(q); assert.notEqual(a.status, 0); assert.equal(s.box() + s.n('価格の記録'), 1, a.text); // 書ける表なら、すぐ届く
    s.save({ ...s.book(), broken: '' }); const b = await s.calc(q); assert.equal(b.status, 0, b.text); await s.run(['status']);
    assert.equal(s.n('価格の記録'), 1); assert.equal(s.box(), 0);
  }
});
test('貼り付けのフォルダを別の店に使い回しても、前の店の控えを出さない', async (t) => {
  const s = setup(t), from = join(s.dir, 'hand'), b = s.book(); mkdirSync(from);
  const put = (shop) => { for (const x of [b.A, b.B]) for (const [k, v] of Object.entries(x)) writeFileSync(join(from, `${k}.tsv`), v.map((r) => r.join('\t')).join('\n').replaceAll('SHOP-01', shop)); };
  put('SHOP-01'); await s.run(['log', '--in', '-', '--from', from], [{ 言った人: '担当A', ...sold }, { きっかけ: '気づき', 言った人: '担当A', 場面: '検品', 内容: '納品書を抜く', 出どころ: '人が言った' }]);
  put('SHOP-02'); assert.match((await s.run(['log', '--rest', '--from', from])).text, /届いていない記録は無い/);
  put('SHOP-01'); assert.match((await s.run(['log', '--rest', '--from', from])).text, /納品書を抜く/);
});
test('空白やかっこで区切った電話と、+81 の電話も止める。日付と数の並びは通す', async (t) => {
  const s = setup(t), say = (内容) => s.log({ きっかけ: '気づき', 場面: '発送', 内容, 出どころ: '人が言った' });
  for (const x of ['連絡先は 090 1234 5678', '03(1234)5678 に電話', '電話 (03) 1234-5678', '国外から +81 90-1234-5678']) assert.equal((await say(x)).status, 2, x);
  for (const x of ['2027-01-05 1200 1300 の順に見る', '在庫0 1000 2000 の順に見る']) assert.equal((await say(x)).status, 0, x);
});
test('別の人の同じ気づきは別の行に残り、要望も返事待ちに数える', async (t) => {
  const s = setup(t), q = { きっかけ: '気づき', 場面: '検品', 内容: '箱を先に開ける', 出どころ: '人が言った', 理由: '1件だけ' };
  await s.log([q, q]); assert.equal(s.n('提案'), 1); await s.log({ ...q, 言った人: '担当B' }); assert.equal(s.n('提案'), 2);
  await s.log({ きっかけ: '要望', 種類: '使いにくい', 内容: '字が小さい', 理由: '読みにくい' });
  assert.match((await s.run(['status'])).text, /返事を待つ気づき: 2件、要望: 1件/);
});
test('商品ごとの送料の見込みと比べ、関係ない訂正では気づきの注意を出さない', async (t) => {
  const s = setup(t, (b) => { const g = b.B.商品, i = g[1].indexOf('送料と梱包'); g.find((r) => r[0] === 'I004')[i] = 3000; });
  assert.doesNotMatch((await s.log([sold, ok, bought, checked, { ...sent, '送料と梱包（実際）': 2900 }])).text, /送料が見込み/);
  const z = setup(t); await z.log([sold, ok, bought, checked, { ...sent, '送料と梱包（実際）': 2900 }]); assert.equal(z.n('提案'), 1);
  assert.doesNotMatch((await z.log({ きっかけ: '訂正', 注文番号: 'S9', '実際の仕入れ値（税抜）': 9900, 理由: '聞き間違い' })).text, /直す前の額/);
  assert.match((await z.log({ きっかけ: '訂正', 注文番号: 'S9', '送料と梱包（実際）': 900, 理由: '聞き間違い' })).text, /直す前の額/);
});
test('終わった注文に遅れて発送を足しても、入金を待つとは言わない', async (t) => {
  const s = setup(t); await s.log([sold, ok, bought, paid]);
  const a = await s.log([sent, checked, sent]); assert.equal(a.status, 0, a.text); assert.doesNotMatch(a.text, /入金を待つ|詰め替えて送る/);
});
test('承認した値段と払った額が違えば、高いほうで数えたと出す', async (t) => {
  const s = setup(t); await s.log([sold, ok, { ...bought, '実際の仕入れ値（税抜）': 9500 }]);
  assert.match((await s.run(['read', '注文'])).text, /高いほうで数えた（S9）[^]*今日の仕入れ（税抜）: 10000円/);
});
});
test('2人が同時に溜めたら、時計のずれに関わらず、表で上の行にある人だけが買う', async (t) => {
  const s = setup(t), by = { ...ok, 仕入れてよいと答えた人: '店主' }; await s.log([sold, by]);
  const book = s.book(), head = book.B.できごと[1], mine = book.B.できごと.at(-1);
  const other = (id) => { const row = [...mine]; row[0] = id; row[head.indexOf('言った人')] = '担当B'; return row; };
  const early = 'R0000000000001ffffff', rows = book.B.できごと.slice(0, -1);
  s.save({ ...book, B: { ...book.B, できごと: [...rows, mine, other(early)] } });
  const won = (await s.log(by)).text; assert.match(won, /買うのは 担当A だけ/); assert.match(won, /人が買う/);
  s.save({ ...book, B: { ...book.B, できごと: [...rows, other(early), mine] } });
  const lost = (await s.log(by)).text; assert.match(lost, /買わない。担当B が先に/); assert.doesNotMatch(lost, /人が買う/);
});
test('お客の名前と、〒や県名の無い住所を止める。店の言葉は止めない', async (t) => {
  const s = setup(t), say = (内容) => s.log({ きっかけ: '気づき', 場面: '返品', 内容, 理由: '見本', 出どころ: '人が言った' });
  const bad = ['山田様から返品', '購入者の山田さんが怒っていた', '宛名は山田太郎だった', '届け先は 150-0041 渋谷', '神南1-2-3に送った', '渋谷区神南1の2'];
  for (const x of bad) assert.match((await say(x)).text, /お客の名前らしい|住所らしい/, x);
  const good = ['お客様から返品', '仕様と違う', '皆様の声を見る', '担当の佐藤さんが直した', '型番 123-4567 の箱が小さい', '同様の傷が2件', '2026-12-31 に届いた'];
  for (const x of good) { const r = await say(x); assert.equal(r.status, 0, `${x}: ${r.text}`); }
});
test('status は、AIの推測を返事待ちと分け、記録がしばらく無ければ聞く', async (t) => {
  const s = setup(t), ago = (d) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 16).replace('T', ' ');
  const idea = (内容, 出どころ) => ({ きっかけ: '気づき', 場面: '検品', 内容, 理由: '見本', 出どころ });
  await s.log([sold, idea('箱が小さい', '人が言った'), idea('色が違うかもしれない', 'AIの推測'), idea('古い推測', 'AIの推測')]);
  const first = (await s.run(['status'])).text; assert.match(first, /返事を待つ気づき: 1件/); assert.match(first, /AIの推測: 2件/); assert.doesNotMatch(first, /記録が \d+日 無い/);
  const book = s.book(); book.B.提案.at(-1)[1] = ago(40); book.B.提案.at(-1)[0] = ago(40); for (const r of book.B.できごと.slice(2)) r[1] = ago(5); s.save(book);
  const later = (await s.run(['status'])).text; assert.match(later, /AIの推測: 1件/); assert.match(later, /記録が 5日 無い/);
});
