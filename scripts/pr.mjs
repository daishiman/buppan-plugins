// 手元の検査とテスト → 送信 → プルリクエスト作成 → 手元のフォルダを main に戻す。マージはしない。
// 使い方: npm run pr -- "変更の題名" --why "なぜ変えるのか"
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './harness.mjs';
import { checkList, fill, setPurpose, skillTable, versionList } from './pr-body.mjs';

const read = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8' });
const out = (cmd, args) => read(cmd, args).stdout?.trim() ?? '';
const stop = (m) => { console.error(m); process.exit(1); };
const run = (cmd, args, input) => {
  const r = spawnSync(cmd, args, { cwd: root, input, stdio: [input === undefined ? 'inherit' : 'pipe', 'inherit', 'inherit'] });
  if (r.status !== 0) stop(`止まりました: ${cmd} ${args[0]}`);
};
// 画面に出しながら、本文に載せるために出力を受け取る
const tee = (cmd, args) => new Promise((done) => {
  const p = spawn(cmd, args, { cwd: root, stdio: ['inherit', 'pipe', 'pipe'] });
  let text = '';
  p.stdout.on('data', (d) => { text += d; process.stdout.write(d); });
  p.stderr.on('data', (d) => { text += d; process.stderr.write(d); });
  p.on('error', (e) => stop(e.message));
  p.on('close', (status) => (status === 0 ? done(text) : stop(`止まりました: ${cmd} ${args[0]}`)));
});

// Orca は、このフォルダで開いているブランチを表示する。送り終えたら main に戻し、常に main が出るようにする。
// 別の worktree で作業しているときは、main は元のフォルダで開いたままなので何もしない。
const backToMain = () => {
  if (out('git', ['rev-parse', '--absolute-git-dir']) !== out('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'])) return;
  run('git', ['switch', 'main']);
  run('git', ['merge', '--ff-only', 'origin/main']);
  console.log(`main に戻しました。続きを直すとき: git switch ${branch}`);
};

const args = process.argv.slice(2);
const at = args.indexOf('--why');
const why = at === -1 ? '' : args.splice(at).slice(1).join(' ').trim();
const title = args.join(' ').trim();
const branch = out('git', ['branch', '--show-current']);
if (!branch || branch === 'main') stop('先にブランチを作ってください: git switch -c 変更の名前');
if (out('git', ['status', '--porcelain'])) stop('コミットしていない変更があります。先に git commit してください。');
if (out('git', ['config', 'core.hooksPath']) !== '.githooks') run('git', ['config', 'core.hooksPath', '.githooks']);
run('git', ['fetch', 'origin', 'main']);
if (out('git', ['rev-list', '--count', 'origin/main..HEAD']) === '0') stop('main と同じ内容です。送るコミットがありません。');

const pushed = await tee('git', ['push', '-u', 'origin', 'HEAD']); // pre-push で検査とテストが走る

const versions = (ref) => Object.fromEntries(out('git', ['ls-tree', '--name-only', ref, 'plugins/']).split('\n').filter(Boolean).flatMap((dir) => {
  const r = read('git', ['show', `${ref}:${dir}/.claude-plugin/plugin.json`]);
  return r.status === 0 ? [[dir.slice('plugins/'.length), JSON.parse(r.stdout).version]] : [];
}));
const base = out('git', ['merge-base', 'HEAD', 'origin/main']);
const auto = {
  commits: out('git', ['log', '--reverse', '--format=- %s', 'origin/main..HEAD']),
  skills: skillTable(out('git', ['-c', 'core.quotepath=off', 'diff', '--no-renames', '--name-status', base, 'HEAD', '--', 'plugins'])),
  versions: versionList(versions(base), versions('HEAD')),
  checks: checkList(pushed),
};

const url = out('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'url', '--jq', '.[0].url // ""']);
if (url) {
  // 手で書いた欄は残し、自動の欄だけ新しくする
  const body = read('gh', ['pr', 'view', url, '--json', 'body', '--jq', '.body']);
  if (body.status !== 0) stop(`送信は済みましたが、本文を読めませんでした: ${url}`);
  // `gh pr edit` は、少し前の版の gh だと GitHub 側の仕様変更で必ず失敗する。版に左右されない api で書き換える
  run('gh', ['api', '--silent', '-X', 'PATCH', `repos${new URL(url).pathname.replace('/pull/', '/pulls/')}`, '-F', 'body=@-'], setPurpose(fill(body.stdout.replaceAll('\r\n', '\n').trimEnd(), auto), why));
  console.log(`開いているプルリクエストに反映しました: ${url}`);
} else {
  const template = readFileSync(join(root, '.github/pull_request_template.md'), 'utf8');
  run('gh', ['pr', 'create', '--base', 'main', '--head', branch, '--title', title || out('git', ['log', '-1', '--format=%s']), '--body-file', '-'],
    setPurpose(fill(template, auto), why));
  console.log('プルリクエストの画面で、空いている欄（実際に動かした結果・見てほしい点・影響と戻し方・公開前の確認）を埋めてください。');
}
backToMain();
