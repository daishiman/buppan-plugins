// テスト用に、このリポジトリの写しを一時フォルダに作る。元のファイルは変えない。
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { getHarness, root } from '../scripts/harness.mjs';

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));

export function makeRepo(t) {
  getHarness();
  const box = realpathSync(mkdtempSync(join(tmpdir(), 'buppan-test-')));
  t.after(() => rmSync(box, { recursive: true, force: true }));
  const dir = join(box, 'repo');
  const run = (cmd, args, extra = {}) => {
    const r = spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', env: { ...env, ...extra } });
    return { status: r.status, text: (r.stdout ?? '') + (r.stderr ?? '') };
  };
  const files = spawnSync('git', ['-c', 'core.quotepath=off', 'ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8', env })
    .stdout.split('\n').filter((f) => f && existsSync(join(root, f)));
  for (const f of files) { mkdirSync(dirname(join(dir, f)), { recursive: true }); cpSync(join(root, f), join(dir, f)); }
  symlinkSync(join(root, '.harness'), join(dir, '.harness'));

  const git = (...args) => {
    const r = run('git', args);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.text}`);
    return r.text.trim();
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'test');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(join(dir, '.git/info/exclude'), '/.harness\n');
  git('add', '-A');
  git('commit', '-q', '-m', '最初');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return {
    box, dir, git, run,
    read: (f) => readFileSync(join(dir, f), 'utf8'),
    write: (f, text) => { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), text); },
    edit(f, from, to) {
      const before = this.read(f);
      if (!before.includes(from)) throw new Error(`${f} に「${from}」がありません`);
      this.write(f, before.replace(from, to));
    },
    check: (only) => run('node', ['scripts/check.mjs', '--only', only]),
  };
}
