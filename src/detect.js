'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { git } = require('./git');
const { samePath, STATE_DIR_NAME } = require('./util');

/** 只有這些檔案時，視為新專案（greenfield）。 */
const TRIVIAL = /^(readme(\..*)?|license(\..*)?|\.gitignore|\.gitattributes)$/i;

/** 判斷目標目錄目前的狀態，決定安裝程序要怎麼處理。 */
function detect(dir) {
  const s = {
    dir,
    exists: fs.existsSync(dir),
    isRepo: false,
    isSubdir: false,
    hasCommits: false,
    branch: null,
    detached: false,
    dirty: [],
    files: [],
    installed: false,
  };
  if (!s.exists) {
    s.adoption = 'greenfield';
    return s;
  }

  s.files = fs.readdirSync(dir).filter((n) => n !== '.git' && n !== STATE_DIR_NAME);
  s.installed = fs.existsSync(path.join(dir, STATE_DIR_NAME, 'install.json'));

  const top = git(dir, ['rev-parse', '--show-toplevel']);
  if (top.ok) {
    s.isRepo = true;
    s.toplevel = top.out;
    s.isSubdir = !samePath(top.out, dir);
    s.hasCommits = git(dir, ['rev-parse', '--verify', '-q', 'HEAD']).ok;
    const br = git(dir, ['symbolic-ref', '--short', '-q', 'HEAD']);
    s.branch = br.ok ? br.out : null;
    s.detached = !br.ok;
    const st = git(dir, ['status', '--porcelain', '--untracked-files=all']);
    s.dirty = st.out
      ? st.out.split('\n').filter((l) => !l.slice(3).replace(/^"/, '').startsWith(`${STATE_DIR_NAME}/`))
      : [];
  }

  s.adoption = s.files.some((n) => !TRIVIAL.test(n)) ? 'brownfield' : 'greenfield';
  return s;
}

function describe(s) {
  if (!s.exists) return '目錄不存在，將會建立';
  if (s.installed) return '已經安裝過';
  if (!s.isRepo) return s.files.length ? `有 ${s.files.length} 個檔案，但不是 git repo` : '空目錄';
  if (s.isSubdir) return `位於另一個 repo（${s.toplevel}）的子目錄`;
  if (!s.hasCommits) return 'git repo，但還沒有任何 commit';
  if (s.detached) return 'detached HEAD';
  if (s.dirty.length) return `git repo，有 ${s.dirty.length} 個未 commit 的變更`;
  return `git repo，branch ${s.branch}，工作目錄乾淨`;
}

module.exports = { detect, describe };
