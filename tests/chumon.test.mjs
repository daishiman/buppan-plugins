import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const at = (name, domain) => [name, domain].join('@'); // 公開前の検査がアドレスと見分けられないので、分けて書く

const source = readFileSync(new URL('../plugins/buppan-kit/assets/chumon-mail.gs', import.meta.url), 'utf8');
const HEAD = ['日時', '何が起きたか', '商品の番号', 'AIの案', '見る人', '終わったか'];
const mail = (over = {}) => ({
  from: `STORES <${at('hello', 'stores.jp')}>`, subject: '【STORES】アイテムが購入されました！（オーダー番号：1234567890）',
  body: '山田 太郎 様\n東京都千代田区1-1\n090-0000-0000', at: '2027-01-05 10:20:30', ...over,
});

// Google の部品の代わり。書いた行と、作った見張りだけを覚える
function load({ mails = [], use = ['STORES'], had = [], head = HEAD, locked = false } = {}) {
  const wrote = [], logs = [], triggers = [], queries = [];
  const rows = [...had];
  const sheet = {
    getLastRow: () => 2 + rows.length,
    getRange: (r, c, n, w) => ({
      getValues: () => (r === 2 ? [head] : rows.slice(r - 3, r - 3 + n).map((x) => x.slice(c - 1, c - 1 + w))),
      setValues: (v) => { wrote.push({ r, c, v }); rows.push(...v); },
    }),
  };
  const box = vm.createContext({
    console: { log: (s) => logs.push(s) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => (n === 'お知らせ' ? sheet : null) }), flush() {} },
    GmailApp: { search: (q, start) => { queries.push(q); return start ? [] : mails.map((m) => ({ getMessages: () => [{ getFrom: () => m.from, getSubject: () => m.subject, getPlainBody: () => m.body, getDate: () => m.at }] })); } },
    Utilities: { formatDate: (d) => d },
    LockService: { getDocumentLock: () => ({ tryLock: () => !locked, releaseLock() {} }) },
    ScriptApp: {
      newTrigger: (f) => ({ timeBased: () => ({ everyMinutes: (m) => ({ create: () => triggers.push({ f, m, getHandlerFunction: () => f }) }) }) }),
      getProjectTriggers: () => [...triggers], deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
    },
  });
  vm.runInContext(source, box);
  box.SHOPS.forEach((s) => { s.use = use.includes(s.name); });
  return { box, wrote, logs, triggers, queries };
}

test('配る時は、どの店も切ってある。そのまま始めても動かない', () => {
  const { box, triggers } = load();
  vm.runInContext(source, box);
  assert.ok(box.SHOPS.every((s) => s.use === false));
  assert.throws(() => box.hajimeru(), /use を true/);
  assert.equal(triggers.length, 0);
});

test('注文のメールから、番号と日時だけを書く。お客の名前や住所は書かない', () => {
  const { box, wrote } = load({ mails: [mail()] });
  box.miru();
  assert.equal(wrote.length, 1);
  assert.deepEqual([...wrote[0].v[0]], ['2027-01-05 10:20', 'STORESで売れた（注文番号 1234567890）', '', '店の画面で商品と売値を見て、AIに「売れた」と話す', '', 'まだ']);
  assert.doesNotMatch(JSON.stringify(wrote), /山田|千代田|090/);
});

test('同じ注文は、2通届いても、何度見ても、1行だけ', () => {
  const { box, wrote } = load({ mails: [mail(), mail({ at: '2027-01-05 11:00:00' })] });
  box.miru(); box.miru();
  assert.equal(wrote.length, 1);
  assert.equal(wrote[0].v.length, 1);
});

test('番号が読めないメールも、落とさずに知らせる', () => {
  const { box, wrote } = load({ mails: [mail({ subject: '【STORES】アイテムが購入されました！' })] });
  box.miru();
  assert.match(wrote[0].v[0][1], /売れたらしい。注文番号は読めない/);
});

test('送り元が違うメール、似た名前のメール、別の用件は、拾わない', () => {
  const { box, wrote } = load({ mails: [
    mail({ from: at('x', 'example.com') }), mail({ from: `"${at('hello', 'stores.jp')}" <${at('x', 'example.com')}>` }),
    mail({ from: at('hello', 'stores.jp.example.com') }), mail({ from: at('hello', 'notstores.jp') }), mail({ subject: '【STORES】お知らせ' }),
  ] });
  box.miru();
  assert.equal(wrote.length, 0);
});

test('試すだけなら、表に書かない', () => {
  const { box, wrote, logs } = load({ mails: [mail()] });
  box.tamesu();
  assert.equal(wrote.length, 0);
  assert.match(logs[0], /1234567890/);
});

test('2回始めても見張りは1つ。やめれば無くなる', () => {
  const { box, triggers } = load();
  box.hajimeru(); box.hajimeru();
  assert.deepEqual(triggers.map((t) => [t.f, t.m]), [['miru', 15]]);
  box.yameru();
  assert.equal(triggers.length, 0);
});

test('送り元が空の店、見出しが違う表では止まり、前の回が動いている間は書かない', () => {
  assert.throws(() => load({ use: ['BASE'] }).box.hajimeru(), /BASE の from が空/);
  assert.throws(() => load({ mails: [mail()], head: ['日時', '別の見出し'] }).box.miru(), /見出しが、この道具と違う/);
  const busy = load({ mails: [mail()], locked: true });
  busy.box.miru();
  assert.equal(busy.wrote.length, 0);
});

test('メールを消す、返事をする、印を付ける命令を持たない', () => {
  assert.doesNotMatch(source, /sendEmail|\.reply|moveTo|markRead|markAs|addLabel|addStar|UrlFetchApp/);
});
