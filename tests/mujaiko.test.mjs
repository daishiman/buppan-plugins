// 無在庫販売と要望のスキル。手順の文が指す物が本当にあるかと、見本の表の列と金額が合っているかを見る
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { root } from '../scripts/harness.mjs';

const KIT = join(root, 'plugins/buppan-kit');
const SKILLS = join(KIT, 'skills');
const SAMPLE = join(KIT, 'assets/sample');
const SHEET = join(SKILLS, 'run-buppan-sheet/scripts/sheet.mjs');
const sheet = (args, input) => spawnSync(process.execPath, [SHEET, ...args], { encoding: 'utf8', input });
const load = (name) => readFileSync(join(SAMPLE, `${name}.tsv`), 'utf8').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
const table = (name) => { const [, head, ...rows] = load(name); return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]]))); };
const HINAGATA = join(KIT, 'assets/hinagata');
const docs = ['run-buppan-mujaiko', 'run-buppan-sheet', 'run-buppan-teian'].flatMap((s) => {
  const dir = join(SKILLS, s), refs = join(dir, 'references');
  return [join(dir, 'SKILL.md'), ...readdirSync(refs).filter((f) => f.endsWith('.md')).map((f) => join(refs, f))].map((file) => ({ file, dir, text: readFileSync(file, 'utf8') }));
});
const samples = readdirSync(SAMPLE).filter((f) => f.endsWith('.tsv')).map((f) => f.normalize('NFC').replace(/\.tsv$/, ''));

describe('手順の文', () => {
  test('指しているファイルがある', () => {
    for (const { file, dir, text } of docs) {
      for (const [, p] of text.matchAll(/`((?:\.\.\/|references\/|assets\/)[^`]*|[a-z]+\.md)`/g)) {
        const found = [join(dir, p), join(dirname(file), p)].some((f) => existsSync(f));
        assert.ok(found, `${file}: ${p}`);
      }
    }
  });
  test('頼みごと、基準の番号、読むシートは、本当にある物だけ', () => {
    const help = sheet(['help']).stdout;
    const ids = table('基準').map((r) => r.番号);
    for (const { file, text } of docs) {
      for (const [, act] of text.matchAll(/--do ([^\s`]+)/g)) assert.ok(help.includes(act), `${file}: ${act}`);
      for (const [k] of text.matchAll(/K\d\d/g)) assert.ok(ids.includes(k), `${file}: ${k}`);
      for (const [, name, other] of text.matchAll(/ read (\S+)(?: --table (\S+))?/g)) if (other) {
        const t = readdirSync(HINAGATA).map((f) => JSON.parse(readFileSync(join(HINAGATA, f), 'utf8'))).find((x) => x.name === other);
        assert.ok(t?.sheets.some((s) => s.name === name), `${file}: ${other} ${name}`);
      } else assert.notEqual(sheet(['read', name, '--stdin'], '').status, 2, `${file}: ${name}`);
    }
  });
  test('目次に、手順の紙が全部ある', () => {
    const refs = join(SKILLS, 'run-buppan-mujaiko/references');
    const listed = [...readFileSync(join(refs, 'resource-map.yaml'), 'utf8').matchAll(/- file: (\S+)/g)].map((m) => m[1]);
    assert.deepEqual(listed.sort(), readdirSync(refs).filter((f) => f.endsWith('.md')).sort());
  });
  test('人に直してもらう欄は、表の見出しにある', () => {
    const heads = [...load('商品')[1], ...load('注文')[1]];
    for (const h of ['承認した人', '承認した日時', '承認した売値', '売値の案（税込）', '説明文', '画像の置き場', '店の商品番号', '店で確かめた日時',
      '仕入れ直前の値段（税抜）', '仕入れ直前の在庫', '仕入れてよいと答えた人', '実際に残った金額']) {
      assert.ok(heads.includes(h), h);
      assert.ok(docs.some((d) => d.text.includes(h.replace(/（税込）$/, ''))), h);
    }
  });
  test('頼み方の例が、ほかのスキルと重ならない', () => {
    const seen = new Map();
    for (const s of readdirSync(SKILLS)) {
      const line = readFileSync(join(SKILLS, s, 'SKILL.md'), 'utf8').match(/^description: (.*)$/m)[1];
      for (const [, say] of line.matchAll(/「([^」]+)」/g)) { assert.ok(!seen.has(say), `${say}: ${seen.get(say)} と ${s}`); seen.set(say, s); }
    }
  });
});

// 消えると、赤字・売り越し・打ち間違いにつながる決まりだけを見る。言い回しは固定しない
describe('消えると事故になる決まり', () => {
  const part = (name, title) => {
    const text = readFileSync(join(SKILLS, 'run-buppan-mujaiko/references', name), 'utf8');
    const found = text.split(/^## /m).find((s) => s.split('\n')[0].includes(title));
    assert.ok(found, `${name}: ${title}`);
    return found;
  };
  const steps = (text) => text.split(/^(?=\d+\. )/m).slice(1);
  test('売れた後、買えない理由は「減っても買う」を選ぶより先に受ける', () => {
    const rows = part('sold.md', '仕入れる前に確かめる').split('\n').filter((l) => l.startsWith('|'));
    const buy = rows.findIndex((r) => r.includes('残る金額が減っても買う'));
    assert.notEqual(buy, -1);
    // 左は sheet.mjs が出す理由の言葉。道具の言葉が変わったときも気づけるようにする
    for (const why of ['組み合わせが禁止', '仕入れ値がK01〜K02の外', '最低注文額に届かない', '超えて動いた', '残る金額が0円未満']) {
      assert.ok(readFileSync(SHEET, 'utf8').includes(why), `sheet.mjs: ${why}`);
      const at = rows.findIndex((r) => r.split('|')[1].includes(why));
      assert.ok(at !== -1 && at < buy, why);
      assert.match(rows[at].split('|')[2], /買わない/, why);
    }
  });
  test('値段を変えるとき、売値の欄は店の画面で変えた後に直す', () => {
    const list = steps(part('watch.md', '値段を変える'));
    const done = list.findIndex((s) => s.includes('「変えた」'));
    assert.ok(done > list.findIndex((s) => s.includes('--do 値段を変える')));
    assert.match(list[done], /売値の案/);
    // calc は「売値の案」も直す欄として出すので、まだ直さないと書いていなければ先に直される
    assert.ok(list.slice(0, done).some((s) => /売値の案は[^。]*直さない/.test(s)));
  });
  test('在庫が読めないときは、回数を待たずに確かめるか止める', () => {
    const row = part('watch.md', '案を出す').split('\n').find((l) => /^\|[^|]*読めない/.test(l));
    assert.ok(row.indexOf('止める') !== -1 && row.indexOf('止める') < row.indexOf('K16'), row);
  });
  test('在庫を戻す前に今ある注文の分を見て、戻した後は店での状態に合わせる', () => {
    const list = steps(part('watch.md', '在庫を戻す'));
    const add = list.findIndex((s) => s.includes('--do 在庫を増やす'));
    assert.ok(list.slice(0, add).some((s) => s.includes('仕入れ前')));
    assert.match(list.at(-1), /「公開中」.*「非公開で登録」/);
  });
  test('C2 値段も在庫も、承認の表で確かめてから店の操作を頼む。止めたら残りの頼みごとを取り消す', () => {
    const check = part('watch.md', '承認を確かめる');
    for (const word of ['read 承認', '店の番号', '商品の番号', 'すること', '新しい値', 'いつまで有効か', '店の操作は頼まず']) assert.ok(check.includes(word), word);
    for (const [title, done] of [['値段を変える', '店の画面で変える'], ['在庫を戻す', '在庫を戻す。']]) {
      const list = steps(part('watch.md', title)), at = list.findIndex((s) => s.includes(done));
      assert.ok(at > list.findIndex((s) => s.includes('request --do')), title);
      assert.ok(list[at].includes('「承認を確かめる」') && list[at].indexOf('「承認を確かめる」') < list[at].indexOf(done), title);
    }
    const cancel = steps(part('watch.md', '止める')).find((s) => s.includes('「取り消し」'));
    for (const word of ['在庫を増やす', '値段を変える', '承認待ち']) assert.ok(cancel.includes(word), word);
    assert.doesNotMatch(part('sold.md', '仕入れる前に確かめる'), /飛ばす/);
  });
  test('C3 在庫を戻すときは、相場と最安値も見直してから計算し、見直せなければ戻さない', () => {
    const [first] = steps(part('watch.md', '在庫を戻す'));
    assert.match(first, /相場（売れた値段と件数）、今の最安値.*見直し.*calc.*見直せない値がある.*止めたまま/);
  });
  test('C5 売れたら、仕入れの確かめより先に、店に残る在庫を見る', () => {
    const text = readFileSync(join(SKILLS, 'run-buppan-mujaiko/references/sold.md'), 'utf8');
    const early = text.slice(0, text.indexOf('| 注文の状態 |'));
    assert.match(early, /店の画面で.*残りの在庫.*「止める」.*待たずに進める/);
  });
  test('F3・F4 公開の前に、仕入れ前の注文と、今日公開した件数を見る', () => {
    const text = part('listing.md', '公開する');
    assert.match(text, /「仕入れ前」の数.*在庫から引く.*残りが1個より少ないか、分からなければ公開しない/);
    assert.match(text, /今日公開した件数.*K13.*次の日.*公開しない/);
  });
  test('H5 条件つきの商品も、条件が今も合うと返事をもらえば戻せる', () => {
    assert.match(part('watch.md', '在庫を戻す'), /「組み合わせが条件つき」.*条件を見せ.*今も合うと返事.*無い物として進める/);
  });
  test('F5 承認は、まだ実行していない頼みごとに1回だけ使う', () => {
    assert.match(part('watch.md', '承認を確かめる'), /「承認待ち」か「待ち」.*「実行した日時」が空のときだけ.*2行あれば/);
  });
  test('最安値だけの「聞く」は境界の1か所で決め、公開と在庫を戻す所から指す', () => {
    const edge = readFileSync(join(SKILLS, 'run-buppan-mujaiko/SKILL.md'), 'utf8').split(/^## /m).find((s) => s.startsWith('境界'));
    assert.match(edge, /「今の最安値が売値より安い」だけで、承認した売値と今の売値が同じなら、承認した人に.*返事をもらえば進める（最安値だけの「聞く」）/);
    assert.ok(readFileSync(SHEET, 'utf8').includes('今の最安値が売値より安い'));
    for (const text of [part('listing.md', '公開する'), part('watch.md', '在庫を戻す')]) assert.match(text, /`SKILL.md` の境界にある最安値だけの「聞く」なら、返事をもらえば.*承認が無いか、ほかにも.*理由があれば/);
  });
  test('F6 仕入れ先から戻った分は、実際の仕入れ値から減らす', () => {
    assert.match(part('sold.md', '残った金額を記録する'), /仕入れ先からお金が戻ったら、「実際の仕入れ値（税抜）」.*減らして/);
  });
});

describe('見本の表', () => {
  test('要るシートがそろい、作り物と書いてあり、今の sheet.mjs で読める', () => {
    for (const name of ['店の情報', '基準', '出品先', '見るサイト', '組み合わせ', '文章の型', '必要な版', '認めた気づき', '商品', '注文', '頼みごと', '承認', '価格の記録', '提案', 'できごと']) assert.ok(samples.includes(name), name);
    for (const name of samples) {
      const rows = load(name);
      assert.match(rows[0][0], /作り物の見本/);
      for (const r of rows) assert.equal(r.length, rows[1].length, `${name}: ${r[0]}`);
      const r = sheet(['read', name, '--stdin'], readFileSync(join(SAMPLE, `${name}.tsv`), 'utf8'));
      assert.equal(r.status, 0, r.stdout + r.stderr);
    }
  });
  test('実在の場所を指さず、店の番号は見本だけの物', () => {
    for (const name of samples) for (const c of load(name).flat()) {
      for (const [u] of c.matchAll(/https?:\/\/[^\s]+/g)) assert.equal(new URL(u).hostname, 'example.com');
      for (const [s] of c.matchAll(/SHOP-\d+/g)) assert.equal(s, 'SHOP-99');
    }
  });
  test('商品の金額と結果が、見本の基準から計算した物と同じ', () => {
    const base = Object.fromEntries(table('基準').map((r) => [r.番号, r.値]));
    const shops = table('出品先'), seen = new Set();
    for (const r of table('商品')) {
      const n = (k) => Number(r[k]);
      const shop = shops.find((s) => s.出品先 === r.出品先);
      assert.deepEqual([r['手数料の率'], r['手数料の定額'], r['送料と梱包'], r['広告費などの見込み'], r['残す金額の基準'], r['残す金額の数え方'], r['必要な件数'], r['消費税の納め方']],
        [shop['手数料の率'], shop['手数料の定額（円）'], base.K05, base.K06, base.K03, base.K24, base.K12, base.K22]);
      const cost = n('仕入れ値（税抜）') * 1.1, price = n('売値の案（税込）');
      const pre = price * (1 - n('手数料の率')) - n('手数料の定額') - cost - n('送料と梱包') - n('広告費などの見込み');
      const left = Math.floor(Number((pre - pre / 11).toFixed(4)));
      assert.equal(n('残る金額'), left, r.番号);
      assert.equal(n('差額（税込同士）'), Math.floor(Number((price - cost).toFixed(4))), r.番号);
      const kept = base.K24 === '差額' ? n('差額（税込同士）') : left;
      const want = left < 0 ? '残る金額が0円未満' : kept < Number(base.K03) ? `${base.K24}が足りない` : r['画像を使ってよいか'] !== '使ってよい' ? '画像の確認待ち' : '基準を満たす';
      assert.equal(r.結果, want, r.番号);
      seen.add(want);
    }
    assert.equal(seen.size, 3);
  });
  test('終わった注文の、実際に残った金額が合う', () => {
    const o = table('注文').find((r) => r.状態 === '完了'), n = (k) => Number(o[k]);
    const pre = n('売値') - n('店の手数料（実際）') - n('実際の仕入れ値（税抜）') * 1.1 - n('送料と梱包（実際）') - n('その他の費用') - n('返金した金額');
    assert.equal(n('実際に残った金額'), Math.floor(Number((pre - pre / 11).toFixed(4))));
  });
  const ready = /^\s*calc\b/m.test(sheet(['help']).stdout);
  test('見本の写しで calc が動き、表と同じ金額を出す', { skip: ready ? false : 'sheet.mjs に calc がまだ無い' }, () => {
    const p = table('商品').find((r) => r.番号 === 'I001');
    const keys = ['商品名', '仕入れ先', '仕入れ先のURL', '出品先', '相場の出どころ', '画像を使ってよいか'];
    const nums = ['仕入れ値（税抜）', '売れた値段（真ん中の値）', '売れた記録の件数', '売値の案（税込）', '今の最安値（税込）', '在庫', '最低注文額'];
    const d = new Date(), z = (x) => String(x).padStart(2, '0');
    const input = { ...Object.fromEntries(keys.map((k) => [k, p[k]])), ...Object.fromEntries(nums.map((k) => [k, Number(p[k])])),
      調べた日時: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}` };
    const r = sheet(['calc', '--from', SAMPLE, '--in', '-'], JSON.stringify(input));
    const said = r.stdout.replace(/,/g, '');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    for (const want of [p['残る金額'], p['差額（税込同士）'], '判断に使える']) assert.ok(said.includes(want), `${want}: ${r.stdout}`);
  });
});

// 手順の紙のとおりに、見本の写しで1周する。人が書く所は、ここで書く
test('見本で、登録・止める・戻す・仕入れの前の確かめまで通る', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'buppan-sample-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(SAMPLE, dir, { recursive: true });
  const run = (args, input) => { const r = sheet([...args, '--from', dir], input && JSON.stringify(input)); return { status: r.status, text: r.stdout + r.stderr }; };
  const at = (min) => { const d = new Date(Date.now() + min * 60000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' '); };
  const write = (id, change) => {
    const file = join(dir, '商品.tsv'), rows = readFileSync(file, 'utf8').replace(/\n$/, '').split('\n').map((l) => l.split('\t'));
    const row = rows.find((r) => r[0] === id);
    for (const [h, v] of Object.entries(change)) { const i = rows[1].indexOf(h); assert.notEqual(i, -1, h); row[i] = String(v); }
    writeFileSync(file, rows.map((r) => r.join('\t')).join('\n'));
  };
  const [i001, i004] = ['I001', 'I004'].map((id) => table('商品').find((r) => r.番号 === id));
  const status = run(['status']);
  assert.equal(status.status, 0, status.text); assert.match(status.text, /物販キットの版: /);
  assert.equal(run(['read', '価格の記録']).status, 0);

  const seen = run(['calc', '--in', '-'], { 番号: 'I001', '仕入れ値（税抜）': i001['仕入れ値（税抜）'], 在庫: i001.在庫, 調べた日時: at(-3) });
  assert.match(seen.text, /判定: 判断に使える/);
  write('I001', { 調べた日時: at(-3), 状態: '承認済み', 承認した人: '決める人', 承認した日時: at(-2), 承認した売値: i001['売値の案（税込）'], 説明文: '見本の文', 画像の置き場: '見本の置き場' });
  const add = run(['request', '--do', '非公開で登録', '--item', 'I001', '--by', '担当者']);
  assert.equal(add.status, 0, add.text); assert.match(add.text, /J002\t/);

  // 在庫切れで止め、戻すときは、止めた後の承認を求める
  const stop = run(['request', '--do', '在庫を0にする', '--item', 'I004', '--by', '担当者']);
  assert.equal(stop.status, 0, stop.text); assert.match(stop.text, /先に店の画面で/);
  write('I004', { 調べた日時: at(-3), 状態: '停止', 店で確かめた日時: at(-4) });
  const back = ['request', '--do', '在庫を増やす', '--item', 'I004', '--value', '1', '--by', '担当者'];
  const early = run(back);
  assert.equal(early.status, 4); assert.match(early.text, /止めた後の承認が無い/);
  write('I004', { 承認した日時: at(-1) });
  const later = run(back);
  assert.equal(later.status, 0, later.text);

  const order = run(['calc', '--in', '-'], { 番号: 'I004', '仕入れ値（税抜）': i004['仕入れ値（税抜）'], 在庫: i004.在庫, '売値の案（税込）': i004['売値の案（税込）'], 調べた日時: at(-1) });
  assert.equal(order.status, 0, order.text); assert.ok(order.text.includes(`残る金額 ${i004.残る金額}円`), order.text);
  assert.match(run(['read', '注文']).text, /K08 の上限 200000円、あと 200000円/);
});

test('スキルの一覧と版が、どの定義でも同じ', () => {
  const json = (f) => JSON.parse(readFileSync(join(KIT, f), 'utf8'));
  const dirs = readdirSync(SKILLS).filter((d) => existsSync(join(SKILLS, d, 'SKILL.md'))).sort();
  const parts = json('plugin-composition.yaml');
  assert.deepEqual(json('references/package-contract.json').entry_points.skills, dirs);
  assert.deepEqual(parts.capabilities.map((c) => c.ref), dirs.map((d) => `skills/${d}/SKILL.md`));
  assert.equal(parts.version, json('plugin.json').version);
});
