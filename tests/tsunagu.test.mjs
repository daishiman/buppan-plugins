// チームで使うときのつなぎ方。Google の代わりに、接続の登録とログインだけをまねる代役の gwscli を使う
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { authStep, myReasons, readInvite } from '../plugins/buppan-kit/skills/run-buppan-sheet/scripts/tsunagu.mjs';
import { root } from '../scripts/harness.mjs';

const SCRIPT = join(root, 'plugins/buppan-kit/skills/run-buppan-sheet/scripts/sheet.mjs');
const A = 'A'.repeat(44), B = 'B'.repeat(44), LINK = 'https://drive.google.com/drive/folders/mihon';
const url = (id) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const FAKE = `
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const f = process.env.FAKE_STATE, s = JSON.parse(readFileSync(f, 'utf8')), a = process.argv.slice(2);
appendFileSync(f + '.calls', JSON.stringify(a) + '\\n');
const save = () => writeFileSync(f, JSON.stringify(s));
if (a[1] === 'status') { console.log(s.login ? 'Logged in as someone@example.invalid' : 'No logged in user found.'); process.exit(0); }
if (a[1] === 'setup') {
  if (readFileSync(0, 'utf8') !== 'Y\\n' || s.badClient) { console.error('Error: invalid client himitsu-no-nakami'); process.exit(1); }
  s.client = true; s.login = false; save(); process.exit(0);
}
if (a[1] === 'login') {
  if (!s.client) { console.error('Error: no OAuth client configured'); process.exit(1); }
  console.log('Open the following URL: https://accounts.google.com/o/oauth2/auth?client_id=mihon');
  while (s.wait && !existsSync(f + '.allow')) await new Promise((r) => setTimeout(r, 100));
  if (s.refuse) { console.error('Error: ' + s.refuse); process.exit(1); }
  s.login = true; save(); process.exit(0);
}
console.error('Error: PERMISSION_DENIED'); process.exit(1);
`;
function setup(t, state = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'buppan-tsunagu-')), home = join(dir, 'home'), work = join(dir, 'shigoto'), keep = join(dir, 'buppan');
  for (const d of [home, work, join(home, 'Downloads')]) mkdirSync(d, { recursive: true });
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const file = join(dir, 'state.json'), fake = join(dir, 'gwscli.mjs');
  writeFileSync(file, JSON.stringify(state)); writeFileSync(fake, FAKE);
  const run = (args, env = {}) => new Promise((done) => {
    const p = spawn(process.execPath, [SCRIPT, ...args], { cwd: work, env: { ...process.env, HOME: home, USERPROFILE: home, BUPPAN_HOME: keep, BUPPAN_GWSCLI: fake, FAKE_STATE: file, BUPPAN_NO_OPEN: '1', BUPPAN_WAIT: '60', ...env } });
    let out = '';
    for (const o of [p.stdout, p.stderr]) o.setEncoding('utf8').on('data', (d) => { out += d; });
    p.stdin.end();
    p.on('close', (code) => done({ code, out }));
  });
  const remember = (o = {}) => { mkdirSync(keep, { recursive: true }); writeFileSync(join(keep, 'sheets.json'), JSON.stringify({ settings: A, work: B, ...o })); };
  const json = (name) => JSON.parse(readFileSync(join(keep, name), 'utf8'));
  return { allow: () => writeFileSync(`${file}.allow`, ''), dir, home, work, keep, run, remember, json, calls: () => (existsSync(`${file}.calls`) ? readFileSync(`${file}.calls`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []) };
}
const codeIn = (out) => out.match(/^buppan1-\S+$/m)?.[0];
const makeCode = (q) => `buppan1-${Buffer.from(JSON.stringify(q)).toString('base64url')}`;
const secret = (s, name = 'client_secret_1.apps.googleusercontent.com.json') => { const f = join(s.home, 'Downloads', name); writeFileSync(f, '{"installed":"himitsu-no-nakami"}'); return f; };

describe('招待', { concurrency: 4 }, () => {
  test('管理者の招待を受け取ると、表とつなぎ方を覚え、次にすることが1つ出る', async (t) => {
    const s = setup(t);
    s.remember();
    const made = (await s.run(['invite', '--way', '社内', '--link', LINK]));
    assert.equal(made.code, 0, made.out);
    assert.match(made.out, /内部（Internal）/);
    const m = setup(t), r = (await m.run(['join', codeIn(made.out), '--name', '担当A', '--genre', '家電、工具']));
    assert.equal(r.code, 3, r.out);
    assert.match(r.out, /名前 担当A、担当ジャンル 家電・工具/);
    assert.ok(r.out.includes(LINK));
    assert.equal(r.out.match(/次にすること:/g).length, 1);
    const c = m.json('sheets.json'), me = m.json('me.json');
    assert.deepEqual([c.settings, c.work, c.way, c.link], [A, B, '社内', LINK]);
    assert.match(me.印, /^[a-z0-9]{3}$/);
    if (process.platform !== 'win32') for (const f of ['sheets.json', 'me.json']) assert.equal(statSync(join(m.keep, f)).mode & 0o77, 0);
  });
  test('つなぎ方が無い、置き場が無い、ドライブの外のリンクでは招待を作らない', async (t) => {
    const s = setup(t);
    assert.equal((await s.run(['invite', '--way', '社内'])).code, 3);
    s.remember();
    for (const [args, code] of [[[], 4], [['--way', 'その他'], 2], [['--way', '社内'], 4], [['--way', '社外も', '--link', 'https://drive.google.com.example.com/x'], 2], [['--way', '1人', '--link', LINK], 2]]) {
      const r = (await s.run(['invite', ...args]));
      assert.equal(r.code, code, r.out); assert.equal(codeIn(r.out), undefined);
    }
  });
  test('欠けた招待や、作り変えた招待は受け取らない', () => {
    const ok = { s: A, w: B, y: '社内', l: LINK };
    assert.equal(readInvite(` ${makeCode(ok)}\n`).way, '社内');
    for (const bad of [makeCode(ok).slice(0, 40), 'buppan2-abc', makeCode({ ...ok, w: A }), makeCode({ ...ok, s: '../x' }), makeCode({ ...ok, y: 'toString' }), makeCode({ ...ok, l: 'http://drive.google.com/x' }), makeCode({ ...ok, l: 'https://example.com/' }), makeCode(null)]) {
      assert.throws(() => readInvite(bad), /読めません/);
    }
  });
  test('名前が無ければ聞く。別の店を覚えていれば、確かめてから替える', async (t) => {
    const s = setup(t), code = makeCode({ s: A, w: B, y: '貼り付け' });
    assert.equal((await s.run(['join', code])).code, 4);
    assert.ok(!existsSync(join(s.keep, 'sheets.json')));
    s.remember({ work: 'C'.repeat(44) });
    assert.equal((await s.run(['join', code, '--name', '担当A'])).code, 4);
    assert.equal(s.json('sheets.json').work, 'C'.repeat(44));
    const r = (await s.run(['join', code, '--name', '担当A', '--confirm', 'はい']));
    assert.equal(r.code, 0, r.out);
    assert.equal(s.json('sheets.json').work, B);
    assert.ok(r.out.includes(url(B)));
  });
  test('貼り付けの人は、Googleの道具に触れずに始められる', async (t) => {
    const s = setup(t);
    await s.run(['join', makeCode({ s: A, w: B, y: '貼り付け' }), '--name', '担当B']);
    assert.equal((await s.run(['status'])).code, 0);
    for (const c of ['client', 'login']) assert.match((await s.run([c])).out, /要らない/);
    assert.match((await s.run(['read', '頼みごと'])).out, /貼り付けで進める/);
    assert.deepEqual(s.calls(), []);
  });
  test('受け直しても、番号に付ける印は変わらない', async (t) => {
    const s = setup(t), code = makeCode({ s: A, w: B, y: '貼り付け' });
    await s.run(['join', code, '--name', '担当A']);
    const { 印: mark } = s.json('me.json');
    await s.run(['join', code, '--name', '担当B']);
    assert.deepEqual([s.json('me.json').印, s.json('me.json').名前], [mark, '担当B']);
  });
});

describe('接続ファイルとログイン', { concurrency: 4 }, () => {
  test('一番新しい接続ファイルを、中身を見せずに登録し、ログインまで進む', async (t) => {
    const s = setup(t);
    s.remember({ way: '社内', link: LINK });
    const none = (await s.run(['client']));
    assert.equal(none.code, 3); assert.ok(none.out.includes(LINK));
    const old = secret(s), fresh = secret(s, 'client_secret_2 (1).json');
    utimesSync(old, new Date(1e12), new Date(1e12));
    const r = (await s.run(['client']));
    assert.equal(r.code, 0, r.out);
    assert.ok(!r.out.includes('himitsu')); assert.ok(r.out.includes(fresh)); assert.ok(existsSync(fresh));
    assert.ok(s.calls().some((a) => a.includes(`--oauth_client_file=${fresh}`)));
    assert.match((await s.run(['status'])).out, /次にすること: login を動かす/);
    const l = (await s.run(['login']));
    assert.match(l.out, /OK Googleにログインした/);
    assert.match(l.out, /共有されているか/); // ログインの後、続けて表を確かめる
    for (const f of ['login.log', 'login.done']) assert.ok(!existsSync(join(s.keep, f)));
  });
  test('もうログインしているときは、消してよいかを聞いてから登録する', async (t) => {
    const s = setup(t, { login: true });
    s.remember({ way: '社内' }); secret(s);
    assert.equal((await s.run(['client'])).code, 4);
    assert.ok(!s.calls().some((a) => a[1] === 'setup'));
    assert.equal((await s.run(['client', '--confirm', 'はい'])).code, 0);
  });
  test('失敗しても、Googleの返事に混じった中身は見せない', async (t) => {
    const s = setup(t, { badClient: true });
    s.remember({ way: '社内' }); secret(s);
    const r = (await s.run(['client']));
    assert.equal(r.code, 3); assert.ok(!r.out.includes('himitsu'));
  });
  test('近道（リンク）になっている接続ファイルは使わない', { skip: process.platform === 'win32' }, async (t) => {
    const s = setup(t);
    s.remember({ way: '社内' });
    const real = join(s.dir, 'betsu.json'); writeFileSync(real, '{}');
    const link = join(s.home, 'Downloads', 'client_secret_x.json'); symlinkSync(real, link);
    assert.equal((await s.run(['client'])).code, 3);
    assert.equal((await s.run(['client', '--file', link])).code, 2);
  });
  test('許可に時間がかかっても、ログインは途切れず、二重に始めない', async (t) => {
    const s = setup(t, { client: true, wait: true });
    s.remember({ way: '社内' });
    let first;
    for (let i = 0; i < 30 && !first?.out.includes('accounts.google.com'); i += 1) first = (await s.run(['login'], { BUPPAN_WAIT: '1' }));
    assert.equal(first.code, 0); assert.match(first.out, /accounts\.google\.com/); assert.match(first.out, /もう一度 login/);
    s.allow();
    assert.match((await s.run(['login'])).out, /OK Googleにログインした/);
    assert.equal(s.calls().filter((a) => a[1] === 'login').length, 1);
  });
  test('断られた理由ごとに、次にすることを言い分ける', async (t) => {
    const s = setup(t, { client: true, refuse: 'org_internal' });
    s.remember({ way: '社内' });
    const r = (await s.run(['login']));
    assert.equal(r.code, 3); assert.match(r.out, /会社のアカウント/);
    assert.match(authStep('oauth2: "invalid_grant" "Token has been expired or revoked."'), /テスト中/);
    assert.match(authStep('client_user_mismatch'), /作った本人/);
    assert.match(authStep('access_denied'), /許可が押されなかった/);
    assert.equal(authStep('PERMISSION_DENIED'), null);
  });
});

describe('使う人ごとの調整', { concurrency: 4 }, () => {
  test('入れる、変える、消すができ、読めない金額は断る', async (t) => {
    const s = setup(t);
    assert.match((await s.run(['me'])).out, /まだ無い/);
    assert.match((await s.run(['me', '--name', '担当A', '--min-left', '8,000円', '--max-cost', '２００００'])).out, /残す金額 8,000円、仕入れ値の上限 20,000円/);
    assert.equal(s.json('me.json').残す金額, 8000);
    assert.equal((await s.run(['me', '--min-left', 'たくさん'])).code, 2);
    assert.equal((await s.run(['me', '--min-cost', '30000'])).code, 4);
    await s.run(['me', '--min-left', 'なし']);
    assert.equal(s.json('me.json').残す金額, undefined);
    assert.equal((await s.run(['me', '--name', 'someone@example.invalid'])).code, 2);
  });
  test('金額と担当は、絞るときだけ働く', () => {
    const m = { 担当ジャンル: ['家電'], 残す金額: 8000, 仕入れ値の上限: 20000, 仕入れ値の下限: 5000 };
    assert.deepEqual(myReasons({ genre: '家電', cost: 10000, left: 8000 }, m), []);
    assert.equal(myReasons({ genre: '雑貨', cost: 21000, left: 7999 }, m).length, 3);
    assert.deepEqual(myReasons({ genre: '', cost: null, left: null }, m), []);
    assert.deepEqual(myReasons({ genre: '雑貨', cost: 1, left: 1 }, {}), []);
  });
});

describe('全部のフォルダの案内', () => {
  test('本人に見せてから足し、二度は足さず、入っていないAIツールには作らない', async (t) => {
    const s = setup(t), env = { CLAUDE_CONFIG_DIR: undefined, CODEX_HOME: undefined };
    mkdirSync(join(s.home, '.claude')); mkdirSync(join(s.home, '.grok')); writeFileSync(join(s.home, '.claude', 'CLAUDE.md'), '前からの文');
    const ask = await s.run(['folder', '--all'], env);
    assert.equal(ask.code, 4); assert.match(ask.out, /足す文/);
    assert.equal(readFileSync(join(s.home, '.claude', 'CLAUDE.md'), 'utf8'), '前からの文');
    for (let i = 0; i < 2; i += 1) assert.equal((await s.run(['folder', '--all', '--confirm', 'はい'], env)).code, 0);
    const text = readFileSync(join(s.home, '.claude', 'CLAUDE.md'), 'utf8');
    assert.ok(text.startsWith('前からの文\n\n')); assert.equal(text.match(/<!-- 物販キット -->/g).length, 1);
    assert.ok(existsSync(join(s.home, '.grok', 'AGENTS.md'))); assert.ok(!existsSync(join(s.home, '.codex')));
  });
});
