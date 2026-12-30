// 送信の仕組みを、一時フォルダの中の送り先と、にせの gh で確かめる。GitHub には何も送らない
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { test } from 'node:test';
import { checkList, fill, setPurpose, skillTable, versionList } from '../scripts/pr-body.mjs';
import { makeRepo } from './repo.mjs';

function withRemote(t) {
  const repo = makeRepo(t);
  const remote = join(repo.box, 'remote.git');
  repo.git('init', '-q', '--bare', '-b', 'main', remote);
  repo.git('remote', 'add', 'origin', remote);
  repo.git('push', '-q', 'origin', 'main'); // まだ .githooks を有効にしていない
  // にせの gh: 呼ばれた引数と本文を残す。list は pr.url があればそれを返す。想定していない呼び方（gh pr edit など）は失敗させる
  const bin = join(repo.box, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/bin/sh
echo "$*" >> "${repo.box}/gh.log"
case "$1 $2" in
  "pr list") cat "${repo.box}/pr.url" 2>/dev/null ;;
  "pr view") cat "${repo.box}/body.md" ;;
  "pr create"|"api --silent") cat > "${repo.box}/body.tmp"; mv "${repo.box}/body.tmp" "${repo.box}/body.md"; echo "https://example.invalid/owner/repo/pull/1" > "${repo.box}/pr.url" ;;
  *) echo "unknown: $*" >&2; exit 1 ;;
esac
`);
  chmodSync(join(bin, 'gh'), 0o755);
  // 本物のツールは使わない。git・node・python3・sh だけが見えるようにする
  const which = (c) => dirname(spawnSync('sh', ['-c', `command -v ${c}`], { encoding: 'utf8' }).stdout.trim());
  for (const c of ['node', 'python3', 'git']) {
    writeFileSync(join(bin, c), `#!/bin/sh\nexec "${join(which(c), c)}" "$@"\n`);
    chmodSync(join(bin, c), 0o755);
  }
  const PATH = `${bin}:/usr/bin:/bin`;
  return { ...repo, pr: (...a) => repo.run('node', ['scripts/pr.mjs', ...a], { PATH }), body: () => readFileSync(join(repo.box, 'body.md'), 'utf8'), log: () => (existsSync(join(repo.box, 'gh.log')) ? readFileSync(join(repo.box, 'gh.log'), 'utf8') : '') };
}

test('main では送らない', (t) => {
  const r = withRemote(t).pr('題名');
  assert.equal(r.status, 1);
  assert.match(r.text, /先にブランチを作って/);
});

test('コミットしていない変更があると送らない', (t) => {
  const repo = withRemote(t);
  repo.git('switch', '-q', '-c', 'work');
  repo.write('memo.txt', 'x');
  const r = repo.pr('題名');
  assert.equal(r.status, 1);
  assert.match(r.text, /コミットしていない変更/);
});

test('検査が NG なら送らず、プルリクエストも作らない', (t) => {
  const repo = withRemote(t);
  repo.git('switch', '-q', '-c', 'work');
  repo.edit('plugins/buppan-kit/skills/buppan-start/SKILL.md', 'name: buppan-start', 'name: other');
  repo.git('commit', '-qam', '壊す');
  const r = repo.pr('題名');
  assert.equal(r.status, 1, r.text);
  assert.equal(repo.git('ls-remote', 'origin', 'work'), '');
  assert.equal(repo.log(), '');
});

test('通れば送って作成し main に戻る。もう一度送ると自動の欄だけ新しくなる', (t) => {
  const repo = withRemote(t);
  repo.git('switch', '-q', '-c', 'work');
  repo.write('memo.txt', '1');
  repo.git('add', '-A');
  repo.git('commit', '-qm', 'メモを足す');
  const r = repo.pr('題名', '--why', '理由を書いた文');
  assert.equal(r.status, 0, r.text);
  assert.match(repo.log(), /pr create --base main --head work --title 題名 /);
  assert.match(repo.body(), /## 1\. 目的\n\n理由を書いた文\n/);
  assert.match(repo.body(), /- メモを足す/);
  assert.match(repo.body(), /- \[x\] harness-creator/);
  assert.equal(repo.git('branch', '--show-current'), 'main');

  writeFileSync(join(repo.box, 'body.md'), repo.body().replace('## 5. 影響と戻し方\n', '## 5. 影響と戻し方\n\n手で書いた影響\n'));
  repo.git('switch', '-q', 'work');
  repo.write('memo.txt', '2');
  repo.git('commit', '-qam', 'メモを直す');
  const again = repo.pr();
  assert.equal(again.status, 0, again.text);
  assert.match(repo.log(), /api --silent -X PATCH repos\/owner\/repo\/pulls\/1 -F body=@-/);
  assert.match(repo.body(), /- メモを足す\n- メモを直す/);
  assert.match(repo.body(), /手で書いた影響/);
});

test('main への直接の送信は止まる', (t) => {
  const repo = withRemote(t);
  repo.git('config', 'core.hooksPath', '.githooks');
  repo.write('memo.txt', '1');
  repo.git('add', '-A');
  repo.git('commit', '-qm', 'メモ');
  const r = repo.run('git', ['push', 'origin', 'main']);
  assert.notEqual(r.status, 0);
  assert.match(r.text, /main へは直接送れません/);
});

test('本文: スキルの表・版・検査結果・目的', () => {
  const table = skillTable('A\tplugins/k/skills/new/SKILL.md\nA\tplugins/k/skills/new/a.md\nM\tplugins/k/skills/old/a.md\nA\tplugins/k/skills/old/b.md\nD\tplugins/k/skills/gone/SKILL.md\nM\tplugins/k/plugin.json');
  assert.equal(table, '| プラグイン | スキル | 種類 |\n|---|---|---|\n| k | new | 追加 |\n| k | old | 変更 |\n| k | gone | 削除 |');
  assert.match(skillTable('M\tREADME.md'), /スキルの変更はありません/);
  assert.equal(versionList({ a: '0.1.0', b: '1.0.0' }, { a: '0.1.1', b: '1.0.0', c: '0.1.0' }), '- a: 0.1.0 → 0.1.1\n- c: （新規） → 0.1.0');
  assert.equal(checkList('OK    あ\nSKIP  い\nℹ pass 3\n'), '- [x] あ\n- [ ] い: 手元では確かめていない\n- [x] テスト 3 件が通った');
  const body = '## 1. 目的\n\n<!-- 案内 -->\n\n<!-- auto:commits -->\n<!-- 案内 -->\n<!-- /auto -->\n';
  assert.equal(fill(setPurpose(body, '$& そのまま'), { commits: '- $1' }), '## 1. 目的\n\n$& そのまま\n\n<!-- auto:commits -->\n- $1\n<!-- /auto -->\n');
});
