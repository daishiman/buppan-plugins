// どの道具も使う、いちばん下の部品。ほかの道具は読み込まない。
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT = join(dirname(fileURLToPath(import.meta.url)), '../../..');

// ---- 止まり方。何が起きたかと、次にすることを必ず組で伝える ----
export const USAGE = 2, NOT_CONNECTED = 3, ASK = 4; // 終了番号
export class Stop extends Error {
  // missing: 表やシートがまだ無いだけで、ほかの作業は続けてよい
  constructor(message, next, code = 1, missing = false) { super(message); Object.assign(this, { next, code, missing }); }
}
export const fail = (message, next, code = USAGE) => { throw new Stop(message, next, code); };

// ---- 値 ----
export const blank = (v) => v === '' || v === undefined || v === null;
// 見せた下書きと、書く内容が同じかを確かめる合い言葉
export const codeOf = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 8);

// ---- JSON ----
export const readJson = (file) => JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8').replace(/^\uFEFF/, ''));
// このパソコンに覚えさせる物は、本人だけが読める形で置く
export const saveJson = (file, v) => {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`, { mode: 0o600 });
};
// gwscli の返事は包みが何重かになり、文の中にJSONが入ることもある。その中から、当てはまる物を探す
export function dig(j, pick) {
  if (!j || typeof j !== 'object') return null;
  const found = pick(j);
  if (found) return found;
  for (const c of [j.structuredContent, j.content, j.file, ...(Array.isArray(j.content) ? j.content : [])]) {
    let v = c;
    if (typeof c?.text === 'string') try { v = JSON.parse(c.text); } catch { continue; }
    const hit = dig(v, pick);
    if (hit) return hit;
  }
  return null;
}

// ---- 表の形。見出しの名前と順、選べる値は、ひな形だけに書く ----
const sheets = ['settings', 'work'].flatMap((n) => readJson(join(KIT, 'assets/hinagata', `${n}.json`)).sheets);
export const sheetOf = (name) => sheets.find((s) => s.name === name);
// 「試算」だけは列の並びでなく、4行目に見出しを置いた計算の表
export const headsOf = (name) => sheetOf(name).columns?.map((c) => c.name)
  ?? sheetOf(name).cells.filter(([at]) => /^[A-Z]4$/.test(at)).map(([, v]) => v);

// 下書きを見せて止まるときの案内。返事の前に書かないという約束なので、言い方を1つにする
export const askFirst = (code) => `この内容を本人に見せ、よいと返事をもらってから、同じコマンドの最後に次を付けて1回だけ動かす: --confirm ${code}`;
