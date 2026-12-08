'use strict';

const { spawnSync } = require('node:child_process');
const { PgError } = require('./util');

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.error) throw new PgError(`無法執行 git：${r.error.message}`);
  return {
    ok: r.status === 0,
    code: r.status,
    out: (r.stdout || '').trim(),
    err: (r.stderr || '').trim(),
  };
}

function gitOrThrow(cwd, args) {
  const r = git(cwd, args);
  if (!r.ok) throw new PgError(`git ${args.join(' ')} 失敗：${r.err || r.out}`);
  return r.out;
}

/** 檢查 git 是否已經設定提交者；也接受環境變數。 */
function committerConfigured(cwd) {
  const env = process.env;
  const name = env.GIT_AUTHOR_NAME || git(cwd, ['config', 'user.name']).out;
  const email = env.GIT_AUTHOR_EMAIL || git(cwd, ['config', 'user.email']).out;
  return Boolean(name && email);
}

function gitVersion() {
  const r = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true });
  if (r.error || r.status !== 0) return null;
  const m = /(\d+)\.(\d+)/.exec(r.stdout);
  return m ? { major: +m[1], minor: +m[2], text: r.stdout.trim() } : null;
}

module.exports = { git, gitOrThrow, committerConfigured, gitVersion };
