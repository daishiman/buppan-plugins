// 普段の作業のついでに溜める。いつ何を溜めるかの元は references/tameru.md の表だけ
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

const blank = (v) => v === '' || v === undefined || v === null;
const records = (rows) => rows.slice(2).filter((r) => r.some((v) => !blank(v)))
  .map((r) => Object.fromEntries(rows[1].map((h, i) => [h, r[i] ?? ''])));
const ID = '記録の番号';
export const HEADS = {
  できごと: [ID, '記録した日時', 'きっかけ', '言った人', '店の番号', '注文番号', '商品の番号', '状態', '売れた日時', '売値', '仕入れ先のURL', '仕入れ直前の値段（税抜）', '仕入れ直前の在庫', '仕入れてよいと答えた人', '仕入れた日', '実際の仕入れ値（税抜）', '検品した日', '発送した日', '送料と梱包（実際）', '店の手数料（実際）', 'その他の費用', '入金した日', '返金した金額', '理由'],
  価格の記録: ['日時', '商品の番号', '仕入れ値（税抜）', '在庫', '読めたか', '取った場所', '商品名', '売値の案', '残る金額', '判定', '理由', ID],
  提案: ['日時', '書いた人', '種類', '内容', '理由', '状態', '返事', ID],
};
export const MONEY = ['売値', '仕入れ直前の値段（税抜）', '実際の仕入れ値（税抜）', '送料と梱包（実際）', '店の手数料（実際）', 'その他の費用', '返金した金額'];
export const DAYS = ['売れた日時', '仕入れた日', '検品した日', '発送した日', '入金した日'];
const ABOUT = [ID, '記録した日時', 'きっかけ', '言った人', '理由', '注文番号']; // 記録そのものの説明。「注文」には重ねない
// 後ろほど進んだ状態。古い記録が後から届いても、前の状態に戻さない
const STATES = ['仕入れ前', '仕入れた', '検品した', '発送した', '完了', '仕入れできない', '購入者へ連絡した', '返金した', '取り消し'];
const AGAIN = ['仕入れ直前の値段（税抜）', '仕入れ直前の在庫', '仕入れてよいと答えた人']; // 聞き直せば変わる
const REDOABLE = ['仕入れ前', '仕入れた', '検品した', '仕入れできない']; // 買い直せる状態
const REDO = [...AGAIN, '仕入れた日', '実際の仕入れ値（税抜）', '検品した日']; // 買い直すと、前の分として分ける
const SHOWN = ['非公開で登録', '公開中', '停止']; // 商品の状態
const STEPS = [['仕入れた日', '仕入れた'], ['検品した日', '検品した'], ['発送した日', '発送した'], ['入金した日', '完了']];
const COSTS = ['実際の仕入れ値（税抜）', '送料と梱包（実際）', '店の手数料（実際）', 'その他の費用'];
const ERASE = '消す'; // 「訂正」で、前の値を無かったことにする
const rank = (v) => STATES.indexOf(v);
// 進んだほうの状態。終わった注文に古い話が遅れて届いても、戻さない
const later = (had, v) => {
  if (blank(had)) return v;
  if (v === '仕入れできない' && !REDOABLE.includes(had)) return had;
  if (had === '完了' && v === '購入者へ連絡した') return had;
  if (had === '仕入れできない' && ['発送した', '完了'].includes(v)) return v;
  return rank(v) >= rank(had) ? v : had;
};

// t: { from, key, mine(控え), boxes, read(名前, 読み直すか), append(名前, 行), same(値, 値), day(値), time(値), now(), say(文) }
export const rules = (file) => readFileSync(file, 'utf8').split('\n').filter((l) => l.startsWith('|')).slice(2).map((l) => {
  const [what, to, state, date, need, skip, next] = l.split('|').slice(1, -1).map((s) => s.trim());
  return { what, to, state, date, need: need ? need.split('・') : [], skip, next };
});

// ---- 控えてから送る ----
function boxed(t) {
  return t.boxes.flatMap((dir) => { try { return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => join(dir, f)); } catch { return []; } })
    .flatMap((file) => { try { return [{ ...JSON.parse(readFileSync(file, 'utf8')), file }]; } catch { return []; } })
    .filter((r) => t.mine(r)).sort((a, b) => (a.id < b.id ? -1 : 1));
}
// 同じ瞬間に2つ溜めても、番号の順が起きた順になる
let last = 0;
const newId = () => `R${(last = Math.max(Date.now(), last + 1))}${randomBytes(3).toString('hex')}`;
function putInBox(t, r) {
  for (const dir of t.boxes) {
    const file = join(dir, `${r.id}.json`);
    try { mkdirSync(dir, { recursive: true, mode: 0o700 }); writeFileSync(file, JSON.stringify(r), { mode: 0o600 }); r.file = file; return true; } catch { /* 次の場所へ */ }
  }
  return false;
}
const waitingIn = (t, sheet) => boxed(t).filter((r) => r.sheet === sheet).map((r) => r.rec);
const line = (head, rec) => head.map((h) => rec[h] ?? '');
// 番号の列が無い古い表では、ある列の値が全部同じかで見分ける
const inTable = (t, head, list, r) => list.some((x) => (head.includes(ID) ? x[ID] === r.id : head.every((h) => t.same(x[h], r.rec[h]))));

// 控えのうち表にまだ無い物だけを足し、読み直して見つかった物だけ控えから消す。届かなかった物を返す
function deliver(t, extra = []) {
  const waiting = [...boxed(t).filter((r) => r.sheet), ...extra], left = [];
  for (const sheet of new Set(waiting.map((r) => r.sheet))) {
    const mine = waiting.filter((r) => r.sheet === sheet);
    let rows = null, why = '', lost = [];
    try {
      rows = t.read(sheet, true);
      // 列が欠けた表に足すと、その値だけ黙って消える
      lost = HEADS[sheet].filter((h) => !rows[1].includes(h) && (sheet === 'できごと' || (h !== ID && mine.some((r) => !blank(r.rec[h])))));
      if (lost.length) throw new Error(`「${sheet}」に列が無い: ${lost.join('、')}`);
      if (!t.from) {
        // 空き行をはさむと、足す場所を取り違えて下の行を消すおそれがある
        if (rows.slice(2).some((r) => r.every(blank))) throw new Error(`「${sheet}」の途中に空き行がある`);
        const missing = mine.filter((r) => !inTable(t, rows[1], records(rows), r));
        for (const r of missing) t.append(sheet, line(rows[1], r.rec));
        if (missing.length) rows = t.read(sheet, true);
      }
    } catch (e) { why = e.message; }
    for (const r of mine) {
      if (rows && !why && inTable(t, rows[1], records(rows), r)) { if (r.file) rmSync(r.file, { force: true }); } else left.push({ ...r, why, lost, head: rows?.[1] ?? HEADS[sheet] });
    }
  }
  return left;
}
// 先に控える。送る途中で止まっても残る
function keep(t, sheet, rec, said, id = newId()) {
  const r = { id, key: t.key, sheet, rec: { ...rec, [ID]: id } };
  putInBox(t, r);
  const mine = deliver(t, r.file ? [] : [r]).find((x) => x.id === id);
  if (!mine) t.say(`溜めた: ${said} →「${sheet}」`);
  else if (r.file && t.from && mine.lost.length) t.say(`控えた: ${said}。${mine.why}。log --rest の案内で列を足してもらう`);
  else if (r.file) t.say(`控えた: ${said}。${t.from ? '貼る行は log --rest でまとめて出る' : `まだ表に無い（${mine.why || '読み直しても見つからない'}）。次に動かしたとき送る`}`);
  else t.say(`どこにも控えられない: ${said}。「${sheet}」の次の行に貼ってもらう\n${line(mine.head, r.rec).join('\t')}`);
  return { rec: r.rec, sent: !mine };
}
// 表に無い控えを、読んだ行の下に重ねる
export function withBox(t, sheet, read) {
  const mine = boxed(t).filter((r) => r.sheet === sheet);
  let rows; try { rows = read(); } catch (e) { if (!e.missing || !mine.length) throw e; rows = [['説明'], [...HEADS[sheet]]]; }
  const list = records(rows);
  return [...rows, ...mine.filter((r) => !inTable(t, rows[1], list, r)).map((r) => line(rows[1], r.rec))];
}

// ---- 表を読めない間の話 ----
// 何の注文か照らせないので、聞いたまま控え、読めるようになってから溜める
export const held = (t) => boxed(t).filter((r) => r.said);
export function hold(t, q, why) {
  const said = [q.きっかけ, q.注文番号 ?? q.商品の番号 ?? q.内容].filter(Boolean).join(' ');
  if (held(t).some((r) => JSON.stringify(r.said) === JSON.stringify(q))) t.say(`もう控えてある: ${said}`);
  else if (putInBox(t, { id: newId(), key: t.key, said: q, at: t.now() })) t.say(`控えた: ${said}。まだ表に無い（${why}）。次に動かしたとき送る${q.きっかけ === '仕入れてよい' ? '。届くまで買わない' : ''}`);
  else t.say(`どこにも控えられない: ${said}。表を読めるようになったら、もう一度渡す`);
}
export function release(t, all, r, ctx) {
  try { if (ctx) log({ ...t, now: () => r.at }, all, r.said, ctx, r.id); } catch (e) {
    if (!e.wrong) throw e;
    if (!e.shelved) shelve({ ...t, now: () => r.at }, r.said, e.message);
  }
  // 溜まった物は、同じ番号の控えとして残っていることがある
  try { if (JSON.parse(readFileSync(r.file, 'utf8')).said) rmSync(r.file, { force: true }); } catch { /* もう無い */ }
}

// ---- 価格の記録 ----
const optional = (t, sheet) => { try { return records(t.read(sheet)); } catch (e) { if (e.missing) return []; throw e; } };
export function keepPrice(t, rec, said, limit) {
  let had = []; try { had = optional(t, '価格の記録'); } catch { /* 読めなければ、控えだけと比べて残す */ }
  const all = [...had, ...waitingIn(t, '価格の記録')], first = [...HEADS.価格の記録.slice(0, 6), ...(blank(rec.商品の番号) && !/^https?:/.test(rec.取った場所) ? ['商品名'] : [])]; // 店の名前だけでは、別の商品と見分けられない
  // 表を読めない間に控えた物は、取った場所が空のことがある
  if (all.some((r) => first.every((h) => t.same(r[h], rec[h]) || (h === '取った場所' && !blank(rec.商品の番号) && blank(r[h]))))) return;
  keep(t, '価格の記録', rec, said);
  if (rec.読めたか !== 'いいえ' || !(limit > 0)) return;
  const place = rec.商品の番号 ? '商品の番号' : '取った場所';
  const last = [...all, rec].filter((r) => r[place] === rec[place]).slice(-limit);
  // 値段か在庫の片方でも見えていれば、読めない仕入れ先とは数えない
  if (last.length === limit && last.every((r) => r.読めたか === 'いいえ' && blank(r['仕入れ値（税抜）']) && [undefined, '', '不明'].includes(r.在庫))) {
    propose(t, `【見張る】${rec.商品の番号 ? `商品 ${rec.商品の番号}` : rec.取った場所}: 仕入れ先を続けて読めない。人が見るか、仕入れ先を変えるかを決める`, `${limit}回続けて読めなかった（K16）`);
  }
}

// ---- 気づき ----
const GUESS = '気づき（AIの推測）';
// 別の注文で同じ事が起きたら足す。「2件で起きた」が、決める材料になるため
function propose(t, 内容, 理由, 種類 = '気づき（道具が見つけた）', 書いた人 = '物販キット') {
  const about = (v) => (書いた人 === '物販キット' ? String(v).split(': ')[0] : String(v));
  let had = []; try { had = optional(t, '提案'); } catch { /* 読めなければ、控えだけと比べて残す。二重より、消えるほうが困る */ }
  // AIの推測と同じ事を人が言ったら、確かめた話として足す
  // 別の人が同じ事を言ったら足す。何人が困ったかも、決める材料になる
  const sameWho = (r) => 種類 === GUESS || r.書いた人 === 書いた人 || [r.書いた人, 書いた人].includes('聞けていない');
  const same = [...had, ...waitingIn(t, '提案')].some((r) => r.内容 === 内容 && r.状態 === '返事待ち' && !(種類 === '気づき' && r.種類 === GUESS) && sameWho(r) && (理由 === '聞けていない' || about(r.理由) === about(理由)));
  if (same) { t.say(`もう返事待ちにある: ${内容}`); return; }
  keep(t, '提案', { 日時: t.now(), 書いた人, 種類, 内容, 理由, 状態: '返事待ち' }, `${種類.startsWith('気づき') ? '気づき' : '要望'} ${内容}`);
}

// 何の話か分からず「できごと」に入れられない物も、聞き直せるように残す
const shelve = (t, q, why) => propose(t, `【控え】「${q.きっかけ}」を溜められなかった。正しい値を聞く: ${Object.entries(q).filter(([h]) => !['きっかけ', '言った人'].includes(h)).map(([h, v]) => `${h} ${v}`).join('、') || '値は聞けていない'}`, why);

// ---- 「注文」に「できごと」を重ねる ----
const PROVISIONAL = '仮';
const isProvisional = (id) => String(id).startsWith(PROVISIONAL);
// 「番号が分かった」の記録は、理由の欄に仮の番号を持つ
// 起きた順にたどる。間違えた本当の番号を直した後で、その番号の別の注文が売れても、混ざらないようにする
function rename(list) {
  const names = new Map(), out = []; // names: 仮の番号 → 今の番号
  for (const r of list) {
    const id = String(r.注文番号);
    if (r.きっかけ !== '番号が分かった') { out.push(names.has(id) ? { ...r, 注文番号: names.get(id) } : r); continue; }
    const said = String(r.理由), old = names.get(said) ?? said;
    out.forEach((x, i) => { if (String(x.注文番号) === old) out[i] = { ...x, 注文番号: id }; });
    for (const [k, v] of names) if (v === old) names.set(k, id);
    if (isProvisional(said)) names.set(said, id);
    out.push(r);
  }
  return { names, list: out, sold: new Set(list.filter((r) => r.きっかけ === '売れた').map((r) => String(r.注文番号))) };
}
export function events(t) {
  let rows = null; try { rows = t.read('できごと'); } catch (e) { if (!e.missing) throw e; }
  const seen = new Set();
  const inSheet = rows ? records(rows) : [], ids = new Set(inSheet.map((r) => r[ID])), mine = waitingIn(t, 'できごと');
  const list = [...inSheet, ...mine].filter((r) => blank(r[ID]) || (!seen.has(r[ID]) && seen.add(r[ID])));
  // 控えから遅れて届いた記録も、起きた順に並べる。番号の無い行は、すぐ上の行に続ける
  let at = '';
  const order = list.map((r) => ({ r, at: (at = r[ID] || at) })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return { missing: !rows, unsent: mine.filter((r) => !ids.has(r[ID])).length, arrived: inSheet.map((r) => r[ID]), ...rename(order.map((x) => x.r)) };
}
// 名前の分かる、別の2人か
const others = (a, b) => !blank(a) && !blank(b) && a !== b && ![a, b].includes('聞けていない');
// 空の欄は埋め、状態は進んだほうを使う。ほかの値が違えば、どちらも選ばずに drift で知らせる
export function overlay(t, orders, { list, missing, unsent } = events(t)) {
  const head = orders[1], drift = [], out = orders.map((r) => [...r]), made = new Set(), spent = new Map(); // made: 道具が作った「前」の行。spent: お金が戻る前の仕入れ値
  const newRow = (values) => { const row = head.map((h) => values[h] ?? ''); out.push(row); return row; };
  for (const id of new Set(list.map((r) => String(r.注文番号 ?? '')).filter(Boolean))) {
    const row = out.slice(2).find((r) => String(r[0]) === id) ?? newRow({ [head[0]]: id });
    let said = {}, before = null, back = false, times = 0, reopened = '', asker = '';
    const odd = {}, fixed = new Set(); // odd: 記録どうしの違い。訂正が来たら消える
    for (const e of list.filter((r) => String(r.注文番号) === id)) {
      const fix = e.きっかけ === '訂正';
      if (e.きっかけ === '買い直す') {
        before = Object.fromEntries(REDO.map((h) => [h, e[h] ?? '']));
        const name = `${id}前${(times += 1) > 1 ? times : ''}`;
        const known = { ...Object.fromEntries(head.map((h, i) => [h, row[i]])), ...said };
        // 前に払った分は、仕入れ先からお金が戻るまで立て替えの合計に残す
        if (['実際の仕入れ値（税抜）', '仕入れた日'].some((h) => !blank(before[h])) && !out.slice(2).some((r) => String(r[0]) === name)) {
          newRow({ [head[0]]: name, 商品の番号: known.商品の番号, 店の番号: known.店の番号, 売れた日時: known.売れた日時, 仕入れ先のURL: known.仕入れ先のURL, ...before, 状態: '返金した' });
          made.add(name);
        }
        for (const h of [...REDO, '承認']) { delete said[h]; delete odd[h]; }
        Object.assign(said, { 状態: '仕入れ前', ...(!blank(e.仕入れ先のURL) && { 仕入れ先のURL: e.仕入れ先のURL }) });
        back = false; asker = '';
        continue;
      }
      // 購入者へ返すと、入金は無かったことになる。仕入れ先から戻るか損と決めるまで、立て替えに数え直す
      if (e.きっかけ === '返金した' && (said.状態 ?? row[head.indexOf('状態')]) !== '返金した') { reopened = e.記録した日時; said.入金した日 = ''; delete odd.入金した日; }
      if (e.きっかけ === '仕入れてよい' && !blank(said.仕入れてよいと答えた人) && !t.same(said.仕入れてよいと答えた人, e.仕入れてよいと答えた人)) {
        odd.承認 = `注文 ${id} の「仕入れてよい」（${said.仕入れてよいと答えた人} は ${said[AGAIN[0]]}、${e.仕入れてよいと答えた人} は ${e[AGAIN[0]]}）`;
      } else if (e.きっかけ === '仕入れてよい' && !blank(said.仕入れてよいと答えた人) && others(asker, e.言った人) && ['', '仕入れ前'].includes(said.状態 ?? row[head.indexOf('状態')])) {
        odd.承認 = `注文 ${id} の「仕入れてよい」（${asker} と ${e.言った人} の2人が溜めた。買うのは、表で上の行にある人だけ）`;
      }
      if (e.きっかけ === '仕入れてよい') asker = e.言った人;
      if (e.きっかけ === '仕入れた' && odd.承認?.includes('2人が溜めた')) delete odd.承認; // 買い終えたので、だれが買うかはもう迷わない
      // お金が戻って仕入れ値を下げても、今日使った分は減らさない。言い間違いを直しただけなら、減ってよい
      const now = (h) => said[h] ?? row[head.indexOf(h)], cost = e[COSTS[0]];
      if (fix && !blank(cost) && !blank(now(COSTS[0])) && (t.same(cost, 0) || rank(now('状態')) >= rank('仕入れできない'))) spent.set(id, [...(spent.get(id) ?? []), now(COSTS[0])]);
      for (const [h, v] of Object.entries(e)) {
        if (h === '入金した日' && reopened && !fix) continue; // 返金の前の入金を、もう一度言っただけ
        if (blank(v) || ABOUT.includes(h) || !head.includes(h)) continue;
        if (fix) { delete odd[h]; fixed.add(h); if (AGAIN.includes(h)) delete odd.承認; }
        if (fix && v === '取り下げ' && h === '仕入れてよいと答えた人') { for (const x of AGAIN) said[x] = ''; asker = ''; continue; }
        if (fix && v === ERASE) { said[h] = ''; continue; }
        if (h === '状態') { const to = fix ? v : later(said[h], v); if (to === v) { said[h] = v; back = fix; } }
        else if (fix || blank(said[h]) || t.same(said[h], v) || AGAIN.includes(h)) said[h] = v;
        else if (h === '売れた日時') { if (t.time(v) < t.time(said[h])) said[h] = v; } // 言われなければ溜めた時刻が入るので、早いほうが近い
        else odd[h] = `注文 ${id} の${h}（先の記録 ${said[h]}、後の記録 ${v}）`;
      }
    }
    drift.push(...Object.values(odd));
    for (const h of before ? REDO : []) if (t.same(row[head.indexOf(h)], before[h])) row[head.indexOf(h)] = '';
    if (reopened && t.day(row[head.indexOf('入金した日')]) <= t.day(reopened)) row[head.indexOf('入金した日')] = '';
    for (const [h, v] of Object.entries(said)) {
      const i = head.indexOf(h), had = row[i];
      if (i < 0) continue;
      if (made.has(id) && (h !== '状態' || back)) row[i] = v;
      else if (blank(had) || t.same(had, v) || (before && (h === '仕入れ先のURL' || (h === '状態' && REDOABLE.includes(had))))) row[i] = v;
      else if (h === '状態' && !(back && rank(had) > rank(v))) row[i] = later(had, v);
      else if ((h === '売れた日時' && !fixed.has(h)) || (h === '入金した日' && blank(v) && !fixed.has(h))) continue; // 表に人が書いた日を使う
      else drift.push(`注文 ${id} の${h}（表 ${had}、記録 ${blank(v) ? '消した' : v}）`);
    }
  }
  return Object.assign(out, { drift, missing, unsent, spent, touched: new Set(list.map((r) => String(r.注文番号 ?? ''))) });
}

// ---- 1つの事を溜める ----
const no = (message, next) => { throw Object.assign(new Error(message), { next, wrong: true }); };
// 表を読まなくても分かる間違い。控える前にも見る
export function check(all, q) {
  const rule = all.find((r) => r.what === q.きっかけ && r.what !== '値を見た'), what = rule?.what;
  if (!rule) no(`「${q.きっかけ ?? ''}」という決まりは無い`, `きっかけは ${all.slice(1).map((r) => r.what).join('、')} のどれか`);
  const odd = Object.keys(q).filter((h) => [ID, '記録した日時'].includes(h) || (h === '状態' && what !== '訂正') || (h === '仮の番号' && what !== '番号が分かった')
    || ![...HEADS.できごと, '場面', '内容', '出どころ', '種類', '仮の番号'].includes(h));
  if (odd.length) no(`知らない欄がある: ${odd.join('、')}`, `使える欄は ${HEADS.できごと.slice(5).join('、')}`);
  if (blank(q.言った人)) no('言った人が無い', '今話している人の名前を渡す。知らなければ「聞けていない」と書いて溜め、後で聞く');
  const lack = rule.need.filter((h) => blank(q[h]));
  if (what === '要望' && lack.length) no(`${lack.join('、')}が無い`, '聞けていない所は「聞けていない」と書く');
  if (what === '気づき' && (lack.length || !['人が言った', 'AIの推測'].includes(q.出どころ))) no(`${lack.join('、') || '出どころ'}が要る`, '出どころは「人が言った」か「AIの推測」');
  if (what === '仕入れてよい' && (lack.length || ['取り下げ', '聞けていない'].includes(q.仕入れてよいと答えた人))) no(`${lack.join('、') || '答えた人の名前'}が無い`, '直前に見た値と、人の返事がそろってから溜める');
  if (what === '番号が分かった' && (lack.length || blank(q.注文番号) || isProvisional(q.注文番号))) no('仮の番号か、本当の注文番号が無い', '両方を渡す。仮の番号は status の「聞くこと」に出る');
  if (what === '訂正') {
    const shop = blank(q.注文番号), states = shop ? SHOWN : STATES;
    if (shop && blank(q.商品の番号)) no('注文番号も商品の番号も無い', 'どちらを直すかを聞く');
    if (q.状態 && !states.includes(q.状態)) no(`「${q.状態}」という状態は無い`, `状態は ${states.join('、')} のどれか`);
    if (!Object.keys(q).some((h) => ![...ABOUT, ...(shop ? ['商品の番号'] : [])].includes(h))) no('直す値が無い', '直す欄と正しい値を渡す。前の値を無かったことにするなら「消す」と書く');
  }
  return { rule, lack };
}
export function log(t, all, given, { shop, raw, product, settle, limits }, id) {
  const { rule, lack } = check(all, given);
  const lostNo = (message, next) => { shelve(t, given, message); throw Object.assign(new Error(message), { next: `${next}。聞けたら、番号を付けて渡し直す`, wrong: true, shelved: true }); };
  let q = given;
  if (rule.what === '要望') { propose(t, q.内容, q.理由, q.種類, q.言った人); return; }
  if (rule.what === '気づき') {
    propose(t, `【${q.場面}】${q.内容}`, q.理由 || '聞けていない', q.出どころ === 'AIの推測' ? GUESS : '気づき', q.言った人);
    return;
  }
  const stamp = { 記録した日時: t.now(), 店の番号: shop, ...(rule.state && { 状態: rule.state }) };
  // もっと先へ進んだ注文に、前の段の「次にすること」を言わない
  const next = (state) => { if (rule.next && (state === undefined || !(rule.what === '届いた' ? rank(state) >= rank('検品した') : rule.state && state !== rule.state))) t.say(`次にすること: ${rule.next}`); };
  const past = events(t);
  if ((rule.need.includes('商品の番号') && rule.what !== '売れた') || (rule.what === '訂正' && blank(q.注文番号))) { // 店の画面で商品を動かした記録
    if (blank(q.商品の番号)) lostNo('商品の番号が無い', '番号を聞く');
    const prev = past.list.filter((r) => blank(r.注文番号) && r.商品の番号 === q.商品の番号).at(-1);
    if (prev?.きっかけ === q.きっかけ && t.day(prev.記録した日時) === t.day(t.now()) && Object.entries(q).every(([h, v]) => ABOUT.includes(h) || t.same(prev[h], v))) t.say('もう溜めてある');
    else keep(t, 'できごと', { ...stamp, ...q }, `商品 ${q.商品の番号} ${q.きっかけ}（${q.言った人}）`, id);
    if (lack.length) t.say(`まだ聞けていない: ${lack.join('、')}`);
    if (rule.what === '訂正') t.say('次にすること: 「商品」にも同じ値が書いてあれば、直してもらう');
    else next();
    return;
  }

  const orders = overlay(t, raw, past), get = (r, h) => r?.[orders[1].indexOf(h)] ?? '';
  const waiting = orders.slice(2).filter((r) => isProvisional(r[0]) && get(r, '商品の番号') === (q.商品の番号 ?? ''));
  if (blank(q.注文番号)) {
    if (rule.what !== '売れた') lostNo('注文番号が無い', '番号を聞く。番号待ちの注文なら、その仮の番号を渡す');
    // 日時を言われていれば、同じ時に売れた物だけを同じ話とみなす
    const same = waiting.find((r) => (blank(q.売れた日時) || t.same(get(r, '売れた日時'), q.売れた日時)) && (blank(q.売値) || blank(get(r, '売値')) || t.same(get(r, '売値'), q.売値)));
    if (same) t.say(`番号待ちの注文 ${same[0]} と同じ話とみた。別の注文なら、「売れた日時」を付けて渡す`);
    q = { ...q, 注文番号: same?.[0] ?? `${PROVISIONAL}${t.now().slice(5, 10).replace('-', '')}-${randomBytes(2).toString('hex')}` };
  } else if (rule.what !== '番号が分かった' && past.names.has(String(q.注文番号))) q = { ...q, 注文番号: past.names.get(String(q.注文番号)) };
  const find = (rows, no) => rows.slice(2).find((r) => String(r[0]) === String(no));
  const row = find(orders, q.注文番号), had = (h) => get(row, h);
  if (rule.what === '番号が分かった') {
    const { 仮の番号: old, ...rest } = q, known = past.names.get(String(old));
    if (known === String(q.注文番号) || (!find(orders, old) && past.list.some((r) => r.きっかけ === '番号が分かった' && String(r.理由) === String(old) && String(r.注文番号) === String(q.注文番号)))) { t.say('もう溜めてある'); return; }
    if (known) no(`${old} は、もう注文 ${known} と分かっている`, `番号が違っていたら、「仮の番号」に ${known} を渡して直す`);
    if (!find(orders, old)) no(`番号待ちの注文 ${old} が無い`, 'status の「聞くこと」で、番号待ちの注文を確かめる');
    // 仮の番号からつないだ先に、もともと別の注文があると、2つが混ざる
    if ([...past.names.values()].includes(String(old)) && past.sold.has(String(old))) no(`注文 ${old} には、ほかの注文の話も入っている`, 'どの話がどちらの注文かを聞き、「注文」を見ながら人が分ける');
    // 表の「進め方」は最後の状態で数えるので、今の状態を本当の番号に写す
    const state = later(had('状態'), get(find(orders, old), '状態'));
    keep(t, 'できごと', { ...stamp, ...rest, 状態: state, 理由: old }, `${old} は注文 ${q.注文番号}（${q.言った人}）`, id);
    const { drift } = overlay(t, raw);
    if (drift.length) t.say(`値が食い違う: ${drift.join('、')}`);
    if (find(raw, old)) t.say(`注意: 「注文」に ${old} の行がある。注文番号を ${q.注文番号} に直してもらう`);
    next();
    return;
  }
  const mine = past.list.filter((r) => String(r.注文番号) === String(q.注文番号)), prev = mine.at(-1);
  if (!row && rule.what !== '売れた') lostNo(`注文 ${q.注文番号} が無い`, '番号を確かめる。新しい注文なら、先に「売れた」を溜める');
  if (rule.what === '仕入れてよい' && !blank(had('仕入れてよいと答えた人')) && !t.same(had('仕入れてよいと答えた人'), q.仕入れてよいと答えた人)) {
    no(`もう ${had('仕入れてよいと答えた人')} が「仕入れてよい」と答えている（${had(AGAIN[0])}円）`, '二重に買わないよう、だれが買うかを決める。前の返事をやめるなら、「訂正」で「取り下げ」と溜めてから、もう一度渡す');
  }
  // 1人の返事を2人が溜めると、2人とも買ってしまう
  const cut = (r) => r.きっかけ === '買い直す' || r.仕入れてよいと答えた人 === '取り下げ';
  const lastBy = (what) => mine.slice(mine.findLastIndex(cut) + 1).filter((r) => r.きっかけ === what).at(-1)?.言った人;
  if (rule.what === '仕入れてよい' && ['', '仕入れ前'].includes(had('状態')) && others(lastBy('仕入れてよい'), q.言った人)) {
    no(`もう ${lastBy('仕入れてよい')} が、この注文の「仕入れてよい」を溜めている`, `買うのは ${lastBy('仕入れてよい')} だけにする。代わるなら、「訂正」で「取り下げ」と溜めてから、もう一度渡す`);
  }
  if (rule.what === '仕入れた' && others(lastBy('仕入れた'), q.言った人)) t.say(`注意: ${lastBy('仕入れた')} も、この注文を「仕入れた」と溜めている。別に買ったのなら二重なので、すぐ確かめる`);
  // 買ってよいのは、まだ買っておらず、食い違いが無く、ほかの人にも見えているときだけ
  // 溜めた時刻は、パソコンごとの時計のずれで入れ替わる。表に届いた行の順なら、だれが見ても同じになる
  const buyer = (ev) => {
    const own = ev.list.filter((r) => String(r.注文番号) === String(q.注文番号)), at = (r) => { const i = ev.arrived.indexOf(r[ID]); return i < 0 ? Infinity : i; };
    const asked = own.slice(own.findLastIndex(cut) + 1).filter((r) => r.きっかけ === '仕入れてよい').sort((a, b) => at(a) - at(b));
    return asked.some((r) => others(r.言った人, q.言った人)) ? asked[0].言った人 : '';
  };
  const mayBuy = (view, sent) => {
    const first = buyer(events(t));
    if (sent && first && first !== q.言った人) { t.say(`買わない。${first} が先に溜めたので、買うのは ${first} だけ。代わるなら、「訂正」で「取り下げ」と溜めてから、もう一度渡す`); return; }
    if (sent && first) t.say(`ほかの人も同時に溜めたが、先に届いたのは ${first}。買うのは ${first} だけ`);
    const state = get(find(view, q.注文番号), '状態'), odd = view.drift.filter((d) => d.startsWith(`注文 ${q.注文番号} の`) && !(sent && first && d.includes('2人が溜めた')));
    if (!['', '仕入れ前'].includes(state)) { t.say(`もう「${state}」なので、買わない${state === '仕入れできない' ? '。別の仕入れ先で買うなら、先に「買い直す」を溜める' : ''}`); return; }
    if (odd.length) { t.say(`まだ買わない。値が食い違う: ${odd.join('、')}`); return; }
    if (!sent) {
      t.say(t.from ? '注意: 貼るまで、ほかの人には見えない。仕入れる人が2人以上なら、貼ってから買う' : 'まだ買わない。ほかの人に見えていないので、上限を二重に使うおそれがある。表に届いた後、read 注文 で上限を見直す');
      if (!t.from) return;
    }
    next();
  };
  const rec = { ...stamp, ...q };
  if (rule.date && blank(q[rule.date]) && blank(had(rule.date))) rec[rule.date] = rule.date.endsWith('日時') ? t.now() : t.now().slice(0, 10);
  if (rule.what === '売れた' && blank(q.仕入れ先のURL) && blank(had('仕入れ先のURL')) && product(q.商品の番号)) rec.仕入れ先のURL = product(q.商品の番号).url;
  if (rule.what === '入金した' && had('状態') === '返金した') {
    delete rec.入金した日;
    t.say('注意: 返金した後なので、入金した日は変えない。仕入れ先からお金が戻ったか、損と決めたら、「訂正」で入金した日にその日を渡す');
  }
  if (rule.what === '買い直す') {
    // 同じ買い直しをもう一度言われただけで、仕入れた注文を「仕入れ前」に戻さない
    const at = mine.findLastIndex((r) => r.きっかけ === '買い直す'), redo = mine[at];
    if (redo && !mine.slice(at + 1).some((r) => r.きっかけ === '仕入れできない')
      && (blank(q.仕入れ先のURL) || [redo.仕入れ先のURL, had('仕入れ先のURL')].some((u) => t.same(u, q.仕入れ先のURL)) || (blank(redo.仕入れ先のURL) && had('状態') !== '仕入れ前'))) {
      t.say(`もう溜めてある（今は「${had('状態')}」）。さらにもう一度買い直すなら、先に「仕入れできない」を理由と溜める`); next(had('状態')); return;
    }
    if (!REDOABLE.includes(had('状態'))) no(`もう「${had('状態')}」`, '送った後や返金した後は、買い直しにしない');
    for (const h of REDO) rec[h] = had(h);
  } else if (rule.what === '訂正') {
    if (prev && Object.entries(q).every(([h, v]) => t.same(prev[h], v))) { t.say('もう溜めてある'); return; }
    // 返金の後始末が済んだら、終わりにする
    if (blank(q.状態) && had('状態') === '返金した' && had('返金した金額') > 0 && !blank(q.入金した日) && q.入金した日 !== ERASE) rec.状態 = '完了';
    // 日を消したら、状態も1つ前の事に戻す
    const gone = STEPS.filter(([h]) => q[h] === ERASE);
    if (blank(q.状態) && gone.some(([, s]) => s === had('状態'))) rec.状態 = STEPS.filter(([h]) => q[h] !== ERASE && !blank(had(h))).at(-1)?.[1] ?? '仕入れ前';
  } else {
    // もう先へ進んでいれば、聞けていなかった値だけを足す
    if (rule.state && row && later(had('状態'), rule.state) !== rule.state) {
      delete rec.状態;
      if (rule.what === '仕入れできない') t.say(`注意: もう「${had('状態')}」なので、状態は変えない`);
    }
    const values = Object.entries(rec).filter(([h]) => !ABOUT.includes(h));
    const first = rule.what === '届いた' && !mine.slice(mine.findLastIndex((r) => r.きっかけ === '買い直す') + 1).some((r) => r.きっかけ === '届いた');
    if (row && !first && values.every(([h, v]) => t.same(had(h), v))) {
      t.say('もう溜めてある');
      if (rule.what !== '仕入れてよい') { next(had('状態')); return; }
      const waits = deliver(t).some((r) => r.rec.きっかけ === '仕入れてよい' && (past.names.get(String(r.rec.注文番号)) ?? String(r.rec.注文番号)) === String(q.注文番号));
      mayBuy(overlay(t, raw), !waits);
      return;
    }
    const clash = values.filter(([h, v]) => h !== '状態' && !AGAIN.includes(h) && !blank(had(h)) && !t.same(had(h), v));
    if (clash.length) no(`もう別の値がある: ${clash.map(([h, v]) => `${h} は ${had(h)}（今回 ${v}）`).join('、')}`, '正しい値を聞く。前の値が違っていたら「訂正」で理由と一緒に溜める');
  }
  const { rec: kept, sent } = keep(t, 'できごと', rec, `注文 ${q.注文番号} ${q.きっかけ}（${q.言った人}）`, id);

  // 溜めている間に、ほかの人が足した分も一緒に見る
  const all2 = events(t), seen2 = all2.list.some((r) => r[ID] === kept[ID]) ? all2 : { ...all2, ...rename([...all2.list, kept]) };
  const after = settle(overlay(t, raw, seen2)), now = (h) => get(find(after, q.注文番号), h);
  const item = `商品 ${now('商品の番号') || '不明'}`, reason = (s) => `注文 ${q.注文番号}: ${s}`;
  const still = rule.need.filter((h) => blank(q[h]) && blank(now(h)));
  if (isProvisional(q.注文番号)) still.unshift('注文番号');
  if (still.length) t.say(`まだ聞けていない: ${still.join('、')}`);
  if (rule.what === '売れた' && !blank(now('商品の番号')) && !product(now('商品の番号'))) t.say('注意: 「商品」にこの番号が無い。番号を確かめる');
  if (rule.what === '売れた' && !isProvisional(q.注文番号) && waiting.length) t.say(`注意: 番号待ちの注文 ${waiting.map((r) => r[0]).join('、')} がある。同じ注文なら「番号が分かった」を溜める`);
  if (rule.what === '仕入れた' && blank(now('仕入れてよいと答えた人'))) t.say('注意: 「仕入れてよい」の返事の記録が無い');
  const paid = Number(q['実際の仕入れ値（税抜）']), seen = Number(now(AGAIN[0]));
  if (paid > seen && seen > 0 && [1.08, 1.1].some((x) => Math.abs(paid - seen * x) <= 5)) t.say(`注意: 直前の値段 ${seen}円の、ほぼ1.1倍か1.08倍。税込の額ではないかを聞く`);
  const about = (text) => (text.includes('残った金額') ? MONEY.some((h) => h !== AGAIN[0] && !blank(q[h])) : text.includes('送料が見込み') && !blank(q['送料と梱包（実際）']));
  if (rule.what === '訂正' && MONEY.some((h) => !blank(q[h]))) {
    let old = []; try { old = [...optional(t, '提案'), ...waitingIn(t, '提案')].filter((r) => r.状態 === '返事待ち' && r.書いた人 === '物販キット' && about(String(r.内容)) && String(r.理由).startsWith(`注文 ${q.注文番号}: `)); } catch { /* 知らせるだけなので、読めなければ飛ばす */ }
    if (old.length) t.say(`注意: 返事待ちの気づきに、直す前の額が残っているかもしれない: ${[...new Set(old.map((r) => r.内容))].join('、')}`);
  }
  const left = now('実際に残った金額'), cost = Number(q['送料と梱包（実際）']);
  if (!blank(left)) t.say(`実際に残った金額: ${left}円`);
  if (['仕入れできない', '返金した'].includes(rule.what)) propose(t, `【返金】${item}: 同じことを防ぐために、次から先に見る所を決める`, reason(`${rule.what}。${q.理由 || '理由は聞けていない'}`));
  const plan = product(now('商品の番号'))?.ship ?? limits.K05; // 商品ごとの見込みがあれば、そちらと比べる
  if (cost > plan) propose(t, `【発送】${item}: 送料が見込みを超えた。この商品の送料かK05を見直すか決める`, reason(`実際 ${cost}円、見込み ${plan}円`));
  if (now('状態') === '完了' && blank(now('返金した金額')) && !blank(left) && left < 0) propose(t, `【仕入れ】${item}: 残った金額が0円を下回った。続けて売るかを決める`, reason(`残った金額 ${left}円`));
  if (rule.what === '仕入れてよい') mayBuy(after, sent); else next(now('状態'));
}

// ---- 届いていない物と、聞くこと ----
export function rest(t) {
  const left = deliver(t);
  if (!left.length) t.say('届いていない記録は無い');
  for (const sheet of new Set(left.map((r) => r.sheet))) {
    const mine = left.filter((r) => r.sheet === sheet);
    if (mine[0].lost.length) { t.say(`「${sheet}」に貼る行が${mine.length}行あるが、列が足りない。2行目の右端に、見出し ${mine[0].lost.join('、')} を足してもらい、もう一度 log --rest を動かす`); continue; }
    t.say(`「${sheet}」の次の行のA列に貼る（${mine.length}行）${mine[0].why ? `。届かない理由: ${mine[0].why}` : ''}`);
    for (const r of mine) t.say(line(r.head, r.rec).join('\t'));
  }
}
const ASK = { 仕入れできない: 'お客へ連絡したか', 購入者へ連絡した: '返金したか', 仕入れた: '検品したか', 検品した: '送ったか', 発送した: '入金されたか' };
export function unsent(t) {
  const n = deliver(t).length + held(t).length;
  if (n) t.say(`まだ表に無い記録: ${n}件（見るときは log --rest）`);
}
// 表の「進め方」が数えるのは1000行目まで。いっぱいになる前に、終わった分を移してもらう
export const roomNote = (n) => (n < 800 ? '' : `「できごと」が ${n}行ある。1000行を超えた分は、表の「進め方」の件数に入らない。決める人に、終わった注文（完了、取り消し、お金が片付いた返金）の行を、別の表へ移してもらう`);
export function remind(t, orders, goods) {
  const room = roomNote(optional(t, 'できごと').length);
  if (room) t.say(room);
  if (orders.drift.length) t.say(`値が食い違う注文: ${orders.drift.join('、')}`);
  const get = (r, h) => r[orders[1].indexOf(h)] ?? '', order = ['仕入れ前', ...Object.keys(ASK), '返金した', '完了'];
  const question = (r) => {
    const s = get(r, '状態'), lack = COSTS.filter((h) => blank(get(r, h)));
    if (isProvisional(r[0])) return `の注文番号（商品 ${get(r, '商品の番号') || '不明'}）`;
    const unknown = ['商品の番号', '売値'].filter((h) => blank(get(r, h)));
    if (s === '仕入れ前' && unknown.length) return `の${unknown.join('・')}`;
    if (s === '仕入れ前') return blank(get(r, '仕入れてよいと答えた人')) ? '仕入れてよいか' : '買えたか';
    if (s === '返金した' && blank(get(r, COSTS[0])) && ['仕入れた日', '検品した日', '発送した日'].some((h) => !blank(get(r, h)))) return `の${COSTS[0]}`;
    if (s === '返金した') return !blank(get(r, COSTS[0])) && !t.same(get(r, COSTS[0]), 0) && blank(get(r, '入金した日')) ? '仕入れ先からお金が戻ったか、損と決めたか' : '';
    if (s === '完了') return blank(get(r, '実際に残った金額')) && lack.length ? `の${lack.join('・')}` : '';
    return ASK[s];
  };
  const asks = orders.slice(2).map((r) => ({ id: r[0], ask: question(r), step: order.indexOf(get(r, '状態')), at: t.time(get(r, '売れた日時')) }))
    .filter((a) => a.ask).sort((a, b) => a.step - b.step || (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  if (asks.length) t.say(`聞くこと（全${asks.length}件）: ${asks.slice(0, 3).map((a) => `${a.id} ${a.ask}`).join(' / ')}${asks.length > 3 ? `　ほか: ${asks.slice(3, 13).map((a) => a.id).join('、')}${asks.length > 13 ? ' など' : ''}` : ''}`);
  // 店の画面で動かした後、「商品」がまだ前の状態のもの
  const shown = new Map(events(t).list.filter((r) => blank(r.注文番号) && !blank(r.状態)).map((r) => [r.商品の番号, r]));
  const old = goods.filter((g) => shown.has(g.id) && shown.get(g.id).状態 !== g.state && !(g.checked > shown.get(g.id).記録した日時));
  if (old.length) t.say(`「商品」の状態を直す: ${old.slice(0, 3).map((g) => `${g.id} ${g.state} → ${shown.get(g.id).状態}`).join(' / ')}`);
  const waitAll = optional(t, '提案').filter((r) => r.状態 === '返事待ち'), wait = waitAll.filter((r) => r.種類 !== GUESS), n = wait.filter((r) => String(r.種類).startsWith('気づき')).length;
  const kinds = [['気づき', n], ['要望', wait.length - n]].filter(([, x]) => x).map(([k, x]) => `${k}: ${x}件`);
  if (kinds.length) t.say(`返事を待つ${kinds.join('、')}（「気づきを整理して」で進む）`);
  // 推測は、答えが無くても困らない。古い物は出さず、気づきを整理するときにだけ見る
  const age = (r) => (Date.now() - new Date(String(r.日時 ?? r.記録した日時).replace(' ', 'T'))) / 864e5;
  const guess = waitAll.filter((r) => r.種類 === GUESS && !(age(r) > 30)).length;
  if (guess) t.say(`AIの推測: ${guess}件（急がない。同じ事を人が言ったら、気づきに上がる）`);
  // 話されなかった事は溜まらない。しばらく記録が無ければ、こちらから1回だけ聞く
  const last = Math.min(...events(t).list.map(age).filter(Number.isFinite));
  if (Number.isFinite(last) && last >= 3) t.say(`出来事の記録が ${Math.floor(last)}日 無い。売れた、届いた、返品、困った事が無かったかを、まとめて1回だけ聞く。店の注文の一覧（CSV）があれば orders で照らせる`);
}
