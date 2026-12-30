// 対応している4つのツール。名前・コマンド・起動のしかたをここだけに書く。
export const TOOLS = {
  claude: {
    label: 'Claude Code', cmd: 'claude',
    open: (p) => [p],
    once: (p) => ['-p', p],
  },
  codex: {
    label: 'Codex', cmd: 'codex',
    open: (p) => [p],
    once: (p) => ['exec', '--skip-git-repo-check', '-s', 'read-only', p],
  },
  agy: {
    label: 'Antigravity', cmd: 'agy',
    open: (p) => ['-i', p],
    once: (p) => ['-p', p],
  },
  grok: {
    label: 'Grok', cmd: 'grok',
    open: (p) => [p],
    once: (p) => ['-p', p],
  },
};
export const toolNames = Object.keys(TOOLS).join(' | ');
