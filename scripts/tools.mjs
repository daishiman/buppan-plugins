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
// Volta で入れた node から起動すると、この印が子に引き継がれる。印があると、PATH の並びによっては
// node の中継が自分を呼び続け、処理が増え続ける。ツールは印の無い、普段と同じ状態で起動する
export function toolEnv(add = {}) {
  const env = { ...process.env, ...add };
  delete env._VOLTA_TOOL_RECURSION;
  return env;
}
export const toolNames = Object.keys(TOOLS).join(' | ');
