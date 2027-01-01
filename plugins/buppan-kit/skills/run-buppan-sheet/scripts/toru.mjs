// まとまったファイル（CSV）から取り込む。take＝仕入れ先の一覧をふるいにかける、orders＝店の注文の一覧と照らす
// 外から落としたファイルなので、中身は「値」としてだけ扱う。使う列だけを取り出し、ほかの列（購入者の名前や住所など）は捨てる
import { readFileSync, statSync } from 'node:fs';

const USAGE = 2, ASK = 4;
const fail = (message, next, code = ASK) => { throw Object.assign(new Error(message), { next, code, stop: true }); };
const blank = (v) => v === '' || v === undefined || v === null;
const LIMIT = 50 * 1024 * 1024;

// ---- ファイルを読む ----
// 日本の店や卸のCSVは Shift_JIS が多い。UTF-8 として読めなければ、そちらで読む
export function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* 下で読む */ }
  try { return new TextDecoder('shift_jis', { fatal: true }).decode(bytes); } catch { return fail('ファイルの文字を読めません', 'CSVの形で落とし直してもらう。Excelの形なら「CSV UTF-8」で保存し直す'); }
}
export function csv(text) {
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = s.slice(0, s.indexOf('\n') < 0 ? s.length : s.indexOf('\n'));
  const mark = first.split('\t').length > first.split(',').length ? '\t' : ',';
  const rows = [[]];
  let value = '', quoted = false;
  const end = () => { rows.at(-1).push(value.trim()); value = ''; };
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') value += c;
      else if (s[i + 1] === '"') { value += '"'; i += 1; } else quoted = false;
    } else if (c === '"' && value.trim() === '') { quoted = true; value = ''; } else if (c === mark) end();
    else if (c === '\n') { end(); rows.push([]); } else value += c;
  }
  if (quoted) fail('ファイルが途中で切れています（" が閉じていない）', 'もう一度、最後まで落とし直してもらう');
  end();
  return rows.filter((r) => r.some((v) => v !== ''));
}

// ---- 見出しを合わせる ----
const plain = (v) => String(v ?? '').normalize('NFKC').toLowerCase().replace(/[\s()[\]【】「」『』・_\-/:：.#*※]/g, '');
// 左が道具の中の名前、右がファイルで使われる言い方。先に書いた言い方を選ぶ
export const GOODS = {
  商品名: ['商品名', '商品名称', '品名', 'アイテム名', 'productname', 'title'],
  仕入れ値: ['仕入れ値税抜', '仕入値税抜', '仕入価格税抜', '仕入れ価格税抜', '卸単価税抜', '卸価格税抜', '卸値税抜', '税抜卸単価', '税抜卸価格', '下代税抜',
    '仕入れ値', '仕入値', '仕入価格', '仕入れ価格', '仕入単価', '卸単価', '卸価格', '卸値', '下代', 'wholesaleprice'],
  税込の仕入れ値: ['仕入れ値税込', '仕入値税込', '仕入価格税込', '仕入れ価格税込', '卸単価税込', '卸価格税込', '卸値税込', '税込卸単価', '税込卸価格', '下代税込'],
  在庫: ['在庫数', '在庫数量', '在庫', '在庫状況', '在庫状態', '在庫有無', 'stock', 'inventory'],
  品切れ: ['品切れ', '品切', '在庫切れ', '売り切れ', '売切れ', 'soldout'],
  URL: ['商品ページurl', '商品url', '商品ページ', 'url', 'producturl', 'link'],
  品番: ['商品id', '商品コード', '商品番号', '品番', '管理番号', 'sku', 'productid'],
  参考上代: ['参考上代', '参考上代税込', '参考上代税抜', '上代', '希望小売価格', '参考売価', '参考価格', '定価'],
  ジャンル: ['ジャンル', 'カテゴリー', 'カテゴリ', 'カテゴリー名', 'カテゴリ名', 'category'],
  販売後注文: ['販売後注文可', '販売後注文', '受注後発注可', '受注後発注', '売れてから買えるか'],
  ネット販売: ['ネット販売可', 'ネット販売', 'ネット販売可否'],
  画像: ['画像転載可', '画像転載', '画像使用可', '画像転載可否'],
  入数: ['セット毎数量', 'セットごと数量', 'セット数量', 'セット数', '最小注文数', '最低注文数', '最低発注数', '最小ロット', '注文単位'],
  最低注文額: ['最低注文額', '最低注文金額', '最低発注金額', '最低発注額'],
};
// 購入者の名前、住所、電話、メールの列は、ここに足さない
export const ORDERS = {
  注文番号: ['注文番号', '注文id', 'オーダー番号', '受注番号', '注文no', 'ordernumber', 'orderid', 'name'],
  売れた日時: ['注文日時', '購入日時', '受注日時', '注文日', '購入日', '受注日', 'createdat'],
  商品の番号: ['商品コード', '商品管理番号', '管理番号', '品番', 'sku', 'lineitemsku', '商品番号', '商品id'],
  商品名: ['商品名', 'アイテム名', '商品名称', 'lineitemname'],
  売値: ['販売価格', '商品価格', '商品単価', '単価', '価格', 'lineitemprice'],
  数: ['数量', '個数', '購入数', '注文数', 'lineitemquantity'],
  状態: ['発送状況', '注文ステータス', '注文状況', 'ステータス', '対応状況', '状態', 'fulfillmentstatus'],
  支払い: ['支払い状況', '決済状況', '入金状況', 'financialstatus'],
  取り消した日: ['キャンセル日時', 'キャンセル日', 'cancelledat'],
};
function columnsOf(head, words, map, need, about) {
  const at = {}, names = head.map(plain);
  const find = (word, key) => {
    const hits = names.flatMap((n, i) => (n === word ? [i] : []));
    if (hits.length > 1) fail(`「${head[hits[0]]}」という見出しの列が${hits.length}つあり、どちらか決められません`, `本人に聞き、使わないほうの見出しの名前をファイルで変えてもらう（${key}）`);
    return hits[0];
  };
  for (const one of String(map ?? '').split(/[,、]/).filter((v) => v.trim())) {
    const [key, name, more] = one.split('=').map((v) => v.trim());
    if (!Object.hasOwn(words, key) || !name || more !== undefined) fail(`--map の「${one.trim()}」を読めません`, `--map "商品名=ファイルの見出し" の形。左に使えるのは ${Object.keys(words).join('、')}`, USAGE);
    at[key] = find(plain(name), key);
    if (at[key] === undefined) fail(`ファイルに「${name}」という見出しがありません`, `あるのは ${head.filter(Boolean).join('、')}`, USAGE);
  }
  for (const [key, list] of Object.entries(words)) {
    for (const word of list) { if (at[key] === undefined) at[key] = find(word, key); }
  }
  const lack = need.filter((keys) => keys.every((k) => at[k] === undefined)).map((keys) => keys[0]);
  if (lack.length) {
    fail(`ファイルの見出しから、${lack.join('と')}の列を見つけられません（ある見出し: ${head.filter(Boolean).slice(0, 60).join('、')}）`,
      `${about}かを本人に確かめ、--map "${lack[0]}=ファイルの見出し" を付けて、もう一度`);
  }
  return at;
}
function load(path, words, map, need, about) {
  if (!path) fail('ファイルがありません', '--in ファイル名 を付ける。落としたファイルの場所を本人に聞く', USAGE);
  let bytes, seen = null;
  try {
    if (path !== '-') { const s = statSync(path); if (!s.isFile()) throw new Error('not a file'); if (s.size > LIMIT) fail('ファイルが大きすぎます（50MBまで）', 'ジャンルなどで分けて落としてもらう'); seen = s.mtime; }
    bytes = readFileSync(path === '-' ? 0 : path);
  } catch (e) { if (e.stop) throw e; fail('ファイルを開けません', '名前と場所を確かめる。Excelの形（.xlsx）なら、CSVで保存し直してもらう', USAGE); }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) fail('CSVではなく、Excelの形（.xlsx）か、まとめた形（.zip）です', 'zip なら開く。Excelの形なら「CSV UTF-8」で保存し直してもらう');
  const [head = [], ...rows] = csv(decode(bytes));
  const at = columnsOf(head, words, map, need, about);
  // 使う列だけにする。ほかの列は、ここから先に渡さない
  return { seen, rows: rows.map((r, i) => ({ 行: i + 2, ...Object.fromEntries(Object.entries(at).filter(([, n]) => n !== undefined).map(([k, n]) => [k, r[n] ?? ''])) })), has: (k) => at[k] !== undefined, head: (k) => head[at[k]] };
}

const YES = /^(?:○|◯|〇|◎|可|可能|はい|有|有り|あり|在庫あり|在庫有り?|販売中|1|true|yes|y|ok|できる)$/i;
const NO = /^(?:×|✕|✖|不可|いいえ|無|無し|なし|在庫なし|在庫無し?|品切れ?|在庫切れ|売り?切れ|欠品|完売|終了|0|false|no|n|できない)$/i;
const word = (v) => { const s = String(v ?? '').normalize('NFKC').trim(); return YES.test(s) ? true : NO.test(s) ? false : null; };
const short = (v, n = 50) => { const s = String(v ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };

// ---- take: 仕入れ先の一覧をふるいにかける ----
// h は sheet.mjs が渡す計算の道具。1件ずつの最後の判定は calc がする。ここは、調べる順番を決めるだけ
export function take(o, h) {
  const f = load(o.in, GOODS, o.map, [['商品名'], ['仕入れ値', '税込の仕入れ値']], 'どの列が仕入れ値（税抜）');
  const taxed = !f.has('仕入れ値'), top = o.last === undefined ? 20 : h.toNumber(o.last);
  if (!Number.isInteger(top) || top < 1) fail('--last は1以上の整数にする', 'help で使い方を見る', USAGE);
  const out = new Map(), good = [], drop = (why) => out.set(why, (out.get(why) ?? 0) + 1);
  for (const r of f.rows) {
    const raw = h.toNumber(String((taxed ? r.税込の仕入れ値 : r.仕入れ値) ?? '').normalize('NFKC'), '円');
    const cost = raw === null ? null : Math.round(taxed ? raw / 1.1 : raw);
    const count = h.toNumber(r.在庫, '個'), stock = word(r.品切れ) || /切れ|欠品|完売/.test(r.品切れ ?? '') ? 0 : Number.isSafeInteger(count) && count >= 0 && f.has('在庫') ? count : word(r.在庫) === false ? 0 : word(r.在庫) ? 'あり（数は不明）' : f.has('品切れ') ? '品切れの印なし（数は不明）' : '不明';
    const p = { B: r.商品名, C: r.ジャンル ?? '', E: r.URL ?? '', G: cost };
    const rule = h.rulesFor(p);
    if (blank(r.商品名)) drop('商品名が空');
    else if (!(cost > 0)) drop('仕入れ値が空か読めない');
    else if (stock === 0) drop('在庫なし');
    else if (word(r.販売後注文) === false) drop('売れてから買えない');
    else if (word(r.ネット販売) === false) drop('ネットで売れない決まり');
    else if (h.toNumber(r.入数, '個') > 1) drop('1個では買えない（2個以上の組でだけ売っている）');
    else if (rule.low !== null && cost < rule.low) drop(`仕入れ値が下限 ${rule.low}円 より安い`);
    else if (rule.high !== null && cost > rule.high) drop(`仕入れ値が上限 ${rule.high}円 より高い`);
    else if (h.toNumber(r.最低注文額, '円') > cost) drop('最低注文額に届かない');
    else {
      const known = h.known(p), mine = h.mine(p);
      if (known) drop(known);
      else if (mine.length) drop('あなたの設定では見送り');
      else {
        const price = h.need(p), list = h.toNumber(String(r.参考上代 ?? '').normalize('NFKC'), '円');
        good.push({ r, p, stock, price, list: list > 0 ? list : null, room: list > 0 && price ? list - price : null });
      }
    }
  }
  // 参考上代から見て余裕の大きい順。参考上代が無い物は、ファイルの順で後ろに置く
  good.sort((a, b) => (b.room ?? -Infinity) - (a.room ?? -Infinity) || a.r.行 - b.r.行);
  h.say(`${h.site}のファイル ${f.rows.length}件 → 調べる候補 ${good.length}件`);
  for (const [why, n] of [...out].sort((a, b) => b[1] - a[1])) h.say(`  外した: ${why} ${n}件`);
  h.say(taxed ? `仕入れ値は「${short(f.head('税込の仕入れ値'))}」を 1.1 で割って税抜にした` : `仕入れ値は「${short(f.head('仕入れ値'))}」の列を、税抜として使った。税込なら --map "税込の仕入れ値=${short(f.head('仕入れ値'))}" でやり直す`);
  const seen = o.seen ?? (f.seen ? h.now(f.seen) : '');
  h.say(`値段と在庫の日時: ${seen ? `${seen}（${o.seen ? '聞いた日時' : 'ファイルの日時。落とした日時と違えば --seen で渡す'}）` : '不明。落とした日時を本人に聞く'}`);
  for (const w of h.warn) h.say(`注意: ${w}`);
  if (!good.length) { h.say('次にすること: 外した理由の多い順に、別のジャンルのファイルを落とすか、基準を見直すかを本人に聞く'); return good; }
  h.say('※ 売れた値段はまだ見ていない。「要る売値」は、これより高く売れないと基準に届かない額。参考上代は、実際に売れる値段ではない');
  for (const { r, p, stock, price, list } of good.slice(0, top)) {
    h.say([`${r.行}行目 ${short(r.商品名)}`, `仕入れ値 ${p.G}円`, `在庫 ${stock}`, `要る売値 ${price ? `${price}円` : '計算できない'}`, ...(list ? [`参考上代 ${list}円`] : []),
      ...(r.品番 ? [`品番 ${short(r.品番, 40)}`] : []), ...(/^https?:\/\//i.test(r.URL ?? '') ? [short(r.URL, 300)] : []),
      ...(f.has('画像') ? [word(r.画像) ? '画像は転載可' : '画像は使えるか未確認'] : []), ...(f.has('販売後注文') && word(r.販売後注文) === null ? ['売れてから買えるか未確認'] : [])].join('　'));
  }
  if (good.length > top) h.say(`ほかに ${good.length - top}件。続きは --last ${Math.min(good.length, top * 2)}`);
  h.say('次にすること: 上から順に、売れた値段と件数を調べる。要る売値より高く売れている物だけ、仕入れ先の画面で今の値段と在庫を見て、1件ずつ calc に渡す');
  return good;
}

// ---- orders: 店の注文の一覧と照らす ----
const CANCEL = /キャンセル|取り?消|cancel|void|refund|返金/i;
const SENT = /発送済|発送完了|出荷済|配送済|^fulfilled$|shipped/i;
const number = (v) => String(v ?? '').normalize('NFKC').trim().replace(/^#/, '');
// 「2026-12-01 03:00:00 +0000」のように時差が付いた日時は、このパソコンの時刻に直す
function when(v, now) {
  const s = String(v ?? '').normalize('NFKC').trim().replace(/^(\d{4})年(\d+)月(\d+)日/, '$1-$2-$3');
  const m = s.match(/^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d(?::\d\d)?)(?:\.\d+)?\s*(Z|[+-]\d\d:?\d\d)$/);
  const d = m && new Date(`${m[1]}T${m[2]}${m[3].replace(/^(.\d\d)(\d\d)$/, '$1:$2')}`);
  return d && !Number.isNaN(d.getTime()) ? now(d) : s;
}
export function orders(o, h) {
  const f = load(o.in, ORDERS, o.map, [['注文番号']], 'どの列が注文番号');
  const groups = new Map();
  for (const r of f.rows) {
    const id = number(r.注文番号);
    if (!id) continue;
    if (!/^[\w-]{1,60}$/.test(id)) fail(`${r.行}行目の注文番号が、番号の形ではありません`, '注文番号の列が合っているかを、見出しで確かめる（中の値は開かない）。違えば --map "注文番号=ファイルの見出し"');
    groups.set(id, [...(groups.get(id) ?? []), r]);
  }
  const mine = h.orders(), has = new Map(mine.map((x) => [number(x.注文番号), x])); // 表にある注文
  const fresh = [], look = [], days = [];
  let same = 0, dropped = 0;
  for (const [id, rows] of groups) {
    const gone = rows.some((r) => !blank(r.取り消した日) || CANCEL.test(r.状態 ?? '') || CANCEL.test(r.支払い ?? '')), sent = rows.every((r) => SENT.test(r.状態 ?? ''));
    const at = h.when(when(rows.map((r) => r.売れた日時).find((v) => !blank(v)), h.now));
    if (at) days.push(at);
    const parts = mine.filter((x) => number(x.注文番号) === id || new RegExp(`^${id}-\\d+$`).test(number(x.注文番号)));
    if (parts.length) {
      const open = parts.filter((x) => !['取り消し', '返金した', '購入者へ連絡した', '仕入れできない'].includes(x.状態));
      if (gone && open.length) look.push(`注文 ${id}: 店では取り消しか返金になっているが、表では「${open[0].状態 || '空'}」。${open[0].状態 === '仕入れ前' ? '仕入れる前なら買わない。「取り消し」を溜める' : 'もう仕入れている。仕入れ先へ返せるかを見る。返金したら「返金した」を溜める'}`);
      else if (!gone && sent && parts.some((x) => ['', '仕入れ前', '仕入れた', '検品した'].includes(x.状態 ?? ''))) look.push(`注文 ${id}: 店では発送済みだが、表では「${parts[0].状態 || '空'}」。送った日、送料と梱包を聞いて「発送した」を溜める`);
      else same += 1;
      continue;
    }
    if (gone) { dropped += 1; continue; } // 溜める前に取り消された注文は、することが無い
    const units = [];
    for (const r of rows) {
      const n = f.has('数') ? h.toNumber(r.数, '個') : 1;
      const product = h.product(r);
      if (!(Number.isInteger(n) && n > 0 && n <= 20)) { units.length = 0; look.push(`注文 ${id}: 数量を読めない。店の画面で見て、1個ずつ「売れた」を溜める`); break; }
      for (let i = 0; i < n; i += 1) units.push({ product, name: r.商品名, price: h.toNumber(String(r.売値 ?? '').normalize('NFKC'), '円') });
    }
    const lent = units.map((u) => mine.find((x) => h.temporary(x.注文番号) && x.状態 !== '取り消し' && u.product && x.商品の番号 === u.product)).find(Boolean);
    if (lent) { look.push(`注文 ${id}: 番号待ちの注文 ${lent.注文番号}（同じ商品 ${lent.商品の番号}）のことかもしれない。本人に聞き、同じなら「番号が分かった」を溜める。違えば「売れた」を溜める`); continue; }
    units.forEach((u, i) => fresh.push({ q: { きっかけ: '売れた', 注文番号: units.length > 1 ? `${id}-${i + 1}` : id, ...(u.product && { 商品の番号: u.product }), ...(u.price !== null && { 売値: u.price }), ...(at && { 売れた日時: at }) }, name: u.name, sent }));
  }
  // ファイルの期間の中で売れたのに、ファイルに無い注文。番号の聞き間違いのおそれ
  days.sort();
  const [from, to] = [days[0], days.at(-1)];
  for (const x of mine) {
    const at = h.when(x.売れた日時), id = number(x.注文番号);
    if (from && at && at > from && at < to && !h.temporary(x.注文番号) && !groups.has(id) && !groups.has(id.replace(/-\d+$/, '')) && !/^（見本）/.test(x.注文番号)) look.push(`注文 ${x.注文番号}: 表にはあるが、ファイルに無い。番号の聞き間違いか、別の店の注文でないかを見る`);
  }
  h.say(`店の注文 ${groups.size}件${from ? `（${from} 〜 ${to}）` : ''}。表と合っている ${same}件、まだ溜めていない ${fresh.length}件、人が見る ${look.length}件${dropped ? `、取り消し済みで溜めなくてよい ${dropped}件` : ''}`);
  for (const t of look) h.say(`  見る: ${t}`);
  for (const { q, name, sent } of fresh) h.say(`  まだ: 注文 ${q.注文番号}　${q.商品の番号 ?? `商品の番号が分からない（${short(name) || '商品名も無い'}）`}　売値 ${q.売値 === undefined ? '不明' : `${q.売値}円`}　${q.売れた日時 ?? '日時不明'}${sent ? '　店では発送済み' : ''}`);
  if (has.size === 0 && fresh.length > 20) h.say('注意: 表に注文がまだ1件も無い。使い始める前の終わった注文まで溜めると、立て替えの合計が狂う。終わった分を除いたファイルにしてもらう');
  if (!fresh.length) h.say(look.length ? '次にすること: 「見る」の注文を、上から1件ずつ本人に聞く' : '次にすること: 無し。全部合っている');
  else if (o.confirm !== 'はい') h.say('次にすること: 「まだ」の注文を本人に見せる。溜めてよければ、同じ命令に --confirm はい を付ける（「売れた」が表に溜まる。仕入れはしない）');
  h.say('お客の名前や住所の列は読んでいない。ファイルの中には残っているので、照らし終わったら本人に消してもらう');
  return o.confirm === 'はい' ? fresh.map((x) => x.q) : [];
}
