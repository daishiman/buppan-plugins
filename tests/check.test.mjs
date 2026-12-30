// わざと壊した写しで、検査が止めることを確かめる
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { harnessPath, root } from '../scripts/harness.mjs';
import { makeRepo } from './repo.mjs';

const P = 'plugins/buppan-kit';
const CLAUDE = `${P}/.claude-plugin/plugin.json`;
const SKILL = `${P}/skills/buppan-start/SKILL.md`;
const bump = (repo) => {
  const j = JSON.parse(repo.read(CLAUDE));
  j.version = j.version.replace(/\d+$/, (n) => Number(n) + 1);
  repo.write(CLAUDE, `${JSON.stringify(j, null, 2)}\n`);
};
const stops = (repo, part, message) => {
  const r = repo.check(part);
  assert.equal(r.status, 1, r.text);
  assert.match(r.text, message);
};

test('そのままなら通る', (t) => {
  const r = makeRepo(t).check('rules,harness');
  assert.equal(r.status, 0, r.text);
});

test('中身を変えたのに版を上げていないと止まる', (t) => {
  const repo = makeRepo(t);
  repo.write(SKILL, `${repo.read(SKILL)}\n追記\n`);
  stops(repo, 'rules', /version を \d+\.\d+\.\d+ より上げて/);
});

test('版を上げて sync すれば通る。sync を忘れると止まる', (t) => {
  const repo = makeRepo(t);
  repo.write(SKILL, `${repo.read(SKILL)}\n追記\n`);
  bump(repo);
  stops(repo, 'rules', /version がそろっていません/);
  stops(repo, 'harness', /定義がずれています/);
  const s = repo.run('node', ['scripts/harness.mjs', 'sync']);
  assert.equal(s.status, 0, s.text);
  const r = repo.check('rules,harness');
  assert.equal(r.status, 0, r.text);
});

test('作られるファイルを直接直すと止まる', (t) => {
  const repo = makeRepo(t);
  repo.edit(`${P}/.codex-plugin/plugin.json`, '物販キットで何ができるか教えて', '別の言葉');
  stops(repo, 'harness', /定義がずれています/);
});

test('スキルの名前がフォルダ名と違うと止まる', (t) => {
  const repo = makeRepo(t);
  repo.edit(SKILL, 'name: buppan-start', 'name: other');
  stops(repo, 'rules', /name がフォルダ名と違います/);
});

test('SKILL.md が無いと止まる', (t) => {
  const repo = makeRepo(t);
  rmSync(join(repo.dir, SKILL));
  stops(repo, 'rules', /SKILL\.md がありません/);
});

test('一覧に載っていないプラグインがあると止まる', (t) => {
  const repo = makeRepo(t);
  repo.write('plugins/extra/skills/a/SKILL.md', '---\nname: a\ndescription: a\n---\n');
  stops(repo, 'rules', /marketplace\.json: 一覧/);
});

test('harness-creator で新しいプラグインを丸ごと作れる。作者名と一覧への追加を忘れると止まる', (t) => {
  const repo = makeRepo(t);
  const name = 'buppan-sample';
  const generate = (kind, itemName, more = {}) => {
    const spec = join(repo.box, `${kind}.json`);
    writeFileSync(spec, JSON.stringify({
      name: itemName, kind, description: '試し用', goal: '結果を表で返す', why: '同じ確認を繰り返さないため', completion: ['表が返る'],
      effort: 'inherit', resources: { time_seconds: null, token_limit: null, pace: 'quick', avoid_stopping: '不明な点は聞く' },
      verification: { max_retries: 1 }, ...more,
    }));
    const r = repo.run('python3', ['-I', join(root, harnessPath, 'skills/run-build-skill/scripts/render-frontmatter.py'),
      '--spec', spec, '--target-dir', join(repo.dir, 'plugins', name), '--owner', 'test']);
    assert.equal(r.status, 0, r.text);
  };
  mkdirSync(join(repo.dir, 'plugins', name));
  generate('skill', 'run-buppan-sample');
  generate('plugin-composition', name, { components: [{ kind: 'skill', name: 'run-buppan-sample' }] });
  stops(repo, 'rules', /author（作った人の名前）がありません[\s\S]*marketplace\.json: 一覧/);

  const add = (file, change) => { const j = JSON.parse(repo.read(file)); change(j); repo.write(file, JSON.stringify(j, null, 2)); };
  add(`plugins/${name}/.claude-plugin/plugin.json`, (j) => { j.author = { name: 'test' }; });
  add('.claude-plugin/marketplace.json', (j) => { j.plugins.push({ name, source: `./plugins/${name}`, description: '試し用' }); });
  assert.equal(repo.run('node', ['scripts/harness.mjs', 'sync']).status, 0);
  const r = repo.check('rules,harness');
  assert.equal(r.status, 0, r.text);
  assert.match(r.text, /buppan-sample: 新しいプラグイン/);
});

test('秘密情報があると止まり、値は表示しない', (t) => {
  const repo = makeRepo(t);
  const key = `sk-${'a'.repeat(24)}`;
  repo.write('memo.txt', key);
  const r = repo.check('rules');
  assert.equal(r.status, 1, r.text);
  assert.match(r.text, /秘密情報らしいもの.*memo\.txt/);
  assert.ok(!r.text.includes(key));
});

test('メールアドレスや利用者名の入ったパスがあると止まる', (t) => {
  const repo = makeRepo(t);
  repo.write('a.txt', ['someone', 'example.com'].join('@'));
  repo.write('b.txt', ['', 'Users', 'someone', 'work'].join('/'));
  stops(repo, 'rules', /a\.txt, b\.txt/);
});

test('--only で指定したツールが入っていないと NG になる', (t) => {
  const repo = makeRepo(t);
  const start = Date.now();
  const r = repo.run(process.execPath, ['scripts/check.mjs', '--only', 'codex'], { PATH: '/nonexistent' });
  assert.ok(Date.now() - start < 30000, '入っていないツールを待ち続けている');
  assert.equal(r.status, 1, r.text);
  assert.match(r.text, /codex が入っていません/);
});

test('--only の書き間違いは検査せずに止まる', (t) => {
  assert.equal(makeRepo(t).check('rulez').status, 2);
});

test('送信の直前（GIT_DIR がある状態）でも、リポジトリ自身を書き換えない', (t) => {
  const repo = makeRepo(t);
  const before = [repo.git('rev-parse', 'HEAD'), repo.read('.git/config')];
  const r = repo.run('node', ['scripts/check.mjs', '--only', 'harness'], { GIT_DIR: join(repo.dir, '.git') });
  assert.equal(r.status, 0, r.text);
  assert.deepEqual([repo.git('rev-parse', 'HEAD'), repo.read('.git/config')], before);
});
