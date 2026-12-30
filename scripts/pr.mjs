// 手元の検査 → 送信 → プルリクエスト作成 → 手元のフォルダを main に戻す。マージはしない。
// 使い方: npm run pr -- "変更の題名"
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const out = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8' }).stdout?.trim() ?? '';
const stop = (m) => { console.error(m); process.exit(1); };
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) stop(`止まりました: ${cmd} ${args[0]}`);
};

// Orca は、このフォルダで開いているブランチを表示する。送り終えたら main に戻し、常に main が出るようにする。
// 別の worktree で作業しているときは、main は元のフォルダで開いたままなので何もしない。
const backToMain = () => {
  if (out('git', ['rev-parse', '--absolute-git-dir']) !== out('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'])) return;
  run('git', ['switch', 'main']);
  run('git', ['merge', '--ff-only', 'origin/main']);
  console.log(`main に戻しました。続きを直すとき: git switch ${branch}`);
};

const title = process.argv.slice(2).join(' ').trim();
const branch = out('git', ['branch', '--show-current']);
if (!branch || branch === 'main') stop('先にブランチを作ってください: git switch -c 変更の名前');
if (out('git', ['status', '--porcelain'])) stop('コミットしていない変更があります。先に git commit してください。');
if (out('git', ['config', 'core.hooksPath']) !== '.githooks') run('git', ['config', 'core.hooksPath', '.githooks']);
run('git', ['fetch', 'origin', 'main']);
if (out('git', ['rev-list', '--count', 'origin/main..HEAD']) === '0') stop('main と同じ内容です。送るコミットがありません。');

run('git', ['push', '-u', 'origin', 'HEAD']); // pre-push で npm run check と同じ検査が走る
const url = out('gh', ['pr', 'list', '--head', branch, '--state', 'open', '--json', 'url', '--jq', '.[0].url // ""']);
if (url) { console.log(`開いているプルリクエストに反映しました: ${url}`); backToMain(); process.exit(0); }
const log = out('git', ['log', '--reverse', '--format=- %s', 'origin/main..HEAD']);
const body = `## 何を変えたか\n\n${log}\n\n## 手元で確かめたこと\n\n- [x] \`npm run check\` が通った（送信時に自動で実行）\n- [ ] 変えたスキルを実際に1回動かした\n- [ ] 取引先の情報・パスワード・APIキーを入れていない\n`;
run('gh', ['pr', 'create', '--base', 'main', '--head', branch, '--title', title || out('git', ['log', '-1', '--format=%s']), '--body', body]);
backToMain();
