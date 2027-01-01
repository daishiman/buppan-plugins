// 試し動作で、どのツールにもスキルが渡ることを、にせのツールで確かめる。AI は動かさない
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { makeRepo } from './repo.mjs';

test('試し動作: スキルが作業フォルダに置かれ、Grok だけフォルダの信頼確認を外す', (t) => {
  const repo = makeRepo(t);
  const bin = join(repo.box, 'bin');
  mkdirSync(bin);
  for (const c of ['codex', 'agy', 'grok']) {
    writeFileSync(join(bin, c), '#!/bin/sh\nls .agents/skills\necho "trust=$GROK_FOLDER_TRUST"\necho "volta=$_VOLTA_TOOL_RECURSION"\n');
    chmodSync(join(bin, c), 0o755);
  }
  for (const [c, trust] of [['codex', ''], ['agy', ''], ['grok', '0']]) {
    const r = repo.run('node', ['scripts/try.mjs', c, 'こんにちは'], { PATH: `${bin}:${dirname(process.execPath)}:/usr/bin:/bin`, GROK_FOLDER_TRUST: '', _VOLTA_TOOL_RECURSION: '1' });
    assert.equal(r.status, 0, r.text);
    assert.match(r.text, /^buppan-start$/m);
    assert.match(r.text, new RegExp(`^trust=${trust}$`, 'm'), c);
    assert.match(r.text, /^volta=$/m, 'node の中継が増え続ける印を渡さない');
  }
});
