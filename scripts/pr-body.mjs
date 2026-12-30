// プルリクエストの本文を .github/pull_request_template.md から作る。
// <!-- auto:名前 --> と <!-- /auto --> の間だけを書き換え、手で書いた欄は残す。
export function fill(text, values) {
  return text.replace(/<!-- auto:(\w+) -->\n[\s\S]*?<!-- \/auto -->/g,
    (all, key) => (key in values ? `<!-- auto:${key} -->\n${values[key].trim()}\n<!-- /auto -->` : all));
}

export function setPurpose(text, purpose) {
  return purpose ? text.replace(/(## 1\. 目的\n\n)<!--[\s\S]*?-->/, (_, head) => head + purpose) : text;
}

// git diff --name-status の出力から、変わったスキルの表を作る
export function skillTable(nameStatus) {
  const skills = new Map();
  for (const line of nameStatus.split('\n').filter(Boolean)) {
    const [status, path] = line.split('\t');
    const m = path.match(/^plugins\/([^/]+)\/skills\/([^/]+)\/(.+)$/);
    if (!m) continue;
    const key = `${m[1]}\t${m[2]}`;
    const kind = m[3] === 'SKILL.md' ? { A: '追加', D: '削除' }[status] : undefined;
    skills.set(key, kind ?? skills.get(key) ?? '変更');
  }
  if (skills.size === 0) return 'スキルの変更はありません。';
  const rows = [...skills].map(([k, v]) => `| ${k.replace('\t', ' | ')} | ${v} |`);
  return ['| プラグイン | スキル | 種類 |', '|---|---|---|', ...rows].join('\n');
}

export function versionList(before, after) {
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const lines = names.filter((n) => before[n] !== after[n])
    .map((n) => `- ${n}: ${before[n] ?? '（新規）'} → ${after[n] ?? '（削除）'}`);
  return lines.length ? lines.join('\n') : '版は変わりません（プラグインの中身を変えていない）。';
}

// 送信時の出力から、検査とテストの結果だけを抜き出す
export function checkList(output) {
  const lines = output.split('\n').filter((l) => /^(OK|SKIP) {2,}/.test(l))
    .map((l) => (l.startsWith('OK') ? `- [x] ${l.slice(6)}` : `- [ ] ${l.slice(6)}: 手元では確かめていない`));
  const pass = output.match(/^\S+ pass (\d+)$/m)?.[1];
  if (pass) lines.push(`- [x] テスト ${pass} 件が通った`);
  return lines.join('\n') || '結果を取得できませんでした。';
}
