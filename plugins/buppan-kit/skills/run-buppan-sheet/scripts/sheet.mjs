#!/usr/bin/env node
// 物販の「設定の表」と「作業の表」を読み書きする。どのAIツールから動かしても同じ結果になるよう、判定はここで行う。
// 開くのは connect で決めた2つの表だけ。書けるのは作業の表の末尾に1行足すことだけ。
// 「頼みごと」は返事をもらった後に足す。「できごと」「価格の記録」「提案」は、普段の作業のついでに溜める（references/tameru.md）。
// 使い方: node sheet.mjs help
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tameru from './tameru.mjs';
import * as toru from './toru.mjs';
import * as tsunagu from './tsunagu.mjs';

const HELP = `使い方:
  status                                   表につながるかを確かめ、次にすることを1つ示す
  connect <設定の表のURL> <作業の表のURL>  使う2つの表を、このパソコンに覚えさせる
  join <招待の合い言葉> --name <呼び名>    管理者からもらった招待で、表とつなぎ方を覚える
  client [--file <接続ファイル>]           ダウンロードした接続ファイルを登録する（中身は見せない）
  login                                    Googleの許可の画面を開き、本人が許可するのを待つ
  me [--name 呼び名] [--genre ジャンル、…] [--min-left 円] [--min-cost 円] [--max-cost 円]
                                           使う人ごとの調整を見る・変える。「なし」で消す
  invite --way <社内/社外も/1人/貼り付け> [--link <接続ファイルの置き場>]
                                           管理者が、使う人に送る招待の文を作る
  folder [--all]                           今のフォルダに案内を置く。頼まれなくても溜まるようになる。--all は全部のフォルダ（本人に聞いてから）
  read <シート名> [--last 件数]            シートを読む（はじめは最後の50件）
  read <シート名> --stdin                  表からコピーした文字を標準入力で受け取り、同じ判定をする
  calc --in <JSONファイルか ->             候補1件の金額と「商品」に貼る行を出す。見た値は「価格の記録」に溜める
  take --in <仕入れ先のCSV> [--site <仕入れ先の名前>] [--to <出品先>] [--last 件数] [--seen <落とした日時>]
                                           仕入れ先の一覧をまとめてふるいにかけ、調べる順に並べる。表には書かない
  orders --in <店の注文のCSV> [--confirm はい]
                                           店の注文と表を照らし、溜め忘れ・取り消し・番号違いを見つける。お客の情報は読まない
      take と orders は、見出しが合わないとき --map "商品名=ファイルの見出し,…" で教える
  log --in <JSONファイルか ->              起きた事や気づきを溜める。続けて起きた事は [ ] で並べる
  log --list                               いつ、何を、どこに溜めるかの基準を見せる
  log --rest                               まだ表に無い記録を送る。送れない分は、貼る行を出す
  status / read / calc / log / request に --from <フォルダ> を足すと手元の各シート名.tsvを読む。
  request --do <すること> --item <商品の番号> --by <頼む人> [--value <新しい値>] [--reason <理由>]
                                           頼みごとの下書きを見せる。まだ書かない
      … --confirm <合い言葉>               見せた下書きのとおりに1行書き、読み直して確かめる
      … --paste --last-id <最後の番号> --shop <店の番号>
                                           書かずに、表へ貼り付ける1行を作る
すること: 非公開で登録 / 説明を直す / 在庫を0にする / 値段を変える / 在庫を増やす`;

// シート名と、2行目の見出しの先頭。ここが違えば、列がずれているとみなして止まる
const BOOKS = {
  settings: {
    label: '設定の表',
    sheets: {
      店の情報: ['番号', '項目', '値', '状態'],
      基準: ['番号', '項目', '対象', '値', '単位', '何に使うか', '状態', '聞く場所', '使い始める日', '決めた人', '最小', '最大'],
      出品先: ['番号', '出品先', '店のURL', '使うか', 'つなぎ方', 'つなげないとき', '画面操作（AIがブラウザを動かす）', '登録したときの状態', '公開を押す人', '手数料の率', '手数料の定額（円）', '状態', '鍵を入れたか', '鍵の期限', '注意', '根拠のURL', '確認日', 'あと何が要るか'],
      見るサイト: ['番号', '名前', 'URL', '役割'],
      組み合わせ: ['番号', '出品先', '仕入れ先', '判定'],
      試算: ['仕入れ値（税抜）', '仕入れ値（税込）', '単価の範囲内か', 'BASEで必要な売値', 'BASEで残る金額'], // 見出しだけ4行目にある
      承認: ['頼みごとの番号', '店の番号', '商品の番号', 'すること', '新しい値'],
      文章の型: ['番号', '使う場面', '型'],
      認めた気づき: ['番号', '場面', '学び', '根拠', '見直す日', '認めた人'],
      必要な版: ['プラグインの名前', '版', '必ず更新するか', '配った日'],
      変更の記録: ['記録の番号', '日時', '変えた番号', '前の値', '新しい値'],
    },
  },
  work: {
    label: '作業の表',
    sheets: {
      商品: ['番号', '商品名', 'ジャンル', '仕入れ先', '仕入れ先のURL', '出品先', '仕入れ値（税抜）', '売れた値段（真ん中の値）', '売れた記録の件数', '相場の出どころ', '売値の案（税込）', '送料と梱包', '広告費などの見込み', '手数料の率', '手数料の定額', '残る金額', '使った基準', '残す金額の基準', '結果', '画像を使ってよいか', '在庫', '最低注文額', '状態', '担当者', '承認した人', '調べた日時', '店の番号', '消費税の納め方', '割合（%）', '消費税の見込み', '差額（税込同士）', '残す金額の数え方', '必要な件数', '今の最安値（税込）', '説明文', '画像の置き場', '承認した日時', '承認した売値', '店の商品番号', '店で確かめた日時', 'メモ'],
      頼みごと: ['番号', '頼んだ日時', '店の番号', '商品の番号', 'すること', '新しい値', '理由', '頼んだ人', '承認が要るか', '状態', '実行した日時', '結果'],
      注文: ['注文番号', '商品の番号', '売れた日時'],
      価格の記録: ['日時', '商品の番号', '仕入れ値（税抜）', '在庫', '読めたか'],
      お知らせ: ['日時', '何が起きたか', '商品の番号'],
      提案: ['日時', '書いた人', '種類', '内容'],
      できごと: tameru.HEADS.できごと.slice(0, 8),
    },
  },
};
// value: none=値は要らない / text=文 / int=1以上の整数 / 数=その値に決まる
const ACTIONS = {
  非公開で登録: { value: 'none' },
  説明を直す: { value: 'text' },
  在庫を0にする: { value: 0 },
  値段を変える: { value: 'int', approval: true },
  在庫を増やす: { value: 'int', approval: true },
};

class Stop extends Error {
  constructor(message, next, code = 1, missing = false) { super(message); Object.assign(this, { next, code, missing }); }
}
const USAGE = 2, NOT_CONNECTED = 3, ASK = 4;

// ---- このパソコンの設定 ----
const { configDir } = tsunagu;
const configFile = () => join(configDir(), 'sheets.json');
function loadConfig() {
  if (!existsSync(configFile())) return null;
  try {
    const c = JSON.parse(readFileSync(configFile(), 'utf8'));
    if (c.settings && c.work) return c;
  } catch { /* 下でまとめて伝える */ }
  throw new Stop(`覚えている表の情報を読めません: ${configFile()}`, 'connect をやり直す', NOT_CONNECTED);
}
export function sheetId(url) {
  const id = String(url).match(/\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/)?.[1]
    ?? String(url).match(/^[A-Za-z0-9_-]{30,}$/)?.[0];
  if (!id) throw new Stop(`スプレッドシートのURLではありません: ${url}`, '表を開いたときの、https://docs.google.com/spreadsheets/d/ で始まるURLを渡す', USAGE);
  return id;
}

// ---- gwscli（Google公式のコマンド） ----
function findGwscli() {
  if (process.env.BUPPAN_GWSCLI) return { file: process.env.BUPPAN_GWSCLI, show: 'gwscli' };
  const exe = process.platform === 'win32' ? 'gwscli.exe' : 'gwscli'; // Windows の .cmd は値の引用が崩れるので使わない
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir && existsSync(join(dir, exe))) return { file: join(dir, exe), show: 'gwscli' };
  }
  const npm = join(homedir(), '.gwscli', 'npm');
  const places = [join(homedir(), '.local', 'bin', exe), join(homedir(), 'bin', exe),
    ...(existsSync(npm) ? readdirSync(npm).map((d) => join(npm, d, exe)) : [])];
  const file = places.find((f) => existsSync(f));
  return file ? { file, show: `"${file}"` } : null;
}
function gws(args, input) {
  const g = findGwscli();
  if (!g) throw new Stop('gwscli（Google公式のコマンド）が入っていません', 'references/setup.md の「1. gwscli を入れる」', NOT_CONNECTED);
  const js = /\.m?js$/.test(g.file); // テスト用の代役
  const r = spawnSync(js ? process.execPath : g.file, js ? [g.file, ...args] : args, { encoding: 'utf8', input, timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
  if (r.error?.code === 'ETIMEDOUT') throw new Stop('Googleから60秒返事がありません', '通信が許可されているかを確かめ、もう一度試す', NOT_CONNECTED);
  if (r.error) throw new Stop(`gwscli を動かせません（${r.error.code}）`, '通信やコマンドの実行が許可されているかを確かめる', NOT_CONNECTED);
  return { status: r.status, text: `${r.stdout ?? ''}`.trim(), err: `${r.stderr ?? ''}`.trim(), show: g.show };
}
// 使っている人のメールアドレスが出ることがあるので、伏せてから見せる
const hide = (s) => s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '（メールアドレス）').slice(0, 400);
function nextStep(said) {
  if (/unable to parse range/i.test(said)) return 'そのシートが表に無い。設定の表と作業の表のURLが逆でないか、シートの名前が変わっていないかを確かめる';
  // 通信の失敗の文にも token という語が入るので、ログインより先に見分ける
  if (/dial tcp|no such host|connection (refused|reset)|network is|i\/o timeout|deadline exceeded|operation not permitted|proxyconnect|tls handshake/i.test(said)) return '通信できていない。コマンドの通信を許可して、もう一度動かす';
  const step = tsunagu.authStep(said);
  if (step) return step;
  if (/credential|log ?in|token|unauthenticated/i.test(said)) return tsunagu.nextOf(loadConfig());
  if (/permission|403|not found|404/i.test(said)) return 'ログインしたGoogleのアカウントに、その表が共有されているかを確かめる';
  return '前に読んだ値で続けず、時間をおいてもう一度試す';
}
function parse(r, what) {
  let j = null;
  try { j = JSON.parse(r.text); } catch { /* 文だけのエラー */ }
  const said = j?.content?.[0]?.text ?? (r.err || r.text);
  if (r.status !== 0 || j?.isError || !j) {
    const next = nextStep(said);
    throw new Stop(`${what}: 失敗しました。Googleの返事: ${hide(said) || '（なし）'}`, next, NOT_CONNECTED, /unable to parse range/i.test(said));
  }
  return j;
}
function findRange(j) {
  if (!j || typeof j !== 'object') return null;
  if (Array.isArray(j.values) || typeof j.range === 'string') return j;
  for (const c of [j.structuredContent, j.content, ...(Array.isArray(j.content) ? j.content : [])]) {
    const hit = findRange(typeof c?.text === 'string' ? tryJson(c.text) : c);
    if (hit) return hit;
  }
  return null;
}
const tryJson = (s) => { try { return JSON.parse(s); } catch { return null; } };
function getRows(id, name) {
  const found = findRange(parse(gws(['sheets', 'get_values', '--spreadsheetId', id, '--range', name]), `「${name}」を読む`));
  if (!found) throw new Stop(`「${name}」の返事の形が、知っている形と違います`, 'gwscli の使い方が変わった見込み。プラグインの管理者に伝える', NOT_CONNECTED);
  return (found.values ?? []).map((r) => r.map((c) => (c === null || c === undefined ? '' : typeof c === 'string' ? c.trim() : c)));
}

// ---- 読む・判定する ----
const bookOf = (name) => Object.keys(BOOKS).find((b) => Object.hasOwn(BOOKS[b].sheets, name));
// 「注文」の合計と取り置きに使う列。順は店ごとに違ってよいが、名前が違うと0件と数えてしまう
const ORDER_COLUMNS = ['商品の番号', '店の番号', '状態', '仕入れた日', '実際の仕入れ値（税抜）', '入金した日', '仕入れ直前の値段（税抜）', '仕入れてよいと答えた人', '検品した日', '発送した日', '返金した金額'];
const headLine = (name) => (name === '試算' ? 4 : 2);
function checkHeader(name, rows) {
  const want = BOOKS[bookOf(name)].sheets[name];
  const line = headLine(name);
  const got = rows[line - 1] ?? [];
  const odd = (name === '注文' ? ORDER_COLUMNS : []).filter((h) => got.filter((g) => g === h).length !== 1);
  if (odd.length && got.length) {
    const ids = rows.slice(2).map((r) => cell(r[0])).filter(Boolean);
    const why = odd.map((h) => `「${h}」が${got.includes(h) ? '2つ以上ある' : '無い'}`).join('、');
    throw new Stop(`「注文」の2行目に、${why}。仕入れの合計を数えられません${ids.length ? '（注文番号 ' + ids.join('、') + '）' : ''}`,
      '上限までの残りは分からないものとして、買わずに、見出しをその名前で1つだけに直してもらう', ASK);
  }
  const bad = want.findIndex((h, i) => got[i] !== h);
  if (bad !== -1) throw new Stop(`「${name}」の${line}行目の見出しが違います。${bad + 1}列目は「${want[bad]}」のはずが「${got[bad] ?? ''}」です`, '列がずれているおそれがあるので、使わずに、表の見出しを直してもらう', ASK, rows.flat().every(blank));
}
const blank = (v) => v === '' || v === undefined || v === null;
// 単位は列ごとに許す。途中の文字を消して別の数にしない。
export function toNumber(v, unit = '') {
  const s = String(v ?? '').trim().replace(/[０-９，．％￥]/g, (c) => c.normalize('NFKC'));
  const m = s.match(/^(¥)?(-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)(円|%|件|日|分|回|個)?$/);
  if (!m || (m[1] && (unit !== '円' || m[3])) || (m[3] && m[3] !== unit)) return null;
  const value = Number(m[2].replaceAll(',', ''));
  return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER ? value : null;
}
const yen = (v) => {
  const n = toNumber(v, '円');
  return Number.isSafeInteger(n) ? n : null;
};
// 税込を1.1で割ると小数になる。1円未満は四捨五入する
const bare = (v) => { const n = toNumber(v, '円'); return n === null ? null : Math.round(n); };
function rate(v) {
  const n = toNumber(v, '%');
  if (n === null) return null;
  const value = /[%％]$/.test(v) ? n / 100 : n;
  return value >= 0 && value < 1 ? value : null;
}
export const now = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
function dateTime(v, onlyDay = false) {
  const m = String(v).match(/^(\d{4})([-/])(\d\d?)\2(\d\d?)(?:[ T](\d\d?):(\d\d)(?::(\d\d))?)?$/);
  if (!m || (!onlyDay && !m[5])) return null;
  const parts = [m[1], m[3], m[4], m[5] || 0, m[6] || 0, m[7] || 0].map(Number);
  const [y, month, d, h, min, sec] = parts;
  const date = new Date(y, month - 1, d, h, min, sec);
  const actual = [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()];
  if (parts.some((n, i) => n !== actual[i])) return null;
  return date;
}
const day = (v) => {
  const date = dateTime(String(v).replace(/^(\d{4})年(\d+)月(\d+)日$/, '$1-$2-$3'), true);
  return date && now(date).slice(0, 10);
};
const CHOICES = { K07: ['はい', 'いいえ'], K19: ['はい', 'いいえ'], K22: ['実額', '割合'], K24: ['残る金額', '差額'] };
export function judge(rows, today = now().slice(0, 10)) {
  const list = rows.slice(2).filter((r) => !blank(r[0])).map((r) => {
    const [id, item, scope, value, unit, , state, , from, , min, max] = r;
    const out = { id, item, scope: scope ?? '', value: value ?? '', unit: unit ?? '', state: state ?? '' };
    const ask = (why) => ({ ...out, use: '聞く', why });
    if (state === '未定' && blank(value)) return { ...out, use: '試算だけ', why: 'まだ未定' };
    if (blank(value)) return ask('値が空');
    const choices = Object.hasOwn(CHOICES, id) && CHOICES[id];
    if (choices) { if (!choices.includes(value)) return ask(`「${unit}」のどれでもない`); }
    else if (unit !== '名前') {
      const n = toNumber(value, unit);
      if (n === null || (['円', '日', '件', '回', '分', '個'].includes(unit) && !Number.isSafeInteger(n))) return ask('数として読めない');
      if (!blank(min) && toNumber(min, unit) === null || !blank(max) && toNumber(max, unit) === null) return ask('最小か最大が数として読めない');
      if ((!blank(min) && n < toNumber(min, unit)) || (!blank(max) && n > toNumber(max, unit))) return ask(`最小${min}〜最大${max}の外`);
      out.number = n;
    }
    if (!blank(from)) {
      if (!day(from)) return ask('使い始める日が読めない');
      if (day(from) > today) return ask(`使い始める日（${day(from)}）の前`);
    }
    if (state === '未定') return { ...out, use: '試算だけ', why: 'まだ未定' };
    if (state === '仮') return { ...out, use: '試算だけ', why: 'まだ仮の値' };
    if (state !== '確認済み') return ask('状態を確かめる');
    return { ...out, use: '判断に使える', why: '' };
  });
  const again = (o, why) => Object.assign(o, { use: '聞く', why });
  // 同じ番号でも対象が違えば、別の基準として扱える
  for (const o of list) if (list.filter((p) => p.id === o.id && p.scope === o.scope).length > 1) again(o, '同じ番号と対象の行が2つある');
  for (const low of list.filter((o) => o.id === 'K01')) {
    const high = list.find((o) => o.id === 'K02' && o.scope === low.scope);
    if (high && low.number > high.number) { again(low, '下限が上限より大きい'); again(high, '下限が上限より大きい'); }
  }
  return list;
}
// 計算済みの金額を判断に使えるか。表が示す状態に加えて、つながっていれば計算の元の基準も見る
const USED = ['K01', 'K02', 'K03', 'K05', 'K06', 'K07', 'K22', 'K23', 'K24'];
const RANK = ['判断に使える', '試算だけ', '聞く'];
const worse = (a, b) => (RANK.indexOf(a.use) >= RANK.indexOf(b.use) ? a : b);
function trialState(rows) {
  const at = rows.findIndex((r) => r[0] === '計算に使った値');
  const said = String(at < 0 ? '' : rows[at + 1]?.[0] ?? '');
  if (said.startsWith('基準はすべて確認済み')) return { use: '判断に使える', why: '' };
  if (said.startsWith('仮か未定')) return { use: '試算だけ', why: '計算の元に、仮か未定の値がある' };
  return { use: '聞く', why: '「計算に使った値」の状態を読めない' };

}

// 改行やタブを含むセルは、コピーすると "…" で囲まれる。囲みの中では行を分けない
export function tableText(text) {
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const rows = [[]], one = /"((?:[^"]|"")*)"(?=[\t\n]|$)|[^\t\n]*/y;
  for (let at = 0; ;) {
    one.lastIndex = at;
    const [raw, inner] = one.exec(s);
    rows.at(-1).push((/[\t\n]|""/.test(inner ?? '') ? inner.replaceAll('""', '"') : raw).trim());
    at += raw.length;
    if (at >= s.length) return rows;
    if (s[at] === '\n') rows.push([]);
    at += 1;
  }
}
// ---- 普段の作業のついでに溜める（決まりは references/tameru.md、中身は tameru.mjs） ----
const same = (a, b) => {
  const plain = (v) => (blank(v) ? '' : dateTime(v, true)?.getTime() ?? toNumber(v, '円') ?? toNumber(v, '個') ?? String(v));
  return plain(a) === plain(b);
};
// 控えを重ねた物を渡すと、控えが「表に届いた」ように見えて消えるので、いつも表そのものを読む
function store(o, reader) {
  const work = o.from ? '' : needConfig().work, read = reader.plain ?? reader;
  let shop = ''; if (o.from) try { shop = infoRow(read('店の情報'), 'N01')[2] ?? ''; } catch { /* 店が分からない間の控えは 'from' だけで持つ */ }
  const key = work || (shop ? `from:${shop}` : 'from');
  return {
    // 貼り付けのフォルダを別の店に使い回しても、前の店の控えを出さない
    from: o.from, key, mine: (r) => r.key === key || (shop !== '' && r.key === 'from' && [undefined, '', shop].includes(r.rec?.店の番号)), read, same, day, time: (v) => dateTime(v, true)?.getTime() ?? NaN, now, say: (s) => console.log(s),
    boxes: o.from ? [join(o.from, 'buppan-控え')] : [join(configDir(), '控え'), join(process.cwd(), 'buppan-控え')],
    append: (name, row) => parse(gws(['sheets', 'append_values', '--spreadsheetId', work, '--range', `${name}!A2`, '--values', JSON.stringify([row])]), `「${name}」に足す`),
  };
}
const isSample = (readTable) => { const i = readTable('店の情報'); return /^作り物の見本/.test(i[0]?.[0] ?? '') || infoRow(i, 'N01')[2] === 'SHOP-99'; };
// 記録の失敗で、本来の作業を失敗にしない
function aside(work) {
  try { work(); } catch (e) { console.log(`記録だけできなかった（${hide(String(e.message))}）。上の結果は使ってよい。`); }
}
function keepSeen(o, readTable, input, p, result, known, limit) {
  if (isSample(readTable)) { console.log('溜めていない: 見本のため'); return; }
  if (blank(input.Z)) { console.log('溜めていない: 調べた日時が無い。もしもの計算なら、このままでよい。見た値なら、調べた日時を足して渡し直す'); return; }
  const at = dateTime(p.Z), place = blank(p.E) ? p.D : p.E;
  if (!at || at > new Date()) { console.log('溜めていない: 調べた日時が読めないか未来。2027-01-31 09:30 の形で渡し直す'); return; }
  if (blank(place)) { console.log('溜めていない: どこで見た値か分からない。仕入れ先のURLか名前を足して渡し直す'); return; }
  checkText('商品名', String(p.B ?? '')); checkText('仕入れ先', String(place));
  const cost = yen(input.G), stock = toNumber(input.U, '個');
  tameru.keepPrice(store(o, readTable), {
    日時: now(at), 商品の番号: known ? p.A : '', '仕入れ値（税抜）': cost ?? '', 在庫: stock ?? '不明', 読めたか: stock === 0 || (cost !== null && stock !== null) ? 'はい' : 'いいえ', 取った場所: place,
    商品名: p.B ?? '', 売値の案: p.K ?? '', 残る金額: result.m.left ?? '', 判定: result.use, 理由: result.reasons.join('、'),
  }, `${known ? p.A : cell(p.B)} 仕入れ値 ${cost ?? '不明'}・在庫 ${stock ?? '不明'}・${result.use}`, blank(p.E) ? 0 : limit); // 店の名前だけでは、同じ商品が続けて読めないのか分からない
}
function keepUnread(o, readTable, input) {
  try { if (isSample(readTable)) return; } catch (e) { if (!(e instanceof Stop)) throw e; }
  const at = dateTime(input.Z), place = [input.E, input.D].find((v) => !blank(v)) ?? '';
  if (blank(input.Z) || !at || at > new Date() || (blank(input.A) && blank(place))) return;
  const cost = yen(input.G), stock = toNumber(input.U, '個');
  tameru.keepPrice(store(o, readTable), {
    日時: now(at), 商品の番号: input.A ?? '', '仕入れ値（税抜）': cost ?? '', 在庫: stock ?? '不明', 読めたか: stock === 0 || (cost !== null && stock !== null) ? 'はい' : 'いいえ', 取った場所: place,
    商品名: input.B ?? '', 売値の案: '', 残る金額: '', 判定: '', 理由: '表を読めず、計算できていない',
  }, `${input.A || cell(input.B)} 仕入れ値 ${cost ?? '不明'}・在庫 ${stock ?? '不明'}`, 0);
}
// 「注文」の式と同じ計算。式の無い行と、記録を重ねて値が変わった行だけを直す
function settle(orders, readTable) {
  const head = orders[1], left = head.indexOf('実際に残った金額'), taxAt = head.indexOf('消費税の見込み');
  if (left < 0) return orders;
  let goods = null;
  for (const r of orders.slice(2)) {
    if (!blank(r[left]) && !orders.touched?.has(String(r[0]))) continue;
    const get = (h) => orderValue(head, r, h), [price, cost, fee, ship, other] = ['売値', '実際の仕入れ値（税抜）', '店の手数料（実際）', '送料と梱包（実際）', 'その他の費用'].map((h) => yen(get(h)));
    const refund = blank(get('返金した金額')) ? 0 : yen(get('返金した金額'));
    if ([price, cost, fee, ship, other, refund].includes(null) || (get('状態') === '返金した' && blank(get('返金した金額')))) continue;
    try { goods ??= readTable('商品').slice(2); } catch (e) { if (!e.missing) throw e; r[left] = ''; continue; } // 税の数え方が分からないので、古い金額を見せない
    const p = productOf(unique(goods.filter((g) => g[0] === get('商品の番号'))));
    const before = price - refund - fee - cost * 1.1 - ship - other, share = toNumber(p.AC, '%');
    const tax = p.AB === '実額' ? before / 11 : p.AB === '割合' && share !== null ? (price - refund) * share / 1100 : p.AB === '納めない' ? 0 : null;
    if (tax === null) continue;
    r[left] = Math.floor(round4(before - tax));
    if (taxAt >= 0) r[taxAt] = Math.round(tax);
  }
  return orders;
}
// 数と日付は、表に入れる前に読めるかを確かめて形をそろえる
function eventOf(q) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) throw new Stop('記録する事を読めません', '1つの事を { } で囲む。続けて起きた事は [ ] で並べる', USAGE);
  const out = {};
  for (const [h, v] of Object.entries(q)) {
    if (blank(v)) continue;
    if (!['string', 'number'].includes(typeof v)) throw new Stop(`${h}が読めません`, '文字か数を1つ渡す', USAGE);
    const text = String(v).trim();
    if (q.きっかけ === '訂正' && text === '消す' && [...tameru.MONEY, ...tameru.DAYS, '仕入れ直前の在庫'].includes(h)) out[h] = text;
    else if (tameru.MONEY.includes(h) || h === '仕入れ直前の在庫') {
      out[h] = h === '仕入れ直前の在庫' ? toNumber(text, '個') : h.endsWith('（税抜）') ? bare(text) : yen(text);
      if (!Number.isSafeInteger(out[h]) || out[h] < 0) throw new Stop(`${h}「${hide(text)}」が、0以上の整数ではありません`, '推測で直さず、正しい値を聞く', ASK);
    } else if (tameru.DAYS.includes(h)) {
      const at = h.endsWith('日時') && dateTime(text) ? now(dateTime(text)) : day(text);
      if (!at || dateTime(at, true) > new Date()) throw new Stop(`${h}「${hide(text)}」が、読めないか未来です`, '2027-01-31 の形で渡す。これからする事は溜めない', ASK);
      out[h] = at;
    } else {
      out[h] = noAddress(h, checkText(h, text, !['注文番号', '仮の番号'].includes(h)));
      if (!['注文番号', '仮の番号', '商品の番号', '店の番号', '言った人', '仕入れてよいと答えた人', '仕入れ先のURL'].includes(h)) noBuyer(h, text);
    }
  }
  return out;
}
const rulesOf = () => tameru.rules(join(dirname(fileURLToPath(import.meta.url)), '../references/tameru.md'));
// 溜めるときに照らす物。見本なら null
function logContext(plain) {
  if (isSample(plain)) return null;
  const shop = infoRow(plain('店の情報'), 'N01')[2];
  if (blank(shop)) throw new Stop('店の番号 N01 が空か重複しています', '店の情報を確かめる', ASK);
  const goods = plain('商品').slice(2), k05 = unique(judge(plain('基準')).filter((r) => r.id === 'K05' && (!r.scope || r.scope === '全体')));
  return {
    shop, raw: plain('注文'), limits: { K05: k05.number }, settle: (rows) => settle(rows, plain),
    product: (id) => { const r = unique(goods.filter((g) => g[0] === id)); return r.length ? { url: r[4], ship: yen(r[headers.indexOf('送料と梱包')]) } : null; },
  };
}
// 表を読めない間に控えた話を、先に溜める。読めないままなら止まる。抜けたまま、合計を少なく見せないため
function catchUp(o, plain) {
  const t = store(o, plain), waiting = tameru.held(t);
  if (!waiting.length) return;
  const ctx = logContext(plain), all = rulesOf();
  for (const r of waiting) tameru.release(t, all, r, ctx);
}
function logCommand(o) {
  const all = rulesOf();
  if (o.list) {
    for (const r of all) console.log(`${r.what}\t行き先: ${r.to}\t要る値: ${r.need.join('・') || 'なし'}\t溜めないとき: ${r.skip || 'なし'}`);
    return;
  }
  const plain = plainReader(o), t = store(o, plain);
  if (o.rest) { catchUp(o, plain); tameru.rest(t); return; }
  if (!o.in) throw new Stop('溜める事がありません', 'log --in ファイル名 または --in - を付ける。言葉の一覧は log --list', USAGE);
  let said;
  try { said = JSON.parse(readFileSync(o.in === '-' ? 0 : o.in, 'utf8')); } catch { throw new Stop('記録する事を読めません', '--in で1件のJSONファイルか - を指定する。言葉の一覧は log --list', USAGE); }
  logAll(o, all, plain, said);
}
function logAll(o, all, plain, said) {
  const t = store(o, plain);
  // 1件がだめでも、ほかは溜める
  const list = [], failed = [];
  const each = (q, work) => {
    try { return work(); } catch (e) {
      if (!(e instanceof Stop) && !e.next) throw e;
      failed.push({ text: `${[q?.きっかけ ?? '記録', q?.注文番号 ?? q?.商品の番号].filter(Boolean).map((v) => hide(String(v))).join(' ')}: ${e.message}`, next: e.next, code: e.code ?? ASK });
      return null;
    }
  };
  const { 名前: speaker } = tsunagu.me();
  const named = (x) => (speaker && x && typeof x === 'object' && blank(x.言った人) ? { ...x, 言った人: speaker } : x);
  for (const q of (Array.isArray(said) ? said : [said]).map(named)) each(q, () => { const x = eventOf(q); tameru.check(all, x); list.push(x); });
  let ctx, why = '';
  try { ctx = logContext(plain); if (ctx) catchUp(o, plain); } catch (e) { if (!(e instanceof Stop)) throw e; why = e; }
  if (ctx === null) console.log('溜めていない: 見本のため');
  else for (const q of list) {
    if (!why) each(q, () => { try { tameru.log(t, all, q, ctx); } catch (e) { if (!(e instanceof Stop)) throw e; why = e; } });
    if (why) tameru.hold(t, q, hide(why.message));
  }
  if (why) console.log(`次にすること: ${why.next}`);
  if (failed.length) throw new Stop(`${failed.length}件は溜まっていない。${failed.map((x) => x.text).join(' ／ ')}`, [...new Set(failed.map((x) => x.next))].join(' ／ '), failed[0].code);
}
// 「注文」は、溜めた「できごと」を重ねた今の姿で渡す。ほかの溜める表には、まだ届いていない控えを足す
function tableReader(o) {
  const plain = plainReader(o);
  let orders;
  const read = (name, again) => {
    if (name === '注文') {
      if (!orders) { catchUp(o, plain); orders = settle(tameru.overlay(store(o, plain), plain(name)), plain); }
      return orders;
    }
    return Object.hasOwn(tameru.HEADS, name) ? tameru.withBox(store(o, plain), name, () => plain(name, again)) : plain(name, again);
  };
  return Object.assign(read, { plain });
}
function plainReader(o) {
  const cache = new Map();
  return (name, again) => {
    if (!again && cache.has(name)) return cache.get(name);
    let rows;
    if (o.from) {
      const path = join(o.from, name + '.tsv');
      if (!existsSync(path)) throw new Stop(`${path} がありません`,
        `${name === '試算' ? '売値の計算は calc でできる。この表も見るなら、' : ''}${BOOKS[bookOf(name)].label}の「${name}」を説明の1行目・見出しから最終行までコピーし、タブ区切りで ${path} に保存する`, ASK, true);
      try { rows = tableText(readFileSync(path, 'utf8')); }
      catch { throw new Stop(path + ' を読めません', '文字のファイルとして開けるか確かめる', ASK); }
    } else {
      rows = getRows(needConfig()[bookOf(name)], name);
    }
    checkHeader(name, rows);
    cache.set(name, rows);
    return rows;
  };
}

const headers = BOOKS.work.sheets.商品;
const productNumbers = {
  G: yen, H: yen, I: (v) => toNumber(v, '件'), K: yen, L: yen, M: yen, N: rate, O: yen, R: yen,
  U: (v) => toNumber(v, '個'), V: yen, AC: (v) => toNumber(v, '%'), AG: (v) => toNumber(v, '件'), AH: yen, AL: yen,
};
const columns = headers.map((_, i) => (i >= 26 ? 'A' : '') + String.fromCharCode(65 + i % 26));
const productOf = (row) => Object.fromEntries(columns.map((key, i) => [key, row[i] ?? '']));
const unique = (rows) => rows.length === 1 ? rows[0] : [];
const infoRow = (info, id) => unique(info.slice(2).filter((r) => r[0] === id));
function settings(readTable, goods) {
  const info = readTable('店の情報');
  const ids = new Set(), duplicates = new Set();
  for (const [id] of goods.slice(2)) {
    if (ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  return {
    shop: infoRow(info, 'N01')[2], duplicates, rules: judge(readTable('基準')),
    stores: readTable('出品先').slice(2), pairs: readTable('組み合わせ').slice(2),
    sites: readTable('見るサイト').slice(2), records: priceRecords(readTable),
  };
}
// 「価格の記録」は、シートが無いか、まっさらな店もある
function priceRecords(readTable) {
  try { return readTable('価格の記録').slice(2); } catch (e) { if (e.missing) return []; throw e; }
}
// 同じ分に調べた記録は前後が分からないため、最新の時刻の行は全部見る。
function newerRecord(records, p) {
  const mine = records.filter((r) => r[1] === p.A).map((r) => ({ r, at: dateTime(r[0]) }));
  const reasons = [];
  let stopFirst = false, costChanged = false;
  const checked = dateTime(p.Z), current = Date.now();
  const latest = mine.reduce((last, { at }) => at && at <= current ? Math.max(last, at) : last, Number(checked));
  const stock = toNumber(p.U, '個');
  for (const { r, at } of mine) {
    if (!at || at > current) {
      reasons.push(`「価格の記録」に、この商品の日時が読めないか未来の行がある（${cell(r[0]) || '空'}）`);
      continue;
    }
    if (at.getTime() !== latest) continue;
    const count = toNumber(r[3], '個'), why = [];
    if (r[4] !== 'はい') why.push('読めていない');
    if (!Number.isSafeInteger(count) || count <= 0) {
      why.push(count === 0 ? '在庫が0' : '在庫が不明');
      stopFirst = true;
    } else if (count < stock) why.push(`在庫が「商品」の${stock}個より少ない（${count}個）`);
    if (yen(r[2]) !== yen(p.G)) {
      why.push('仕入れ値が「商品」と違う');
      costChanged = true;
    }
    if (why.length) reasons.push(`「価格の記録」の行（${r[0]}）では、${why.join('・')}。仕入れ先を見直し、「商品」を直す`);
  }
  return { reasons, stopFirst, costChanged };
}

// 仕入れ先のURLが「見るサイト」のどの行の物か。いくつも当てはまれば、一番細かく合う行を選ぶ
const place = (v) => {
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return { host: u.hostname.replace(/^www\./, ''), path: u.pathname.replace(/\/*$/, '/') };
  } catch { return null; }
};
function sitesAt(sites, url) {
  const at = place(url);
  const hits = sites.map((r) => ({ name: r[1], ...(blank(r[2]) ? null : place(r[2])) }))
    .filter((s) => at && s.host && (at.host === s.host || at.host.endsWith('.' + s.host)) && at.path.startsWith(s.path))
    .sort((a, b) => b.host.length - a.host.length || b.path.length - a.path.length);
  return hits.filter((s) => s.host === hits[0].host && s.path === hits[0].path).map((s) => s.name);
}

function standards(ctx, p) {
  const rules = {}, used = [];
  for (const id of [...USED, 'K04', 'K12', 'K14', 'K15']) {
    const rows = ctx.rules.filter((r) => r.id === id);
    const local = rows.filter((r) => [p.C, p.D, p.F].includes(r.scope) && r.scope);
    const rule = unique(local.length ? local : rows.filter((r) => !r.scope || r.scope === '全体'));
    rules[id] = ['K07', 'K22', 'K24'].includes(id) ? rule.value : rule.number;
    if (id === 'K22' && rules.K07 === 'いいえ') continue;
    if (id === 'K23' && (rules.K07 !== 'はい' || rules.K22 !== '割合')) continue;
    used.push(rule.id ? rule : { id, use: '聞く', why: '値が無いか重複' });
  }
  const store = unique(ctx.stores.filter((r) => r[1] === p.F));
  const method = rules.K07 === 'いいえ' ? '納めない' : rules.K07 === 'はい' ? rules.K22 : '';
  const copy = {
    L: rules.K05, M: rules.K06, N: rate(store[9]), O: yen(store[10]), R: rules.K03,
    AB: method, AC: method === '割合' ? rules.K23 : '', AF: rules.K24, AG: rules.K12,
  };
  // 送料と広告費は、商品ごとの見込みが高ければそちらを使う。
  for (const col of ['L', 'M']) {
    const cost = yen(p[col]);
    if (Number.isSafeInteger(copy[col]) && cost > copy[col]) copy[col] = cost;
  }
  return { rules, used, store, copy };
}

// 表と同じく、中間の税額は丸めない。
const round4 = (v) => Math.sign(v) * Math.round(Math.abs(v) * 10000 + Math.abs(v) * Number.EPSILON * 10000) / 10000;
function money(p, price, target) {
  const cost = yen(p.G), shipping = yen(p.L), ads = yen(p.M), fee = yen(p.O), fraction = rate(p.N);
  const taxRate = p.AB === '割合' ? toNumber(p.AC, '%') : 0;
  const out = { price, gap: null, left: null, needGap: null, needLeft: null };
  if (cost === null || cost < 0) return out;
  const buy = cost * 1.1;
  if (price > 0) out.gap = Math.floor(round4(price - buy));
  if (Number.isSafeInteger(target) && target >= 0) out.needGap = Math.ceil(round4(buy + target));
  if (![shipping, ads, fee, fraction, taxRate].every((v) => v !== null && v >= 0)
      || taxRate > 100 || !['実額', '割合', '納めない'].includes(p.AB)) return out;
  const fixed = buy + shipping + ads + fee;
  const net = 1 - fraction - taxRate / 1100;
  if (price > 0) {
    const before = price * (1 - fraction) - fixed;
    const tax = p.AB === '実額' ? before / 11 : price * taxRate / 1100;
    out.left = Math.floor(round4(before - tax));
  }
  if (net > 0 && out.needGap !== null) {
    out.needLeft = Math.ceil(round4((fixed + target * (p.AB === '実額' ? 1.1 : 1)) / net));
  }
  return out;
}
// 表に入れる売値の案。数え方がどちらでも、赤字にならず、利益の割合（K04）にも届く額にする
function suggest(p, k) {
  const share = Math.ceil(round4((yen(p.G) ?? 0) * (k.K04 > 0 ? k.K04 : 0) / 100));
  if (k.K24 === '差額') return Math.max(money(p, null, k.K03).needGap, money(p, null, share).needLeft) || null;
  return k.K24 === '残る金額' ? money(p, null, Math.max(k.K03, share)).needLeft : null;
}
const amount = (n) => Number.isSafeInteger(n) ? `${n}円` : '計算できません';
const amounts = (m) => `差額 ${amount(m.gap)}、残る金額 ${amount(m.left)}`;
const verdict = (v) => `判定: ${v.use}${v.reasons.length ? '（' + v.reasons.join('、') + '）' : ''}`;

function evaluate(ctx, p, { price = yen(p.K), editing = false, asked = [], selling = false } = {}) {
  const { rules: k, used, store, copy } = standards(ctx, p);
  const ask = [...asked], reject = [], trial = [], old = [];
  for (const rule of used) {
    if (rule.id === 'K15' && !editing) continue;
    if (rule.use === '試算だけ') trial.push(`基準の ${rule.id}: ${rule.why}`);
    if (rule.use === '聞く') ask.push(`基準の ${rule.id}: ${rule.why}`);
  }
  for (const col of ['A', 'B', 'D', 'E', 'F', 'J', 'Q', 'AA']) {
    if (blank(p[col]) || /^#/.test(p[col])) ask.push(headers[columns.indexOf(col)] + 'が空か読めない');
  }
  if (/仮|未定/.test(p.Q)) trial.push('仮か未定の基準で計算した');
  if (ctx.duplicates.has(p.A)) ask.push('商品の番号が重複');
  if (blank(ctx.shop) || p.AA !== ctx.shop) ask.push('店の番号がN01と違うか未設定');

  const cost = yen(p.G), stock = toNumber(p.U, '個'), minimum = yen(p.V);
  const median = yen(p.H), count = toNumber(p.I, '件'), lowest = yen(p.AH);
  if (!(cost > 0)) ask.push('仕入れ値が空か読めない');
  else {
    if (cost < k.K01 || cost > k.K02) reject.push('仕入れ値がK01〜K02の外');
    if (minimum !== null && cost < minimum) reject.push('最低注文額に届かない');
  }
  if (minimum === null || minimum < 0) ask.push('最低注文額が空か読めない（無ければ0）');
  const unknownStock = !Number.isSafeInteger(stock) || stock < 0;
  if (stock === 0) reject.push('在庫なし');
  if (unknownStock) ask.push('在庫が不明');
  if (!(price > 0)) ask.push('売値が空か読めない');
  if (!(median > 0) || !Number.isSafeInteger(count) || count < k.K12) ask.push('相場不明');
  if (median > 0 && price > median) reject.push('売値が相場より高い');
  if (!blank(p.AH) && !(lowest > 0)) ask.push('今の最安値が読めない');
  else if (lowest > 0 && lowest < price && !selling) ask.push('今の最安値が売値より安い');
  if (p.T !== '使ってよい') ask.push('画像の確認待ち');

  const at = dateTime(p.Z), age = Date.now() - at;
  const refresh = !at || age < 0 || !(k.K14 > 0) || age > k.K14 * 60000;
  if (!at) ask.push('調べた日時が無いか読めない');
  else if (age < 0) ask.push('調べた日時が未来');
  else if (k.K14 > 0 && refresh) old.push('調べた日時が古い。出す・買う前に値を見直す');
  const record = newerRecord(ctx.records, p);
  ask.push(...record.reasons);
  const sites = ctx.sites.filter((r) => r[3] === '仕入れ' && r[1] === p.D);
  if (sites.length !== 1 || blank(p.D)) ask.push('見るサイトの仕入れ先が無いか重複');
  else if (['仮', '未定'].includes(sites[0][8])) trial.push('仕入れ先が仮か未定');
  else if (sites[0][8] !== '確認済み') ask.push('仕入れ先の状態を確かめる');
  if (sites.length === 1) {
    const allowed = String(sites[0][6] ?? '').trim();
    if (allowed === 'できない') reject.push('売れてから買えない仕入れ先');
    else if (!allowed) ask.push('売れてから買えるかが空');
  }
  const owners = sitesAt(ctx.sites, p.E);
  if (owners.length && !owners.includes(p.D)) ask.push(`仕入れ先のURLが、「見るサイト」の別の行（${owners.map(cell).join('、')}）に当てはまる`);
  const note = owners.length || blank(p.E) ? '' : `注意: 仕入れ先のURLが、「見るサイト」のどの行にも当てはまらない。${cell(p.D) || '仕入れ先'} のページかを確かめる。`;
  const pairs = ctx.pairs.filter((r) => r[1] === p.F && (r[2] === p.D || r[2] === 'すべて'));
  const banned = pairs.some((r) => r[3] === '禁止');
  if (banned) reject.push('組み合わせが禁止');
  if (!pairs.length) ask.push('組み合わせが見つからない');
  // 条件は商品ごとに違うので、その商品を承認した人が確かめたと見なす
  const approved = p.W !== '候補' && !blank(p.Y) && dateTime(p.AK);
  for (const r of pairs) {
    if (['禁止', '使える'].includes(r[3]) || (r[3] === '条件つき' && approved)) continue;
    ask.push(r[3] === '条件つき' ? `組み合わせが条件つき（承認する人が確かめる: ${cell(r[5]) || '条件が空'}）` : `組み合わせが${r[3] || '未入力'}`);
  }
  if (!store.length) ask.push('出品先が無いか重複');
  else {
    if (['仮', '未定'].includes(store[11]) || store[3] === '試算だけ') trial.push('出品先が仮・未定か試算だけ');
    else if (store[11] !== '確認済み' || store[3] !== '使う') ask.push('出品先の状態を確かめる');
  }
  for (const [col, expected] of Object.entries(copy)) {
    const name = headers[columns.indexOf(col)];
    const parse = productNumbers[col];
    if (col === 'AC' && p.AB !== '割合' && copy.AB !== '割合') continue;
    const actual = parse ? parse(p[col]) : p[col];
    if (blank(actual) || blank(expected) || (parse && actual < 0)) ask.push(name + 'が空か読めない');
    else if (actual !== expected) ask.push(name + 'が今の設定と違う');
  }

  const m = money(p, price, k.K03);
  if (!Number.isSafeInteger(k.K12) || k.K12 < 1) ask.push('K12の必要な件数が不明');
  if (!(k.K14 > 0)) ask.push('K14の確認間隔が不明');
  if (k.K07 === 'はい' && !['実額', '割合'].includes(k.K22)) ask.push('消費税の納め方が未設定');
  const fresh = money({ ...p, ...copy }, price, k.K03);
  if (m.left === null || m.needLeft === null) ask.push('残る金額か必要な売値が計算できない');
  // 差額で数えるときも、赤字になる商品は通さない
  if (fresh.left !== null && fresh.left < 0) reject.push('残る金額が0円未満');
  const result = k.K24 === '差額' ? fresh.gap : fresh.left;
  if (result !== null && result < k.K03) reject.push(`${k.K24}が足りない（K03）`);
  if (k.K04 > 0 && fresh.left !== null && fresh.left * 100 < cost * k.K04) reject.push('利益の割合がK04未満');
  const use = reject.length ? '見送り' : ask.length ? '聞く' : trial.length ? '試算だけ' : old.length ? '調べ直す' : '判断に使える';
  const stopFirst = stock === 0 || unknownStock || record.stopFirst || banned;
  return { use, note, stopFirst, refresh: refresh || record.costChanged, reasons: [...reject, ...ask, ...trial, ...old], m, fresh, store, k, terms: pairs.filter((r) => r[3] === '条件つき').map((r) => cell(r[5]) || '条件が空') };
}

// 作業の表「商品」に入っている式と同じ。片方だけ変えない
function formulas(i) {
  const f = (text) => text.replace(/\b(A[A-G]|[A-Z])#/g, `$1${i}`);
  const ready = 'OR(COUNT(G#,K#,L#,M#,N#,O#)<6,AB#="")', before = 'K#*(1-N#)-O#-G#*1.1-L#-M#';
  const tax = `IF(AB#="実額",(${before})/11,IF(AB#="割合",K#*AC#/1100,0))`;
  const tests = [
    ['A#=""', '""'],
    ['OR(B#="",COUNT(G#,K#,L#,M#,N#,O#,R#,AG#)<8,G#<=0,AND(AB#<>"実額",AB#<>"割合",AB#<>"納めない"),AND(AB#="割合",NOT(ISNUMBER(AC#))),AND(AF#<>"残る金額",AF#<>"差額"))', '"未入力あり"'],
    ['NOT(ISNUMBER(U#))', '"在庫が不明"'], ['U#<=0', '"在庫なし"'],
    ['AND(V#<>"",G#<V#)', '"最低注文額に届かない"'],
    ['OR(NOT(ISNUMBER(H#)),NOT(ISNUMBER(I#)),I#<AG#)', '"相場不明"'], ['K#>H#', '"売値が相場より高い"'],
    ['P#<0', '"残る金額が0円未満"'], ['IF(AF#="差額",AE#,P#)<R#', 'AF#&"が足りない"'],
    ['T#<>"使ってよい"', '"画像の確認待ち"'],
  ];
  return {
    P: f(`=IF(${ready},"",INT(ROUND(${before}-${tax},4)))`),
    S: f('=' + tests.reduceRight((next, [test, label]) => `IF(${test},${label},${next})`, '"基準を満たす"')),
    AD: f(`=IF(${ready},"",ROUND(${tax},0))`), AE: f('=IF(COUNT(G#,K#)<2,"",INT(ROUND(K#-G#*1.1,4)))'),
  };
}

function inputProduct(path) {
  let input;
  try { input = JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8')); }
  catch { throw new Stop('候補を読めません', '--in で1件のJSONファイルか - を指定する', USAGE); }
  if (!input || Array.isArray(input) || typeof input !== 'object') throw new Stop('候補は1件ずつです', '商品名などを1組の { } で囲む', USAGE);
  const p = {};
  for (const [name, v] of Object.entries(input)) {
    const key = columns[headers.indexOf(name)];
    if (!key) throw new Stop(`商品に「${name}」という見出しがありません`, '商品の2行目を確かめる', USAGE);
    if (!['string', 'number'].includes(typeof v) && v !== null) throw new Stop(`${name}が読めません`, '文字か数を1つ渡す', USAGE);
    p[key] = typeof v === 'string' ? checkText(name, v.trim()) : v;
    if (key === 'G' && bare(v) !== null) p[key] = bare(v);
  }
  return p;
}
// もう表にある商品の仕入れ値が大きく動いたときは、読み違いや別の商品のおそれがある
function moved(had, p, k) {
  const before = yen(had.G), after = yen(p.G);
  return before > 0 && after > 0 && Math.abs(after - before) * 100 > before * k.K15
    ? [`仕入れ値が ${before}円 → ${after}円。K15（${k.K15}%）を超えて動いた。読み違いや別の商品でないかを見る`] : [];
}
function warnDuplicate(goods, p) {
  if (blank(p.E) || blank(p.F)) return;
  const same = goods.slice(2).filter((r) => r[0] && r[0] !== p.A && r[4] === p.E && r[5] === p.F && r[22] !== '見送り');
  if (same.length) console.log(`注意: 同じ仕入れ先のURLと出品先の商品がある（${same.map((r) => cell(r[0])).join('、')}）。二重に登録しないよう確かめる。`);
}

// ---- まとまったファイルから取り込む（中身は toru.mjs） ----
function takeCommand(o) {
  const readTable = tableReader(o), goods = readTable('商品'), ctx = settings(readTable, goods), list = goods.slice(2);
  const makers = ctx.sites.filter((r) => r[3] === '仕入れ'), names = makers.map((r) => r[1]).join('、');
  if (o.seen !== undefined && !(dateTime(o.seen) && dateTime(o.seen) <= new Date())) throw new Stop('--seen を読めないか未来です', '落とした日時を「2027-01-31 09:00」の形で渡す', USAGE);
  const site = makers.filter((r) => r[1] === o.site);
  if (site.length !== 1) throw new Stop(o.site ? `「見るサイト」に、仕入れ先「${o.site}」の行が${site.length ? '2つ以上あります' : 'ありません'}` : 'どの仕入れ先のファイルかが分かりません', `本人に聞き、--site で渡す。今あるのは ${names || '（なし）'}。新しい仕入れ先なら、先に設定の表「見るサイト」に足してもらう`, ASK);
  const can = String(site[0][6] ?? '').trim();
  if (can === 'できない') throw new Stop(`${o.site} は、売れてから買えない仕入れ先です`, '別の仕入れ先のファイルを使う。今は買えるようになったなら、「見るサイト」の「売れてから買えるか」を直してもらう', ASK);
  const open = ctx.stores.filter((r) => r[3] === '使う').map((r) => r[1]), to = o.to ?? (open.length === 1 ? open[0] : null);
  if (!to || !ctx.stores.some((r) => r[1] === to)) throw new Stop(to ? `「出品先」に「${to}」がありません` : 'どこで売るかが分かりません', `本人に聞き、--to で渡す。今あるのは ${ctx.stores.map((r) => r[1]).filter(Boolean).join('、')}`, ASK);
  if (ctx.pairs.some((r) => r[1] === to && [o.site, 'すべて'].includes(r[2]) && r[3] === '禁止')) throw new Stop(`${to} と ${o.site} の組み合わせは禁止になっています`, '別の出品先か仕入れ先にする', ASK);
  const base = (p) => ({ ...p, D: o.site, F: to }), made = new Map();
  const standard = (p) => { if (!made.has(p.C)) made.set(p.C, standards(ctx, base({ C: p.C }))); return made.get(p.C); };
  const url = new Map(list.filter((r) => !blank(r[4])).map((r) => [r[4], r])), name = new Map(list.filter((r) => r[3] === o.site).map((r) => [r[1], r]));
  const need = (p) => { const s = standard(p); return suggest({ ...base(p), ...s.copy }, s.rules); };
  const first = standard({ C: '' }), unsure = first.used.filter((r) => r.use !== '判断に使える' && ['K01', 'K02', 'K03', 'K05', 'K24'].includes(r.id));
  toru.take(o, {
    site: o.site, toNumber, now, say: (s) => console.log(s), need,
    rulesFor: (p) => { const { rules: k } = standard(p); return { low: k.K01 ?? null, high: k.K02 ?? null }; },
    known: (p) => { const r = (!blank(p.E) && url.get(p.E)) || name.get(p.B); return r ? (r[22] === '見送り' ? '前に見送った' : 'もう「商品」にある') : ''; },
    mine: (p) => tsunagu.myReasons({ genre: p.C, cost: p.G, left: NaN }),
    warn: [
      ...(unsure.length ? [`基準の ${unsure.map((r) => r.id).join('、')} が仮か未定。決まると、残る物が変わる`] : []),
      ...(can && can !== 'できる' ? [`${o.site} で売れてから買えるかは、次のとおり: ${cell(can)}。1件ずつ確かめる`] : can ? [] : [`${o.site} が売れてから買えるかが、表で空。先に確かめる`]),
    ],
  });
}
function ordersCommand(o) {
  const readTable = tableReader(o), { plain } = readTable, rows = readTable('注文'), head = rows[1], goods = readTable('商品').slice(2).filter((r) => !blank(r[0]));
  const shopId = headers.indexOf('店の商品番号'), at = (r, h) => r[head.indexOf(h)] ?? '';
  const only = (list) => (list.length === 1 ? list[0][0] : '');
  const said = toru.orders(o, {
    toNumber, now, say: (s) => console.log(s), temporary: (id) => String(id).startsWith('仮'),
    when: (v) => { const d = dateTime(v); return d && d <= new Date() ? now(d) : day(v) && dateTime(day(v), true) <= new Date() ? day(v) : ''; },
    orders: () => rows.slice(2).filter((r) => !blank(r[0])).map((r) => ({ 注文番号: String(r[0]), 商品の番号: at(r, '商品の番号'), 売れた日時: at(r, '売れた日時'), 状態: at(r, '状態') })),
    product: (r) => (!blank(r.商品の番号) && (only(goods.filter((g) => g[0] === r.商品の番号)) || only(goods.filter((g) => String(g[shopId] ?? '') === r.商品の番号)))) || (!blank(r.商品名) && only(goods.filter((g) => g[1] === r.商品名 && g[22] !== '見送り'))) || '',
  });
  const who = o.by ?? tsunagu.me().名前 ?? '店の注文の一覧';
  if (said.length) logAll(o, rulesOf(), plain, said.map((q) => ({ ...q, 言った人: who })));
}

function calc(o) {
  if (!o.in) throw new Stop('候補がありません', '--in ファイル名 または --in - を付ける', USAGE);
  const input = inputProduct(o.in);
  const readTable = tableReader(o);
  let goods, ctx;
  try { goods = readTable('商品'); ctx = settings(readTable, goods); } catch (e) {
    if (e instanceof Stop) aside(() => keepUnread(o, readTable, input)); // 計算はできなくても、見た値は残す
    throw e;
  }
  const rows = blank(input.A) ? [] : goods.slice(2).filter((r) => r[0] === input.A);
  if (!blank(input.A) && rows.length !== 1) throw new Stop(`「商品」に、番号 ${input.A} の行が${rows.length ? '2つ以上あります' : 'ありません'}`, '番号を確かめる。新しい候補なら、番号を書かない', ASK);
  const had = rows.length ? productOf(rows[0]) : null;
  // 日時だけを新しくすると、前の値が「今見た値」に見えてしまう
  if (had && !blank(input.Z) && !['G', 'U'].every((c) => Object.hasOwn(input, c))) {
    throw new Stop('調べた日時を新しくするのに、今見た「仕入れ値（税抜）」か「在庫」がありません', '前と同じ値でも、今見た値を両方渡す。読めなかったほうは null にする', USAGE);
  }
  const id = had ? had.A : nextId(goods.slice(2).map((r) => r[0]), 'I');
  const { rules, copy, used } = standards(ctx, had ? { ...had, ...input } : input);
  const p = had ? { ...had, ...copy, ...input } : { ...copy, AA: ctx.shop, ...input, A: id, W: '候補' };
  // 9.5% と 0.095、10,000 と 10000 は同じ値。「使った基準」は、仮かどうかが変わったときだけ直す
  const plain = (c, v) => {
    if (c === 'Q') return /仮|未定/.test(v);
    if (c === 'Z') return dateTime(v)?.getTime() ?? v;
    return productNumbers[c]?.(v) ?? String(v ?? '');
  };
  const differs = (c) => plain(c, had[c]) !== plain(c, p[c]);
  const clearApproval = !had || (['承認済み', '停止'].includes(had.W) && ['D', 'E', 'G', 'K', ...Object.keys(copy)].some(differs));
  if (clearApproval) {
    for (const key of ['Y', 'AK', 'AL']) p[key] = '';
  }
  p.Q = used.filter((r) => r.id !== 'K15').map((r) => r.id + (r.state === '確認済み' ? '' : `（${r.state || '未定'}）`)).join('・');
  if (blank(p.K)) p.K = suggest(p, rules);
  const result = evaluate(ctx, p, { asked: had ? moved(had, p, rules) : [] });
  const { m } = result, limit = unique(ctx.rules.filter((r) => r.id === 'K16' && (!r.scope || r.scope === '全体'))).number;
  console.log(`${id} ${cell(p.B)}　売値の案 ${amount(m.price)}　${amounts(m)}`);
  console.log(`必要な売値　差額なら ${amount(m.needGap)}、残る金額なら ${amount(m.needLeft)}（K24: ${rules.K24 || '未定'}）`);
  const breakEven = money(p, null, 0).needLeft;
  if (m.needGap !== null && breakEven > m.needGap) {
    console.log(`差額だけでは赤字。赤字にならない最低の売値は ${amount(breakEven)}。`);
  }
  console.log(verdict(result));
  if (result.note) console.log(result.note);
  const mine = tsunagu.myReasons({ genre: p.C, cost: yen(p.G), left: m.left });
  if (mine.length) console.log(`あなたの設定では見送り: ${mine.join('、')}（共有の判定は変わらない）`);
  console.log(`調べた日時: ${p.Z || '不明'}　出どころ: ${p.J || '不明'}　仕入れ先: ${p.E || p.D || '不明'}`);
  if (!had) warnDuplicate(goods, p);
  if (had) {
    if (clearApproval) console.log('承認の後に仕入れ先、値段、計算に使う設定のどれかが変わったため、承認の3つの欄を空にして、もう一度承認をもらう。');
    if (!blank(input.Z) && !['H', 'I'].every((c) => Object.hasOwn(input, c))) console.log('相場（売れた値段と件数）は、前に調べたまま。基準のK11の期間より古い記録なら、相場も調べ直す。');
    const changed = columns.map((c, i) => [c, headers[i]]).filter(([c]) => !['P', 'S', 'AD', 'AE'].includes(c) && differs(c));
    console.log(changed.length ? `「商品」の ${id} の行で、今と違う欄（使うと決めた物だけ、人が直す）` : `「商品」の ${id} の行と同じ`);
    for (const [c, name] of changed) console.log(`  ${c}列 ${name}: ${cell(had[c]) || '（空）'} → ${cell(p[c]) || '（空）'}`);
    aside(() => keepSeen(o, readTable, input, p, result, true, limit));
    return;
  }
  aside(() => keepSeen(o, readTable, input, p, result, false, limit));
  const line = goods.findLastIndex((r) => r.some((v) => !blank(v))) + 2;
  Object.assign(p, formulas(line));
  if (!m.price || m.left === null) p.P = p.AD = '';
  if (!m.price || m.gap === null) p.AE = '';
  const cells = columns.map((c, i) => {
    const v = p[c] ?? '';
    if (typeof v === 'string' && !['P', 'S', 'AD', 'AE'].includes(c)) checkText(headers[i], v);
    return productNumbers[c]?.(v) ?? v;
  });
  console.log(`「商品」のA${line}に貼る1行（貼る前に番号と空き行を確認）\n${cells.join('\t')}`);
}
function baseState(base) {
  const list = judge(base).filter((o) => USED.includes(o.id));
  // K23（割合）は、納め方が割合のときだけ計算に入る
  const percent = list.some((p) => p.id === 'K22' && p.value === '割合');
  const live = list.filter((o) => o.id !== 'K23' || percent);
  const gone = USED.filter((k) => (k !== 'K23' || percent) && !list.some((o) => o.id === k));
  if (gone.length) return { use: '聞く', why: `基準の ${gone.join('、')} が無い` };
  const top = live.reduce(worse);
  return { use: top.use, why: top.why && `基準の ${live.filter((o) => o.use === top.use).map((o) => o.id).join('、')}: ${top.use === '試算だけ' ? 'まだ仮の値' : '値を確かめる'}` };
}
// 買ってよいかを決める前に要る合計。画面に出した件数に関係なく、全部の注文から数える
const orderValue = (head, row, name) => row[head.indexOf(name)] ?? '';
const boughtMarks = ['仕入れた日', '検品した日', '発送した日'];
const beforeBuying = (head, row) => orderValue(head, row, '状態') === '仕入れ前' && blank(orderValue(head, row, '仕入れた日'));
function orderTotals(head, body, ctx) {
  const get = (r, h) => orderValue(head, r, h);
  const { rules, shop } = ctx ?? {};
  const other = body.filter((r) => shop && get(r, '店の番号') !== shop);
  if (other.length) console.log(`注意: 店の番号がN01と違う注文がある（${other.map((r) => cell(r[0])).join('、')}）。買う前に店を確かめる。`);
  const seen = new Set(), twice = new Set();
  for (const r of body) { const id = `${r[0]}（${get(r, '店の番号')}）`; if (seen.has(id)) twice.add(id); seen.add(id); }
  console.log('');
  if (twice.size) console.log(`注意: 同じ注文番号の行が2つ以上ある: ${[...twice].join('、')}。二重に仕入れないよう、買う前に直す。`);
  const actual = (r) => get(r, '実際の仕入れ値（税抜）');
  const bought = body.filter((r) => !blank(actual(r)) || boughtMarks.some((h) => !blank(get(r, h)))
    || ['仕入れた', '検品した', '発送した', '完了'].includes(get(r, '状態')));
  const date = now().slice(0, 10);
  const waiting = bought.filter((r) => {
    const paid = day(get(r, '入金した日'));
    if (paid && paid <= date) return false;
    if (paid || get(r, '状態') === '完了' || !blank(get(r, '入金した日'))) {
      console.log(`注意: 注文 ${cell(r[0])} は入金した日が${paid ? '未来' : '空か読めない'}ため、入金がまだの分に含めた。入金した日を確かめる。`);
    }
    return true;
  });
  const reserved = new Set(body.filter((r) => beforeBuying(head, r) && blank(actual(r))
    && !blank(get(r, '仕入れてよいと答えた人'))));
  const today = bought.filter((r) => day(get(r, '仕入れた日')) === date);
  const back = (r) => yen(get(r, '返金した金額')) > 0 || ['仕入れできない', '購入者へ連絡した', '返金した', '取り消し'].includes(get(r, '状態'));
  const costOf = (r) => {
    const cost = yen(actual(r));
    // 仕入れ先から全額戻った注文は、0円と書いてある
    return cost > 0 || (cost === 0 && back(r)) ? cost : null;
  };
  const lost = bought.filter((r) => {
    const paid = day(get(r, '入金した日')), made = day(get(r, '仕入れた日'));
    // 仕入れずに返金した注文には、入れる日が無い。仕入れたかもしれない跡があれば、確かめる物に数える
    if (costOf(r) === 0 && [...boughtMarks, '仕入れ直前の値段（税抜）', '入金した日'].every((h) => blank(get(r, h)))) return false;
    return made ? made > date : !paid || paid >= date;
  });
  const paidCost = (r) => reserved.has(r) ? yen(get(r, '仕入れ直前の値段（税抜）')) : costOf(r);
  // 今日の枠は返金で戻さない。仕入れ先だけからの返金は表から見分けられないので、元の値段が無ければ、いつも分からないとする
  const dayCost = (r) => {
    const before = yen(get(r, '仕入れ直前の値段（税抜）')), cost = paidCost(r) ?? (yen(actual(r)) === 0 ? 0 : null);
    return cost === null || !(before > 0) ? null : Math.max(before, cost, ...(ctx?.spent?.get(String(r[0])) ?? []).map(yen));
  };
  const sum = (rows, of) => rows.map(of).reduce((x, y) => x === null || y === null || y < 0 ? null : x + y, 0);
  const limit = (id) => { const r = unique((rules ?? []).filter((o) => o.id === id && (!o.scope || o.scope === '全体'))); return Number.isSafeInteger(r.number) ? r : null; };
  const unsure = ['K08', 'K09', 'K10'].filter((id) => limit(id)?.use !== '判断に使える');
  const line = (label, n, id, unit) => {
    const k = limit(id), said = n === null ? '分からない' : `${n}${unit}${unit === '円' ? `（税込なら約 ${Math.ceil(round4(n * 1.1))}円）` : ''}`;
    const room = !k ? `${id} の上限が分からない` : `${id} の上限 ${k.number}${unit}${k.state === '確認済み' ? '' : `（${k.state || '状態不明'}）`}${n === null ? '' : n > k.number ? '、もう超えている' : `、あと ${k.number - n}${unit}`}`;
    console.log(`${label}: ${said}　${room}`);
  };
  waiting.push(...reserved);
  today.push(...reserved);
  for (const r of bought) {
    if (costOf(r) === null) console.log(`注意: 注文 ${cell(r[0])} の仕入れ値が空か読めないため、実際の仕入れ値を確かめる。`);
  }
  for (const r of today) {
    if (!(yen(get(r, '仕入れ直前の値段（税抜）')) > 0)) console.log(`注意: 注文 ${cell(r[0])} の仕入れ直前の値段が空か読めないため、今日の金額が分からない。仕入れ直前の値段を確かめる。`);
  }
  const high = today.filter((r) => dayCost(r) > (paidCost(r) ?? Infinity));
  if (high.length) console.log(`今日の仕入れは、承認した値段と払った額の高いほうで数えた（${high.map((r) => cell(r[0])).join('、')}）。`);
  line(`入金がまだの仕入れ（税抜、${waiting.length}件）`, sum(waiting, paidCost), 'K08', '円');
  line('今日の仕入れ（税抜）', lost.length ? null : sum(today, dayCost), 'K09', '円');
  line('今日の仕入れの件数', lost.length ? null : today.length, 'K10', '件');
  if (lost.length) console.log(`注意: 仕入れた日が空か読めない、または未来の行がある（${lost.map((r) => r[0]).join('、')}）。今日の金額と件数が分からないため、先に日を確かめる。仕入れていなければ、実際の仕入れ値を空にする。`);
  console.log(`仕入れ前で承認済みの ${reserved.size}件を、仕入れ直前の値段でK08〜K10に含めた。`);
  if (unsure.length) console.log(`注意: ${unsure.join('、')} は、まだ決まった上限ではない（仮、未定、読めないなど）。上の残りの枠では買わず、買う前に決める人に聞く。`);
}
const cell = (v) => String(v ?? '').replace(/\s*\n\s*/g, ' / ');
function show(name, rows, last, source, base, ctx) {
  console.log(`${BOOKS[bookOf(name)].label}「${name}」 読んだ日時: ${now()} 読み方: ${source}`);
  if (name === '基準') {
    const list = judge(rows);
    if (!list.length) throw new Stop('基準が1件もありません', '表の中身を確かめる', ASK);
    for (const o of list) console.log(`${o.id}\t${cell(o.item)}${o.scope && o.scope !== '全体' ? `（${o.scope}）` : ''}\t${cell(o.value)}${Object.hasOwn(CHOICES, o.id) || o.unit === '名前' || blank(o.value) ? '' : o.unit}\t${o.use}${o.why ? `（${o.why}）` : ''}`);
    const n = (u) => list.filter((o) => o.use === u).length;
    console.log(`\n判断に使える ${n('判断に使える')}件、試算だけ ${n('試算だけ')}件、聞く ${n('聞く')}件`);
    console.log('「試算だけ」は計算の見本にだけ使う。「聞く」は値を使わず、決める人に聞く。直す場所: 設定の表「基準」のD列（値）とG列（状態）');
    return;
  }
  const flat = name === '試算';
  const head = rows[1] ?? [];
  const body = rows.slice(flat ? 0 : 2).filter((r) => r.some((c) => !blank(c)));
  const part = flat ? body : body.slice(-last);
  if (!body.length) console.log('（行はまだありません）');
  const current = base ? baseState(base) : null;
  const mark = (own) => { const j = current ? worse(own, current) : own; return `判定: ${j.use}${j.why ? `（${j.why}）` : ''}`; };
  for (const r of part) {
    if (name === '商品') {
      if (!ctx) console.log('判定: 聞く（今の設定が必要。--from で表をそろえる）');
      else {
        const v = evaluate(ctx, productOf(r));
        console.log(verdict(v) + ' | ' + amounts(v.m));
        if (v.note) console.log(v.note);
        if (v.m.left !== v.fresh.left) console.log('今の設定での計算　' + amounts(v.fresh));
      }
    }
    console.log(flat ? r.map(cell).join('\t') : r.map((c, i) => (blank(c) ? '' : `${head[i] || `${i + 1}列目`}: ${cell(c)}`)).filter(Boolean).join(' | '));
  }
  if (part.length < body.length) console.log(`（全${body.length}件のうち、最後の${part.length}件。もっと見るときは --last 件数）`);
  const broken = body.flat().filter((c) => /^#(REF!|N\/A|VALUE!|DIV\/0!|NAME\?|NUM!|ERROR!|NULL!)/.test(String(c)));
  if (broken.length) throw new Stop(`計算できていないセルがあります: ${[...new Set(broken)].join('、')}`, 'このシートの金額は使わず、表の式を直してもらう', ASK);
  if (flat) console.log(`\n${mark(trialState(rows))}`);
  if (flat || name === '商品') {
    console.log('「試算だけ」の金額で、買う・出す判断をしない。「聞く」は使わず、決める人に聞く。「調べ直す」は、値を見直してから使う。');
    if (flat && !current) console.log('貼り付けでは、計算の元の「基準」までは見ていない。判断に使う前に、「基準」も貼ってもらって確かめる。');
    return;
  }
  if (rows.missing) throw new Stop('「できごと」が無いため、新しい進み具合が抜けているかもしれない', `仕入れの合計が分からないので買わない。${source === 'gwscli' ? '作業の表に「できごと」のシートを足してもらう' : '作業の表の「できごと」も、できごと.tsv として同じフォルダに保存する'}`, ASK);
  if (rows.unsent) console.log(`注意: まだ表に無い記録が${rows.unsent}件ある。下の合計には入れたが、ほかの人には見えていない。${source === 'gwscli' ? '届くまで買わない。' : '仕入れる人が2人以上なら、log --rest の行を貼ってから買う。'}`);
  if (name === '注文' && source === '貼り付け') console.log('注意: 貼り付けでは「できごと」を重ねていない。新しい進み具合が抜けているかもしれない。');
  if (rows.drift?.length) throw new Stop(`値が食い違う: ${rows.drift.join('、')}`, '仕入れの合計が分からないので買わない。正しい値を聞き、log の「訂正」で残す。「注文」の欄が違うなら、そこも直してもらう', ASK);
  if (name === '注文') orderTotals(head, body, { ...ctx, spent: rows.spent });
  const temp = body.filter((r) => r[head.indexOf('状態')] === '仮').length;
  console.log(`\n判定: 記録として見る。買う・出す判断には、「基準」「試算」「商品」の判定を使う。${temp ? `状態が「仮」の行が${temp}件あり、決まった値としては使わない。` : ''}`);
}

// ---- 頼みごと ----
const J = { id: 0, at: 1, shop: 2, item: 3, act: 4, value: 5, reason: 6, by: 7, approval: 8, state: 9 };
const SECRET = [
  /(?:pass(?:word|wd)?|パスワード|暗証番号|api[ _-]?key|apiキー|secret|シークレット|秘密鍵|token|トークン)\s*(?:は|[:=])\s*[\x21-\x7e]{4,}/i,
  /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|AIza[\w-]{30,}|xox[a-z]-[\w-]{10,}|ya29\.[\w-]{10,}|AKIA[0-9A-Z]{16})/,
  /\bBearer\s+[\w.~+/-]{16,}/i, /:\/\/[^\s/:@]+:[^\s/@]+@/, /-----BEGIN /,
];
function checkText(label, v, phone = true) {
  if (/[\t\r\n]/.test(v)) throw new Stop(`${label}に改行かタブがあります`, '1行の文に直す', USAGE);
  if (/^[=+\-@＝＋－＠]/.test(v)) throw new Stop(`${label}の先頭が記号です。表の式として動くおそれがあります`, '先頭の記号を外す', USAGE);
  const flat = v.normalize('NFKC'), plain = flat.replace(/(?<=\d)[-ー‐−](?=\d)/g, '');
  if (SECRET.some((x) => x.test(flat))) throw new Stop(`${label}に、パスワードか鍵らしいものがあります`, '表には書かず、外してから頼む。もう人に見せた物なら、作り直してもらう', USAGE);
  // 数字を空白やかっこで区切った電話、+81 で始まる電話も見る。日付の続きは除く
  const spaced = (flat.replace(/https?:\/\/\S+/g, ' ').replace(/\+81[\s-]*(?:\(0\)\s*)?/g, ' 0').match(/(?<!\d|\d[-/])0\d{0,4}[\s()ー‐−-]{0,2}\d{1,4}[\s()ー‐−-]{0,2}\d{3,4}(?!\d)/g) ?? []).some((x) => [10, 11].includes(x.replace(/\D/g, '').length));
  // URLの中の商品番号は、電話番号と見分けられないので見ない
  if ((phone && spaced) || /[\w.+-]+@[\w-]+\.\w+/.test(plain) || (phone && /(?<!\d)0\d{9,10}(?!\d)/.test(plain.replace(/https?:\/\/\S+/g, ' ')))) throw new Stop(`${label}に、メールアドレスか電話番号らしいものがあります`, '表には書かず、外してから頼む。電話番号でない番号なら、何の番号かを言葉で書く', USAGE);
  return v;
}
// 会話から拾った文には、送り先が混じることがある
function noAddress(label, v) {
  const plain = v.normalize('NFKC');
  if (/(?:パスワード|暗証番号|合言葉|apiキー|シークレット|秘密鍵)\s*(?:は|[:=])\s*[^\s、。]{4,}/i.test(plain) && !/ない|忘れ|変え|変わ/.test(plain)) throw new Stop(`${label}に、パスワードか鍵らしいものがあります`, '中身を抜いて渡す。中身を書いていないなら、言い換えて渡す', USAGE);
  if (/[\d一二三四五六七八九十]+丁目\s*[\d一二三四五六七八九十]/.test(plain) || /[一-龥ぁ-んァ-ヶ][市区町村](?![販場価])[一-龥ぁ-んァ-ヶ]{1,10}\d+[-ー‐−]\d+/.test(plain) || /〒\s*\d{3}/.test(plain) || /(?:東京都|北海道|京都府|大阪府|[一-龥]{2,3}県)\s*[^\s、。]{1,12}?[市区町村郡][^、。]{0,20}?\d+\s*(?:丁目|番|号|[-ー‐−]\s*\d)/.test(plain)) throw new Stop(`${label}に、住所らしいものがあります`, '名前と住所を抜いて、もう一度渡す。住所でなければ、言い換えて渡す', USAGE);
  return v;
}
// お客の名前と、〒や県名の無い送り先。店の人の名前や「お客様」は止めない
function noBuyer(label, v) {
  const plain = v.normalize('NFKC').replace(/https?:\/\/\S+/g, ' ');
  const name = '[一-龥々ァ-ヶー]{1,8}[ 　]?[一-龥々ァ-ヶー]{0,8}';
  const sama = [...plain.matchAll(/([一-龥々ぁ-んァ-ヶー]{1,12})様(?![子々式相変態])/g)]
    .some(([, who]) => !/(?:お?客|皆|奥|王|神|仏|貴社|御社|お互い|ご苦労|お疲れ|ありがと|仕|模|同|多|各|異|一|両|有|殿)$/.test(who));
  const buyer = new RegExp(`(?:お客(?:さん|様)?|購入者|買った人|買い手|注文者|注文した人|宛名|宛先|送り先|届け先)(?:の名前)?(?:は|の|が|:|、|=)?\\s*${name}(?:さん|氏|君|ちゃん)`).test(plain)
    || /(?:宛名|氏名|(?:お客|購入者|注文者|届け先|送り先)[^、。]{0,3}の?名前)\s*(?:は|:|=)\s*[一-龥ァ-ヶ]{2,}/.test(plain);
  const place = /(?<![\d-])\d{3}-\d{4}(?![\d-])\s*(?:[一-龥]{2}|$)/.test(plain) && /郵便|住所|送り先|届け先|宛|[都道府県市区町村]/.test(plain)
    || /郵便番号\s*(?:は|:|=)?\s*\d{3}-?\d{4}/.test(plain)
    || /[一-龥ヶケ]{2,}\s*\d{1,3}-\d{1,3}-\d{1,4}(?![\d-])/.test(plain)
    || /[市区町村][一-龥ぁ-んァ-ヶ]{1,10}\d+の\d+/.test(plain);
  if (sama || buyer) throw new Stop(`${label}に、お客の名前らしいものがあります`, '名前を「お客」に言い換えて、もう一度渡す。店の人や仕入れ先なら、そう分かる書き方にする', USAGE);
  if (place) throw new Stop(`${label}に、住所らしいものがあります`, '名前と住所を抜いて、もう一度渡す。住所でなければ、言い換えて渡す', USAGE);
}
function buildRequest(o) {
  const spec = Object.hasOwn(ACTIONS, o.do) && ACTIONS[o.do];
  o.by ??= tsunagu.me().名前;
  if (!spec) throw new Stop(`「${o.do ?? ''}」は頼めません`, `頼めるのは ${Object.keys(ACTIONS).join('、')}。公開、購入、返金は、人が店の画面で行う`, USAGE);
  for (const [k, l] of [['item', '商品の番号'], ['by', '頼む人']]) if (!o[k]) throw new Stop(`${l}がありません`, '推測で埋めず、頼んだ人に聞く', ASK);
  let value = '';
  if (typeof spec.value === 'number') {
    value = spec.value;
    if (o.value !== undefined && toNumber(o.value, '個') !== value) throw new Stop(`「${o.do}」の新しい値は ${value} に決まっています`, 'すること、か新しい値を直す', USAGE);
  } else if (spec.value === 'none') {
    if (o.value) throw new Stop(`「${o.do}」に新しい値は要りません`, '--value を外す', USAGE);
  } else {
    if (!o.value) throw new Stop(`「${o.do}」の新しい値がありません`, '推測で埋めず、頼んだ人に聞く', ASK);
    value = spec.value === 'int' ? toNumber(o.value, o.do === '値段を変える' ? '円' : '個') : checkText('新しい値', o.value);
    if (spec.value === 'int' && !(Number.isSafeInteger(value) && value > 0)) throw new Stop(`新しい値「${o.value}」は、1以上の整数ではありません`, '金額か個数を確かめる', USAGE);
  }
  noBuyer('理由', noAddress('理由', o.reason ?? ''));
  return { act: o.do, item: checkText('商品の番号', o.item), by: checkText('頼む人', o.by), reason: checkText('理由', o.reason ?? ''), value, approval: Boolean(spec.approval) };
}
const toRow = (q, id, shop) => [id, now(), shop, q.item, q.act, q.value, q.reason, q.by, q.approval ? '要る' : '要らない', q.approval ? '承認待ち' : '待ち', '', ''];
const nextId = (ids, prefix = 'J') => {
  const last = ids.reduce((max, v) => {
    const n = String(v).startsWith(prefix) && String(v).match(/^[IJ](\d+)(?:-[a-z0-9]{3})?$/);
    return n ? Math.max(max, Number(n[1])) : max;
  }, 0);
  if (!Number.isSafeInteger(last + 1)) throw new Stop('次の番号が大きすぎます', '末尾の番号を確かめる', ASK);
  const { 印: mark } = tsunagu.me();
  return `${prefix}${String(last + 1).padStart(3, '0')}${mark ? `-${mark}` : ''}`;
};
// 合い言葉。見せた後に内容か書き先が変わると、合わなくなって書けない
const codeOf = (q, shop, id, settingsId, workId, product, pause) => createHash('sha256').update(JSON.stringify([q, shop, id, settingsId, workId, product, pause])).digest('hex').slice(0, 8);
function preview(row) {
  BOOKS.work.sheets.頼みごと.forEach((h, i) => { if (!blank(row[i])) console.log(`  ${h}: ${row[i]}`); });
}
const sameRow = (a, b) => [J.id, J.shop, J.item, J.act, J.reason, J.by, J.approval, J.state].every((i) => String(a[i] ?? '') === String(b[i] ?? ''))
  && (typeof b[J.value] === 'number' ? toNumber(a[J.value]) === b[J.value] : String(a[J.value] ?? '') === b[J.value]);
const approvalNote = (r) => `承認が要る。書いた後、決める人が設定の表「承認」に次の内容を書く: ${[r[J.id], r[J.shop], r[J.item], r[J.act], r[J.value]].join(' / ')}`;
const NOTE = '店への自動の反映は、まだ作っていない。いまは表に残るだけ。';

// 売れる状態にする頼みごと（登録、在庫を増やす）は、同じ関門を通す
function sellable(q, p, ctx) {
  const errors = [], v = evaluate(ctx, p, { selling: true }), at = dateTime(p.AK);
  console.log(amounts(v.m));
  if (v.note) console.log(v.note);
  if (v.m.left !== v.fresh.left) console.log('今の設定での計算　' + amounts(v.fresh));
  for (const term of v.terms) console.log(`この組み合わせの条件: ${term}　今も合っているかを聞く。`);
  if (v.use !== '判断に使える') errors.push(verdict(v));
  if (blank(p.Y) || /^(未定|未承認|#)/.test(p.Y)) errors.push('承認した人が不明');
  if (!at || at > new Date()) errors.push('承認した日時が無いか正しくない');
  if (!(yen(p.AL) > 0) || yen(p.AL) !== yen(p.K)) errors.push('承認した売値が今の売値と違うか不明');
  if (v.store[17] !== 'そろった') errors.push('出品先がそろっていない（' + (v.store[17] || 'あと何が要るかを確認') + '）');
  if (at) console.log(`承認: ${cell(p.Y) || '不明'}　${p.AK}　仕入れ先や仕入れ値がその後に変わっていれば、承認をもらい直す。`);
  if (q.act === '非公開で登録') {
    if (p.W !== '承認済み') errors.push('状態が承認済みではない');
    for (const col of ['AI', 'AJ']) {
      if (blank(p[col]) || /^#/.test(p[col])) errors.push(headers[columns.indexOf(col)] + 'が空か読めない');
    }
    if (!blank(p.AM)) errors.push(`店の商品番号（${cell(p.AM)}）がもうある。二重に登録しない`);
    return errors;
  }
  const stock = toNumber(p.U, '個');
  const { orders, goods } = ctx;
  const links = new Map(goods.slice(2).map((r) => [r[0], r[4]]));
  const pending = [];
  if (orders.missing) errors.push('「できごと」が無いため、仕入れ前の注文の数が分からない');
  if (orders.drift?.length) errors.push(`注文の値が食い違う: ${orders.drift.join('、')}`);
  const head = orders[1];
  // 自分の番号と同じ形で、番号だけが違うときに限り、別の店とみなす。書き方の違いや「調査中」などは確かめる
  const plain = (v) => String(v ?? '').normalize('NFKC').toUpperCase().replace(/[\s_‐-―−ー-]/g, '').replace(/\d+/g, (n) => BigInt(n));
  const form = (v) => String(v ?? '').normalize('NFKC').toUpperCase().replace(/\s/g, '').replace(/[‐-―−ー]/g, '-').replace(/\d+/g, '#');
  const otherShop = (v) => plain(v) !== plain(p.AA) && form(v) === form(p.AA);
  for (const r of orders.slice(2)) {
    const id = cell(r[0]) || '番号が空';
    const item = orderValue(head, r, '商品の番号');
    const state = orderValue(head, r, '状態');
    if (state === '仕入れ前' && (blank(item) || !links.has(item))) {
      errors.push(`注文 ${id} の商品の番号が「商品」に無いため、番号を確かめる`);
      continue;
    }
    const sameUrl = !blank(p.E) && (links.get(item) === p.E || orderValue(head, r, '仕入れ先のURL') === p.E);
    if (item !== p.A && !sameUrl) continue;
    const shop = String(orderValue(head, r, '店の番号')).trim();
    if (shop !== p.AA && !otherShop(shop)) {
      errors.push(`注文 ${id} の店の番号が空か読めないため、店の番号を確かめ、${cell(p.AA)} と同じ形で入れ直す`);
    } else if (shop !== p.AA) console.log(`注意: 注文 ${id} は店の番号がN01と違うため、取り置きに数えていない。`);
    else if (beforeBuying(head, r)) pending.push(r);
    else if (state === '仕入れ前') errors.push(`注文 ${id} は「仕入れ前」なのに仕入れた日が入っているため、状態を確かめる`);
    else if (['仕入れできない', '購入者へ連絡した'].includes(state)) {
      errors.push(`注文 ${id} は「${state}」。まだ返金していないため、先に注文を確かめる`);
    } else if (!['仕入れ前', '仕入れた', '検品した', '発送した', '返金した', '取り消し', '完了'].includes(state)) {
      errors.push(`注文 ${id} の状態が分からない（${cell(state) || '空'}）。状態を確かめる`);
    }
  }
  if (stock !== null && pending.length + q.value > stock) {
    if (pending.length) {
      errors.push(`仕入れ前の注文 ${pending.map((r) => cell(r[0])).join('、')} の${pending.length}個と新しい在庫 ${q.value} の合計が、仕入れ先の在庫 ${p.U} より多い`);
    } else {
      errors.push(`新しい在庫 ${q.value} が、仕入れ先の在庫 ${cell(p.U) || '不明'} より多い`);
    }
  }
  const stopped = dateTime(p.AN), minute = (d) => Math.floor(d / 60000);
  if (p.W === '停止' && stopped && at && minute(at) === minute(stopped)) {
    errors.push('止めた日時と承認が同じ分のため、止めた時刻より後の分にもう一度承認をもらい、承認した日時を入れ直してもらう');
  } else if (p.W === '停止' && !(stopped && at > stopped)) errors.push('止めた後の承認が無い。今の値で計算し直し、承認の3つの欄（人・日時・売値）を新しくしてもらう');
  return errors;
}

function checkAction(q, p, readTable, goods, asks, pause) {
  const errors = [];
  if (pause === 'はい') {
    console.log('自動の実行は止まっている。店の画面でも止める。');
    if (q.act !== '在庫を0にする') errors.push('N09 が「はい」');
  } else if (pause !== 'いいえ' && q.act !== '在庫を0にする') errors.push('N09 の停止状態が不明');
  if (q.act === '在庫を増やす' && asks.some((r) => r[J.item] === q.item && (blank(r[J.shop]) || r[J.shop] === p.AA)
      && r[J.act] === '在庫を0にする' && ['待ち', '承認待ち'].includes(r[J.state]))) {
    errors.push('同じ商品に待ちの「在庫を0にする」がある');
  }
  if (['非公開で登録', '在庫を増やす'].includes(q.act)) {
    const ctx = settings(readTable, goods);
    if (q.act === '在庫を増やす') {
      ctx.orders = readTable('注文');
      ctx.goods = goods;
    } else warnDuplicate(goods, p);
    errors.push(...sellable(q, p, ctx));
    if (blank(p.AH)) console.log('注意: 最安値は確かめていない。');
    else if (!errors.length && yen(p.AH) < yen(p.K)) console.log('注意: 今の最安値より高い。承認した人が知っているかを確かめる。');
  }
  if (['在庫を増やす', '値段を変える'].includes(q.act) && !['公開中', '非公開で登録', '停止'].includes(p.W)) {
    errors.push('店に登録した商品ではない（状態が公開中・非公開で登録・停止のどれでもない）');
  }
  if (q.act === '値段を変える') {
    const ctx = settings(readTable, goods);
    const v = evaluate(ctx, p, { price: q.value, editing: true });
    if (p.W === '公開中' && v.stopFirst) {
      errors.push('先に店の画面で在庫を0にする（' + v.reasons.join('、') + '）');
    } else if (v.refresh) errors.push(...v.reasons);
    if (v.refresh) {
      throw new Stop(errors.join('、'), '古い値で決めないため、今の仕入れ値と在庫を調べ、調べた日時と一緒に calc で直す', ASK);
    }
    const current = yen(p.K);
    console.log(`今の値 ${amount(current)} → 新しい値 ${amount(q.value)}　${amounts(v.m)}`);
    if (!(current > 0)) errors.push('今の売値が読めない');
    if (v.m.left !== v.fresh.left) console.log('今の設定での計算　' + amounts(v.fresh));
    if (v.m.left === null || v.fresh.left === null) errors.push('残る金額が計算できない');
    else if (v.m.left < 0 || v.fresh.left < 0) errors.push('残る金額が0円未満');
    if (Math.abs(q.value - current) * 100 > current * v.k.K15) v.reasons.push(`今の値からK15（${v.k.K15}%）を超える変更`);
    if (v.reasons.length) console.log('聞く（' + v.reasons.join('、') + '）');
    q.review = [v.m, v.fresh, v.reasons];
  }
  if (errors.length) throw new Stop(errors.join('、'), '不足を確かめ、下書きからやり直す', ASK);
}

function request(o) {
  const q = buildRequest(o);
  if ((o.from || o.paste) && o.confirm !== undefined) throw new Stop('貼り付け用に --confirm は使えません', '貼る内容を本人と確かめる', USAGE);
  if (o.paste && !o.from && !loadConfig()) throw new Stop('商品と店を照合する表が要ります', 'references/setup.md の手順で --from を付ける', ASK);
  const readTable = tableReader(o);
  if (q.act !== '在庫を0にする') versionNote(readTable('必要な版'), true);
  const info = readTable('店の情報'), goods = readTable('商品');
  const own = infoRow(info, 'N01'), shop = own[2];
  if (blank(shop)) throw new Stop('店の番号 N01 が空か重複しています', '店の情報を確かめる', ASK);
  const matches = goods.slice(2).filter((r) => r[0] === q.item);
  if (!matches.length) throw new Stop(`作業の表「商品」に、番号 ${q.item} がありません`, '頼んだ人に番号を聞く', ASK);
  if (matches.length > 1) throw new Stop('商品の番号が重複しています', 'どちらかの番号を直す', ASK);
  const p = productOf(matches[0]);
  if (shop !== p.AA || (o.shop !== undefined && o.shop !== shop)) throw new Stop('店の番号が違います', '店の情報 N01 と商品の店の番号を照合する', ASK);
  checkText('店の番号', String(shop));
  const asks = readTable('頼みごと').slice(2);
  const pause = infoRow(info, 'N09')[2];
  checkAction(q, p, readTable, goods, asks, pause);
  const ids = asks.map((r) => r[0]);
  if (o['last-id'] && !/^J\d+(?:-[a-z0-9]{3})?$/.test(o['last-id'])) throw new Stop('最後の番号が読めません', '例 J003', USAGE);
  const id = nextId([...ids, o['last-id']]);
  const row = toRow(q, id, shop);
  const same = asks.filter((r) => r[J.shop] === shop && r[J.item] === q.item && r[J.act] === q.act && ['待ち', '承認待ち'].includes(r[J.state]));
  console.log(`商品 ${q.item} ${cell(p.B)}　今の売値 ${cell(p.K)}　状態 ${cell(p.W)}`);
  if (own[3] !== '確認済み') console.log(`注意: 店の番号 ${shop} は、まだ「${own[3] || '状態が空'}」。この店でよいかも聞く。`);
  if (same.length) console.log(`注意: 同じ頼みごとが待ちです（${same.map((r) => r[0]).join('、')}）。重ねてよいか聞く。`);
  if (q.approval) console.log(approvalNote(row));
  if (o.from || o.paste) {
    console.log('まだ確かめていないこと: コピー後の変更。本人の返事をもらい、番号が空いていれば「頼みごと」の次の行のA列に貼る。');
    console.log(row.join('\t'));
    console.log(NOTE);
    return;
  }
  const c = needConfig();
  const code = codeOf(q, shop, id, c.settings, c.work, p, pause);
  if (o.confirm === undefined) {
    console.log('下書き（まだ書いていません）。書く先: 作業の表「頼みごと」');
    preview(row);
    console.log(`\n${NOTE}\nこの内容を本人に見せ、よいと返事をもらってから、同じコマンドの最後に次を付けて1回だけ動かす: --confirm ${code}`);
    return;
  }
  if (o.confirm !== code) throw new Stop('見せた下書きと、書く内容が違います。まだ書いていません', '--confirm を外して下書きを作り直し、もう一度見せる。その間に、ほかの人が行を足したときもこうなる', ASK);
  parse(gws(['sheets', 'append_values', '--spreadsheetId', c.work, '--range', '頼みごと!A2', '--values', JSON.stringify([row])]), '「頼みごと」に書く');
  // 書けたという返事だけを信じず、読み直して確かめる
  let after;
  try { after = getRows(c.work, '頼みごと'); } catch (e) { throw new Stop(`書いた後に読み直せませんでした。${e.message}`, '書けているかもしれないので、もう一度書かない。作業の表を開いて、番号を見てもらう', ASK); }
  const hits = after.slice(2).filter((r) => r[0] === id);
  if (hits.length !== 1 || !sameRow(hits[0], row)) {
    throw new Stop(hits.length > 1 ? `番号 ${id} が2行あります。ほかの人と同時に書いた見込み。どちらかの番号を直す` : `書いた後に読み直すと、${id} の行が、見せた内容と違うか見つかりません`, 'もう一度書かない。作業の表「頼みごと」を開いて、直してもらう', ASK);
  }
  console.log(`書きました。読み直して、内容が同じことを確かめました（${now()}）。\n`);
  preview(hits[0]);
  console.log(`\n${NOTE}`);
}

// ---- 入口 ----
const noSheets = () => new Stop('使う表がまだ決まっていません', '管理者からもらった招待の合い言葉があるかを聞き、あれば join。無ければ references/setup.md の「4. 使う表を決める」', NOT_CONNECTED);
function needConfig() {
  const c = loadConfig();
  if (!c) throw noSheets();
  if (c.way === '貼り付け') throw new Stop('つなぎ方が「貼り付け」なので、表を直接は読み書きしない', 'references/setup.md の「貼り付けで進める」。つなぐようにするなら、管理者に招待を作り直してもらう', NOT_CONNECTED);
  return c;
}
function options(args) {
  const o = {}, rest = [];
  const flags = ['paste', 'stdin', 'list', 'rest', 'all'], names = ['do', 'item', 'by', 'value', 'reason', 'confirm', 'last-id', 'shop', 'last', 'from', 'in',
    'site', 'to', 'map', 'seen', 'way', 'link', 'name', 'genre', 'file', 'min-left', 'min-cost', 'max-cost'];
  for (let i = 0; i < args.length; i += 1) {
    const k = args[i].startsWith('--') ? args[i].slice(2) : null;
    if (k === null) rest.push(args[i]);
    else if (flags.includes(k)) o[k] = true;
    else if (names.includes(k) && args[i + 1] !== undefined && !args[i + 1].startsWith('--')) { i += 1; o[k] = args[i].trim(); }
    else throw new Stop(names.includes(k) ? `--${k} の値がありません` : `知らない指定です: --${k}`, 'help で使い方を見る', USAGE);
  }
  return { o, rest };
}
const startHere = '招待の合い言葉をもらっていれば join に渡す。無ければ、references/setup.md の「つなぎ方を選ぶ」。表が無くても見本で試せる';
function status(o) {
  if (o.from) return statusSheets(o);
  const c = loadConfig();
  if (c?.way === '貼り付け') { console.log(tsunagu.pasteGuide(c)); return; }
  if (c) console.log(`OK 使う表を覚えている${c.way ? `（つなぎ方: ${c.way}）` : ''}`);
  const g = findGwscli();
  if (!g) throw new Stop('gwscli（Google公式のコマンド）が入っていません', c ? '本人に聞いてから、references/setup.md の「1. gwscli を入れる」のコマンドを動かす' : startHere, NOT_CONNECTED);
  console.log(`OK gwscli が入っている（コマンド: ${g.show}）`);
  if (!tsunagu.loggedIn(gws)) throw new Stop('Googleにログインしていません', c ? tsunagu.nextOf(c) : startHere, NOT_CONNECTED);
  console.log('OK Googleにログインしている');
  if (!c) throw noSheets();
  console.log(tsunagu.aboutMe());
  statusSheets(o);
  console.log('\nつながっています。');
}
function statusSheets(o) {
  const readTable = tableReader(o);
  console.log(o.from ? '手元の表を読みます。' : '接続した表を読みます。');
  readTable('基準');
  readTable('頼みごと');
  const stop = infoRow(readTable('店の情報'), 'N09');
  console.log('店の情報 N09 自動の実行を止める: ' + (stop[2] || '不明') + '（' + (stop[3] || '状態不明') + '）');
  for (const name of ['必要な版', '認めた気づき']) show(name, readTable(name), Infinity, o.from || 'gwscli');
  aside(() => {
    if (isSample(readTable)) return;
    if (canGuide() && guideFiles().length) console.log('このフォルダには案内がまだ無く、ぼやきや相談が溜まらないことがある。次にすること: folder を動かす');
    const goods = readTable('商品').slice(2).map((r) => ({ id: r[0], state: r[22], checked: r[39] ?? '' }));
    tameru.remind(store(o, readTable), readTable('注文'), goods);
  });
  aside(() => { if (!isSample(readTable)) tameru.unsent(store(o, readTable)); }); // 上が読めなくても、溜まっている数は出す
  console.log(versionNote(readTable('必要な版')));
}
// 入っている版と、管理者が表で決めた版を比べる
const KIT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
function versionNote(rows, requesting = false) {
  let mine;
  try { mine = JSON.parse(readFileSync(join(KIT, 'plugin.json'), 'utf8')).version; } catch { /* 下で「不明」と伝える */ }
  const wants = rows.slice(2).filter((r) => r[0] === 'buppan-kit' && !blank(r[1]));
  const parts = (v) => (/^\d+\.\d+\.\d+$/.test(v ?? '') ? v.split('.').map(Number) : null);
  const have = parts(mine), need = wants.length === 1 ? parts(wants[0][1]) : null;
  const head = `物販キットの版: ${mine ?? '不明'}`;
  if (!wants.length) return `${head}（表に、必要な版の決まりは無い）`;
  if (!have || !need) return `${head}。必要な版と比べられない。管理者に「必要な版」の行を見てもらう`;
  const gap = need[0] - have[0] || need[1] - have[1] || need[2] - have[2];
  if (gap <= 0) return `${head}（必要な版 ${wants[0][1]} を満たす）`;
  if (requesting && wants[0][2] === 'はい') throw new Stop(`${head} は、必要な版 ${wants[0][1]} より古い`, '先に更新する', ASK);
  return `注意: ${head} は、必要な版 ${wants[0][1]} より古い。${wants[0][2] === 'はい' ? '先に更新する' : '早めに更新する'}。更新の仕方: https://github.com/daishiman/buppan-plugins#readme`;
}
// 普段の話でもスキルが開くよう、作業フォルダに案内を置く。AGENTS.md は Codex と Grok、CLAUDE.md は Claude Code が会話の初めに読む
const MARK = '<!-- 物販キット -->';
const GUIDE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../assets/folder-guide.md'), 'utf8');
const guideFiles = () => ['AGENTS.md', 'CLAUDE.md'].filter((f) => !existsSync(f) || !readFileSync(f, 'utf8').includes(MARK));
// ホームに置くと物販でない仕事でも読まれ、このキットを作る場所に置くと配る物に混ざる
const canGuide = () => realpathSync(process.cwd()) !== realpathSync(homedir()) && !existsSync('plugins/buppan-kit');
function folder() {
  if (!canGuide()) { console.log('案内は置いていない: ここは物販の仕事用フォルダではない。仕事用のフォルダを開いて folder を動かす'); return; }
  try {
    const put = [];
    // 片方がもう片方への近道なら、先に足した分が見えるので、1つずつ確かめてから足す
    for (const f of ['AGENTS.md', 'CLAUDE.md']) {
      if (!guideFiles().includes(f)) continue;
      const had = existsSync(f) ? readFileSync(f, 'utf8') : '';
      appendFileSync(f, had ? `${had.endsWith('\n') ? '' : '\n'}\n${GUIDE}` : GUIDE);
      put.push(f);
    }
    console.log(put.length ? `このフォルダの ${put.join(' と ')} に案内を足した。次の会話から、このフォルダで話した仕事の出来事や気づきは、頼まなくても溜まる。やめるときは「物販キット」の目印の間を消す` : '案内はもうある');
  } catch (e) { console.log(`案内を置けなかった（${e.code ?? e.message}）。表はこのまま使える。後で folder を動かす`); }
}
function connect(urls) {
  if (urls.length !== 2) throw new Stop('設定の表と作業の表、2つのURLが要ります', 'どちらがどちらか分からなければ、使う人に聞く', USAGE);
  const [settings, work] = urls.map(sheetId);
  if (settings === work) throw new Stop('2つのURLが同じ表です', '設定の表と作業の表のURLを、1つずつ渡す', USAGE);
  // 取り違えたまま覚えないよう、先に中身を見る
  for (const [id, name] of [[settings, '基準'], [work, '頼みごと']]) checkHeader(name, getRows(id, name));
  saveConfig({ settings, work });
  console.log(`この2つの表を使います。覚えた場所: このパソコンの ${configFile()}`);
  folder();
}
const EVERY = `${MARK}
物販（商品、仕入れ先、注文、売れ行き、お客）の話が出たときだけ、相談、ぼやき、感想だけでも、答える前にスキル \`run-buppan-mujaiko\` を開き、その「溜める」のとおりに残してから答える。ほかの仕事では、この案内を使わない。
<!-- /物販キット -->
`;
function folderAll(o) {
  const at = [[process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'CLAUDE.md'], [process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'AGENTS.md'], [join(homedir(), '.grok'), 'AGENTS.md']]
    .filter(([dir]) => existsSync(dir)).map((p) => join(...p)).filter((f) => !existsSync(f) || !readFileSync(f, 'utf8').includes(MARK));
  if (!at.length) { console.log('案内はもうあるか、入っているAIツールが見つからない'); return; }
  if (o.confirm !== 'はい') throw new Stop(`次のファイルに案内を足すと、どのフォルダで話しても物販の出来事が溜まる。物販でない会話の初めにも、この案内が読まれる\n${at.join('\n')}\n足す文:\n${EVERY}`, 'これを本人に見せ、よければ --confirm はい を付けてもう一度動かす', ASK);
  for (const f of at) {
    const had = existsSync(f) ? readFileSync(f, 'utf8') : '';
    appendFileSync(f, had ? `${had.endsWith('\n') ? '' : '\n'}\n${EVERY}` : EVERY);
  }
  console.log(`案内を足した:\n${at.join('\n')}\n次の会話から効く。やめるときは「物販キット」の目印の間を消す`);
}
function saveConfig(c) {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  writeFileSync(configFile(), `${JSON.stringify({ ...c, savedAt: now() }, null, 2)}\n`, { mode: 0o600 });
}
function joinTeam(rest, o) {
  if (rest.length !== 1) throw new Stop('招待の合い言葉がありません', '管理者からもらった、buppan1- で始まる1行を渡す', USAGE);
  tsunagu.join_(rest[0], o, existsSync(configFile()) ? loadConfig() : null, saveConfig, checkText);
  folder();
  console.log('');
  status({});
}
function loginGoogle() {
  const g = findGwscli();
  if (!g) { status({}); return; } // 先にすることを案内して止まる
  if (tsunagu.login(loadConfig(), g.file, nextStep)) status({});
}
function read(rest, o) {
  const name = rest[0];
  if (rest.length !== 1 || !bookOf(name)) throw new Stop(`読めるシートではありません: ${rest.join(' ') || '（指定なし）'}`, `読めるのは ${Object.values(BOOKS).flatMap((b) => Object.keys(b.sheets)).join('、')}`, USAGE);
  const last = o.last === undefined ? 50 : toNumber(o.last);
  if (!(Number.isInteger(last) && last > 0)) throw new Stop('--last は1以上の整数にする', 'help で使い方を見る', USAGE);
  const readTable = tableReader(o);
  const rows = o.stdin ? tableText(readFileSync(0, 'utf8')) : readTable(name);
  if (o.stdin) checkHeader(name, rows);
  const linked = !o.stdin || o.from;
  const base = linked && name === '試算' ? readTable('基準') : null;
  const ctx = !linked ? null : name === '商品' ? settings(readTable, rows) : name === '注文' ? {
    rules: judge(readTable('基準')), shop: infoRow(readTable('店の情報'), 'N01')[2],
  } : null;
  show(name, rows, last, o.from || (o.stdin ? '貼り付け' : 'gwscli'), base, ctx);
}

export function main(argv) {
  const action = argv.indexOf('--do');
  if (argv.includes('request') && action >= 0 && ['在庫を0にする', '在庫を０にする'].includes(argv[action + 1]?.trim())) {
    console.log('先に店の画面で、この商品の在庫を0にする。この記録だけでは、店の販売は止まらない。');
  }
  try {
    const { o, rest: [command, ...rest] } = options(argv);
    if (o.do === '在庫を０にする') o.do = '在庫を0にする';
    if (o.from === '' || (o.from && command === 'connect')) throw new Stop('--from は手元の読み取り用です', 'help で使い方を見る', USAGE);
    if (command === 'status') status(o);
    else if (command === 'calc' && !rest.length) calc(o);
    else if (command === 'connect') connect(rest);
    else if (command === 'join') joinTeam(rest, o);
    else if (command === 'invite' && !rest.length) { const c = loadConfig(); if (!c) throw noSheets(); tsunagu.invite(o, c); }
    else if (command === 'client' && !rest.length) tsunagu.client(o, loadConfig(), gws);
    else if (command === 'login' && !rest.length) loginGoogle();
    else if (command === 'me' && !rest.length) tsunagu.meCommand(o, checkText);
    else if (command === 'folder' && !rest.length) { if (o.all) folderAll(o); else folder(); }
    else if (command === 'read') read(rest, o);
    else if (command === 'take' && !rest.length) takeCommand(o);
    else if (command === 'orders' && !rest.length) ordersCommand(o);
    else if (command === 'log' && !rest.length) logCommand(o);
    else if (command === 'request' && !rest.length) request(o);
    else if (command === 'help' || command === undefined) console.log(HELP);
    else throw new Stop(`知らない使い方です: ${argv.join(' ')}`, 'help で使い方を見る', USAGE);
    return 0;
  } catch (err) {
    // AIツールの制限で、ホームのフォルダを読み書きできないことがある
    const e = ['EPERM', 'EACCES', 'EROFS'].includes(err.code)
      ? new Stop(`このツールの制限で、フォルダを開けません（${err.path ?? err.code}）`, 'コマンドの許可を求めて、もう一度動かす。許可できなければ references/setup.md の「貼り付けで進める」', NOT_CONNECTED) : err.stop ? new Stop(err.message, err.next, err.code) : err;
    if (!(e instanceof Stop)) throw e;
    console.log(`止まりました: ${e.message}\n次にすること: ${e.next}`);
    return e.code;
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) process.exitCode = main(process.argv.slice(2));
