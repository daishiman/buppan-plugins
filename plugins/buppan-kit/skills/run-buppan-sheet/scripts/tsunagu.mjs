// チームで使うときの「つなぎ方」。招待を作る・受ける、接続ファイルの登録、ログイン、使う人ごとの調整を受け持つ。
// 接続ファイルとログイン情報の中身は、読まない・見せない・写さない。預かるのは gwscli（Google公式のコマンド）だけ。
import { spawn, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const USAGE = 2, NOT_CONNECTED = 3, ASK = 4;
const fail = (message, next, code = USAGE) => { throw Object.assign(new Error(message), { next, code, stop: true }); };
const SETUP = 'references/setup.md';

// つなぎ方。file は接続ファイルをチームで1つ使い回せるか
export const WAYS = {
  社内: { file: true, about: 'Google Workspace（会社のGoogle）の人だけで使う。接続は管理者が1つ作り、全員で使う', before: '接続の対象（Audience）が「内部（Internal）」' },
  社外も: { file: true, about: '会社の外の人や、無料のGoogleアカウントの人もいる（100人まで）。接続は管理者が1つ作り、全員で使う。許可のとき「確認されていないアプリ」と出る', before: '接続の対象（Audience）が「外部（External）」で、公開の状態が「本番（In production）」。「テスト中」のままだと、7日ごとに全員のログインが切れる' },
  '1人': { file: false, about: '自分だけで使う。自分用の接続を作る。ほかの人には渡せない', before: '' },
  貼り付け: { file: false, about: 'Googleとつながない。表はブラウザで開き、AIには貼り付けて渡す', before: '' },
};

export const configDir = () => process.env.BUPPAN_HOME ?? join(homedir(), '.buppan');
const meFile = () => join(configDir(), 'me.json');
const save = (file, value) => {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
};

// ---- 使う人ごとの調整。このパソコンだけに置き、表には書かない ----
export function me() {
  if (!existsSync(meFile())) return {};
  try { const m = JSON.parse(readFileSync(meFile(), 'utf8')); if (m && typeof m === 'object' && !Array.isArray(m)) return m; } catch { /* 下で伝える */ }
  return fail(`あなたの設定を読めません: ${meFile()}`, 'そのファイルを消してよいか本人に聞き、消してから me で入れ直す', ASK);
}
const AMOUNTS = { 'min-left': '残す金額', 'min-cost': '仕入れ値の下限', 'max-cost': '仕入れ値の上限' };
// 1や0、lやoは見間違えるので使わない
const newMark = () => Array.from({ length: 3 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');
function change(m, o, check) {
  const next = { ...m };
  const text = (key, label, v) => { if (v === 'なし') delete next[key]; else next[key] = check(label, v); };
  if (o.name !== undefined) text('名前', '名前', o.name);
  if (o.genre !== undefined) {
    if (o.genre === 'なし') delete next.担当ジャンル;
    else next.担当ジャンル = o.genre.split(/[、,，]/).map((s) => s.trim()).filter(Boolean).map((s) => check('担当ジャンル', s));
  }
  for (const [k, label] of Object.entries(AMOUNTS)) {
    if (o[k] === undefined) continue;
    if (o[k] === 'なし') { delete next[label]; continue; }
    const n = Number(o[k].normalize('NFKC').replace(/[,円\s]/g, ''));
    if (!Number.isSafeInteger(n) || n < 0) fail(`${label}「${o[k]}」を読めません`, '8000 のような円の整数か「なし」を渡す');
    next[label] = n;
  }
  if (next.仕入れ値の下限 > next.仕入れ値の上限) fail('仕入れ値の下限が、上限より大きい', 'どちらの金額が正しいかを本人に聞く', ASK);
  return next;
}
export const aboutMe = (m = me()) => {
  const parts = [m.名前 && `名前 ${m.名前}`, m.担当ジャンル?.length && `担当ジャンル ${m.担当ジャンル.join('・')}`,
    ...Object.values(AMOUNTS).map((k) => m[k] !== undefined && `${k} ${m[k].toLocaleString('ja-JP')}円`)].filter(Boolean);
  return parts.length ? `あなたの設定: ${parts.join('、')}` : 'あなたの設定: まだ無い';
};
export function meCommand(o, check) {
  const next = change(me(), o, check);
  if (['name', 'genre', ...Object.keys(AMOUNTS)].some((k) => o[k] !== undefined)) save(meFile(), next);
  console.log(`${aboutMe(next)}\n金額は、みんなの「基準」より厳しくするときだけ効く。緩めたいときは、表の「基準」を変えてもらう`);
}
// 共有の基準を満たした候補を、本人の好みでさらに絞る。緩める方向には使わない
export function myReasons({ genre, cost, left }, m = me()) {
  const out = [];
  if (m.担当ジャンル?.length && genre && !m.担当ジャンル.includes(genre)) out.push(`担当ジャンルでない（${genre}）`);
  if (m.残す金額 !== undefined && Number.isFinite(left) && left < m.残す金額) out.push(`残る金額が、あなたの ${m.残す金額}円 に届かない`);
  if (m.仕入れ値の下限 !== undefined && Number.isFinite(cost) && cost < m.仕入れ値の下限) out.push(`仕入れ値が、あなたの下限 ${m.仕入れ値の下限}円 より安い`);
  if (m.仕入れ値の上限 !== undefined && Number.isFinite(cost) && cost > m.仕入れ値の上限) out.push(`仕入れ値が、あなたの上限 ${m.仕入れ値の上限}円 より高い`);
  return out;
}

// ---- 招待 ----
const HEAD = 'buppan1-';
const ID = /^[A-Za-z0-9_-]{20,}$/;
// 合い言葉に入るリンクは、あとで人が開く。Googleドライブの中だけにする
const isDrive = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && u.hostname === 'drive.google.com' && !u.username; } catch { return false; } };
const noWay = (v) => fail(`つなぎ方「${v ?? ''}」はありません`, `次から選んでもらう: ${Object.entries(WAYS).map(([k, w]) => `${k}＝${w.about}`).join(' ／ ')}`, v ? USAGE : ASK);
export function invite(o, config) {
  const way = Object.hasOwn(WAYS, o.way ?? '') ? WAYS[o.way] : noWay(o.way);
  if (o.link !== undefined && !way.file) fail(`「${o.way}」では接続ファイルを配らない`, '--link を外す');
  if (o.link !== undefined && !isDrive(o.link)) fail('接続ファイルの置き場は、Googleドライブのリンクにする', 'https://drive.google.com/ で始まるリンクを渡す');
  if (way.file && !o.link) fail('接続ファイルの置き場が分からない', `管理者が接続ファイルをGoogleドライブに置き、そのリンクを --link で渡す。まだ作っていなければ ${SETUP} の「管理者が最初に1回すること」`, ASK);
  const code = HEAD + Buffer.from(JSON.stringify({ s: config.settings, w: config.work, y: o.way, ...(o.link && { l: o.link }) })).toString('base64url');
  const steps = ['AIツールで、物販の仕事用フォルダを開く（キットがまだなら先に入れる: https://github.com/daishiman/buppan-plugins#readme ）',
    `次の1行をAIに貼って、「物販キットをこれで始めたい」と言う\n${code}`,
    ...(o.way === '貼り付け' ? [] : ['AIの案内どおりに進め、Googleの画面が出たら、自分のアカウントで許可する（最初の1回）'])];
  console.log(`送る文（ここから）\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n送る文（ここまで）\n
送る前に、管理者が確かめること:
- 2つの表を、使う人のGoogleアカウントに共有した（作業の表は「編集者」、設定の表は、値を変える人だけ「編集者」、ほかは「閲覧者」）${way.before ? `\n- ${way.before}` : ''}${way.file ? '\n- 接続ファイルの置き場を、使う人だけに共有した（「リンクを知っている全員」にしない）' : ''}
合い言葉に、鍵やログイン情報は入っていない。表の場所は分かるので、チームの中だけで渡す。抜けた人には、表と置き場の共有を外す`);
}
export function readInvite(text) {
  const bad = () => fail('招待の合い言葉を読めません', `${HEAD} で始まる1行を、欠けないようにもう一度貼ってもらう。だめなら、管理者に作り直してもらう`);
  const code = String(text).trim();
  if (!code.startsWith(HEAD)) return bad();
  let q;
  try { q = JSON.parse(Buffer.from(code.slice(HEAD.length), 'base64url').toString('utf8')); } catch { return bad(); }
  if (!q || ![q.s, q.w].every((v) => typeof v === 'string' && ID.test(v)) || q.s === q.w || !Object.hasOwn(WAYS, q.y ?? '') || (q.l !== undefined && !isDrive(q.l))) return bad();
  return { settings: q.s, work: q.w, way: q.y, ...(q.l && { link: q.l }) };
}
export function join_(text, o, had, writeConfig, check) {
  const q = readInvite(text);
  const differs = had && (had.settings !== q.settings || had.work !== q.work);
  if (differs && o.confirm !== 'はい') fail('このパソコンは、別の店の表を覚えている', '替えてよいかを本人に聞き、よければ --confirm はい を付けてもう一度動かす', ASK);
  const m = change(me(), o, check);
  if (!m.名前) fail('あなたの名前が分からない', '表に残す呼び名（名字など）を本人に聞き、--name で渡す', ASK);
  // 2人が同時に番号を取っても重ならないよう、人ごとの印を付ける
  save(meFile(), { ...m, 印: m.印 ?? newMark() });
  writeConfig(q);
  console.log(`招待を受け取った。つなぎ方: ${q.way}\n${aboutMe(m)}`);
}
export const pasteGuide = (c) => `つなぎ方: 貼り付け（Googleとはつながない）
設定の表: https://docs.google.com/spreadsheets/d/${c.settings}/edit
作業の表: https://docs.google.com/spreadsheets/d/${c.work}/edit
次にすること: 表をブラウザで開き、${SETUP} の「貼り付けで進める」で進める`;

// ---- 接続ファイルの登録とログイン ----
const NAME = /^client_secret[A-Za-z0-9._-]*(?: ?\(\d+\))?\.json$/;
function newest(dir) {
  let names = [];
  try { names = readdirSync(dir); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  return names.filter((n) => NAME.test(n)).map((n) => join(dir, n)).filter((f) => lstatSync(f).isFile())
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
}
export const loggedIn = (gws) => { const a = gws(['auth', 'status']); return a.status === 0 && !/no logged in user/i.test(a.text + a.err); };
const howToGet = (c) => (c?.link ? `本人に次のリンクを開いて、接続ファイルをダウンロードしてもらう: ${c.link}`
  : c?.way && WAYS[c.way]?.file ? '管理者に、接続ファイルの置き場を聞く' : `${SETUP} の「1人で使うとき」で、自分用の接続を作ってダウンロードしてもらう`);
export function client(o, c, gws) {
  if (c?.way === '貼り付け') fail('つなぎ方が「貼り付け」なので、接続ファイルは要らない', 'status で表の場所を見る');
  const file = o.file ? resolve(o.file) : newest(join(homedir(), 'Downloads'));
  if (!file) fail('ダウンロードのフォルダに、接続ファイル（client_secret で始まる .json）が無い', `${howToGet(c)}。別の場所に置いたなら --file で渡す`, NOT_CONNECTED);
  if (!existsSync(file) || !lstatSync(file).isFile()) fail('接続ファイルが見つからない', '置いた場所を確かめて、--file で渡す');
  if (o.confirm !== 'はい' && loggedIn(gws)) fail('このパソコンは、もうGoogleにログインしている。登録し直すと、今のログインは消える', 'gwscli をほかの仕事で使っていないかを本人に聞き、よければ --confirm はい を付けてもう一度動かす', ASK);
  const r = gws(['auth', 'setup', `--oauth_client_file=${file}`], 'Y\n');
  // 返事に接続の中身が混じるおそれがあるので、そのままは見せない
  if (r.status !== 0) fail('接続ファイルを登録できなかった', '管理者に、種類が「デスクトップ アプリ」の接続ファイルかを確かめてもらい、もう一度ダウンロードする', NOT_CONNECTED);
  save(meFile(), { ...me(), 接続ファイル: '登録済み' });
  console.log(`OK 接続ファイルを登録した\nダウンロードした物はもう要らない。本人に聞いてから消す: ${file}\n次にすること: login を動かす`);
}

// ログインは、人が許可を押すまで終わらない。AIツールはコマンドを途中で止めるので、切り離して動かす
const SCOPE = 'sheets append_values';
const logFile = () => join(configDir(), 'login.log'), doneFile = () => join(configDir(), 'login.done');
const LIMIT = 10 * 60000;
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const clear = () => { for (const f of [logFile(), doneFile()]) rmSync(f, { force: true }); };
const tell = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
function open(url) {
  if (process.env.BUPPAN_NO_OPEN) return;
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : ['xdg-open', [url]];
  spawnSync(cmd, args, { stdio: 'ignore', timeout: 5000 }); // 開けなくても、URLは下で見せている
}
export function login(c, file, nextStep, wait = Number(process.env.BUPPAN_WAIT ?? 90) * 1000) {
  if (c?.way === '貼り付け') fail('つなぎ方が「貼り付け」なので、ログインは要らない', 'status で表の場所を見る');
  // 待つのをやめた後に許可が終わっていたら、その結果を受け取る。もう一度許可を求めない
  const last = [logFile(), doneFile()].filter((f) => existsSync(f)).map((f) => statSync(f).mtimeMs);
  const going = existsSync(logFile()) && Date.now() - Math.max(...last) < LIMIT;
  if (!going) {
    clear();
    mkdirSync(configDir(), { recursive: true, mode: 0o700 });
    const out = openSync(logFile(), 'wx', 0o600);
    spawn(process.execPath, [fileURLToPath(import.meta.url), 'login-run', file, doneFile()], { detached: true, windowsHide: true, stdio: ['ignore', out, out] }).unref();
    closeSync(out);
  }
  const end = Date.now() + wait;
  let url;
  while (!existsSync(doneFile())) {
    const found = tell(logFile()).match(/https:\/\/accounts\.google\.com\/\S+/)?.[0];
    if (found && !url) {
      url = found;
      console.log(`Googleの許可の画面を開く。開かなければ、このパソコンのブラウザで次を開く:\n${url}\n本人が、表を共有してもらったアカウントを選び、許可を押す。AIは代わりに押さない`);
      if (!going) open(url);
    }
    if (Date.now() > end) {
      console.log(url ? '許可を待っている（10分まで）。許可したら、もう一度 login を動かす' : 'まだ許可の画面が出ていない。少し待って、もう一度 login を動かす');
      return false;
    }
    sleep(300);
  }
  const said = tell(logFile()), ok = tell(doneFile()).trim() === '0';
  clear();
  if (!ok) fail('Googleにログインできなかった', /timed? ?out|ETIMEDOUT/i.test(said) || !said ? 'もう一度 login を動かす' : nextStep(said), NOT_CONNECTED);
  console.log('OK Googleにログインした');
  return true;
}
// つながるまでの「次にすること」を1つだけ返す
export const nextOf = (c, m = me()) => {
  if (m.接続ファイル) return 'login を動かす';
  return `接続ファイルをまだ登録していなければ、${howToGet(c)}。その後 client を動かす。登録が済んでいれば login を動かす`;
};
// ログインに関わる失敗の言い分け。当てはまらなければ null
export function authStep(said) {
  if (/org_internal/i.test(said)) return '選んだアカウントが、会社のGoogleではない。会社のアカウントで login をやり直す。会社の外の人がいるなら、管理者がつなぎ方を「社外も」に変える';
  if (/client_user_mismatch/i.test(said)) return 'この接続は、作った本人しか使えない種類。チームで使うなら、管理者が「社内」か「社外も」の接続を作り、招待を送り直す';
  if (/access_denied/i.test(said)) return '許可が押されなかったか、許されていないアカウント。表を共有してもらったアカウントで login をやり直す。だめなら、管理者に接続が「テスト中」のままでないかを見てもらう';
  if (/invalid_grant|token.*(?:expired|revoked)|(?:expired|revoked).*token/i.test(said)) return 'ログインが切れた。login を動かす。1週間ほどで何度も切れるなら、管理者に接続を「テスト中」から「本番」に変えてもらう';
  return null;
}

if (process.argv[2] === 'login-run' && process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , , file, done] = process.argv, js = /\.m?js$/.test(file), args = ['auth', 'login', SCOPE];
  const r = spawnSync(js ? process.execPath : file, js ? [file, ...args] : args, { stdio: ['ignore', 'inherit', 'inherit'], timeout: LIMIT, windowsHide: true });
  // 書きかけを読まれないよう、書き終えてから名前を付ける
  writeFileSync(`${done}.tmp`, String(r.status ?? 1), { mode: 0o600 });
  renameSync(`${done}.tmp`, done);
}
