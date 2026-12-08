'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { git, gitOrThrow } = require('./git');
const { STATE_DIR_NAME, PgError, toPosix, removeLine, stamp } = require('./util');

const USAGE = `用法：pgraph uninstall [目錄] [選項]

依照 .projectgraph/install.json 還原安裝時做的變更。

選項：
  --force       連同尚未合併的 pg/* branch、有未 commit 變更的 worktree 一起刪除
  --keep-state  保留 .projectgraph/（預設會移到專案旁邊封存）
  --dry-run     只列出會做哪些變更
  -h, --help    顯示說明`;

async function uninstall(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      force: { type: 'boolean', default: false },
      'keep-state': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (o.help) {
    console.log(USAGE);
    return 0;
  }
  const dir = path.resolve(positionals[0] || '.');
  const state = path.join(dir, STATE_DIR_NAME);
  const infoFile = path.join(state, 'install.json');
  if (!fs.existsSync(infoFile)) throw new PgError(`${toPosix(dir)} 沒有安裝 Project Graph（找不到 install.json）`);
  const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
  const dry = o['dry-run'];
  const steps = [];
  const warnings = [];
  const step = (desc, run) => steps.push({ desc, run });

  // 1. worktree
  const wts = git(dir, ['worktree', 'list', '--porcelain']).out
    .split('\n')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice(9))
    .filter((p) => toPosix(p).toLowerCase().startsWith(toPosix(state).toLowerCase() + '/'));
  for (const wt of wts) {
    const dirty = git(wt, ['status', '--porcelain']).out;
    if (dirty && !o.force) {
      warnings.push(`${toPosix(path.relative(dir, wt))} 有未 commit 的變更，略過（加上 --force 一併刪除）`);
      continue;
    }
    step(`移除 worktree ${toPosix(path.relative(dir, wt))}`, () =>
      gitOrThrow(dir, ['worktree', 'remove', ...(o.force ? ['--force'] : []), wt])
    );
  }
  if (wts.length) step('git worktree prune', () => git(dir, ['worktree', 'prune']));

  // 2. pg/* branch
  const current = git(dir, ['symbolic-ref', '--short', '-q', 'HEAD']).out;
  const branches = git(dir, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/pg/']).out.split('\n').filter(Boolean);
  const merged = new Set(
    git(dir, ['branch', '--format=%(refname:short)', '--merged', info.baseBranch]).out.split('\n').filter(Boolean)
  );
  for (const b of branches) {
    if (b === current) {
      warnings.push(`目前位於 ${b}，略過；請先切換到 ${info.baseBranch}`);
      continue;
    }
    if (merged.has(b)) step(`刪除已合併的 branch ${b}`, () => gitOrThrow(dir, ['branch', '-d', b]));
    else if (o.force) step(`刪除尚未合併的 branch ${b}（--force）`, () => gitOrThrow(dir, ['branch', '-D', b]));
    else warnings.push(`branch ${b} 尚未合併到 ${info.baseBranch}，保留（加上 --force 一併刪除）`);
  }

  // 3. 排除設定
  for (const a of info.actions.filter((x) => x.type === 'exclude')) {
    if (a.mode === 'local') {
      step(`從 ${a.file} 移除 ${a.line}`, () => removeLine(path.join(dir, a.file), a.line));
    } else {
      step(`從 .gitignore 移除 ${a.line}，並建立一個 commit`, () => {
        const file = path.join(dir, '.gitignore');
        if (!removeLine(file, a.line)) return;
        const left = fs.readFileSync(file, 'utf8').trim();
        // 檔案內容剛被清空，屬於本機修改，需要 -f 才能刪除
        if (a.createdFile && !left) gitOrThrow(dir, ['rm', '-q', '-f', '.gitignore']);
        else gitOrThrow(dir, ['add', '.gitignore']);
        gitOrThrow(dir, ['commit', '-q', '-m', 'chore: remove .projectgraph ignore', '--', '.gitignore']);
      });
    }
  }

  // 4. 狀態庫
  let archive = null;
  if (!o['keep-state']) {
    archive = path.join(path.dirname(dir), `${path.basename(dir)}.projectgraph-archive-${stamp()}`);
    step(`把 ${STATE_DIR_NAME}/ 移到 ${toPosix(archive)} 封存`, () => {
      const left = fs.existsSync(path.join(state, 'worktrees')) && fs.readdirSync(path.join(state, 'worktrees')).length;
      if (left) throw new PgError('仍有 worktree 沒有移除，停止封存；請處理上面的警告後再執行一次。');
      fs.renameSync(state, archive);
    });
  }

  console.log(`Project Graph 解除安裝：${toPosix(dir)}`);
  for (const w of warnings) console.log(`  ! ${w}`);
  console.log(dry ? '\n將會執行（--dry-run，不會做任何變更）：' : '\n執行：');
  steps.forEach((st, i) => {
    console.log(`  ${i + 1}. ${st.desc}`);
    if (!dry) st.run();
  });
  if (!dry) console.log(warnings.length ? '\n完成，但有項目被保留，見上方警告。' : '\n✔ 已解除安裝。');
  return 0;
}

module.exports = { uninstall };
