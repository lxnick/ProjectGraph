'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { git, gitOrThrow, committerConfigured } = require('./git');
const { detect, describe } = require('./detect');
const { ENGINES, nextCommand } = require('./engines');
const {
  FRAMEWORK_ROOT,
  STATE_DIR_NAME,
  IGNORE_LINE,
  PgError,
  frameworkVersion,
  toPosix,
  render,
  readTemplate,
  appendLine,
  hasLine,
  isoNow,
} = require('./util');

/** 複製到狀態庫的協定與模板：[來源（templates/ 底下）, 目的地（狀態庫底下）] */
const COPIED = [
  ['PROTOCOL.md', 'PROTOCOL.md'],
  ['brief.md', 'templates/brief.md'],
  ['report.md', 'templates/report.md'],
  ['questions.md', 'templates/questions.md'],
  ['decision.md', 'templates/decision.md'],
  ['SPECS.md', 'templates/SPECS.md'],
];

const USAGE = `用法：pgraph install [目錄] [選項]

選項：
  --engine <claude|codex>     節點預設使用的引擎（預設 claude）
  --profile <lite|standard|full>  功能等級（預設 lite）
  --exclude <gitignore|local>  排除方式：寫入 .gitignore 並 commit（預設），或寫入 .git/info/exclude
  --commit-existing <yes|no>  目錄已有檔案但沒有 commit 時，是否 commit 成初始版本（預設詢問，非互動時為 yes）
  --upgrade                   已安裝時，以框架目前的版本更新協定檔與模板
  --dry-run                   只列出會做哪些變更，不實際執行
  -h, --help                  顯示說明`;

async function install(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      engine: { type: 'string', default: 'claude' },
      profile: { type: 'string', default: 'lite' },
      exclude: { type: 'string', default: 'gitignore' },
      'commit-existing': { type: 'string' },
      upgrade: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (o.help) {
    console.log(USAGE);
    return 0;
  }
  if (!ENGINES[o.engine]) throw new PgError(`--engine 只能是 ${Object.keys(ENGINES).join(' 或 ')}`);
  if (!['lite', 'standard', 'full'].includes(o.profile)) throw new PgError('--profile 只能是 lite、standard 或 full');
  if (!['gitignore', 'local'].includes(o.exclude)) throw new PgError('--exclude 只能是 gitignore 或 local');

  const dir = path.resolve(positionals[0] || '.');
  const state = path.join(dir, STATE_DIR_NAME);
  const s = detect(dir);
  const dry = o['dry-run'];

  console.log(`Project Graph ${frameworkVersion()} 安裝`);
  console.log(`目標目錄：${toPosix(dir)}`);
  console.log(`目前狀態：${describe(s)}`);

  if (s.installed) return repair({ dir, state, s, o, dry });

  // ---- 不能安裝的情況 ----
  if (s.isRepo && s.isSubdir) {
    throw new PgError(
      `這個目錄位於另一個 repo（${s.toplevel}）之中。\n` +
        '  請改在該 repo 的根目錄安裝，或先把這個目錄移到 repo 之外。'
    );
  }
  if (s.isRepo && s.hasCommits && s.detached) throw new PgError('目前是 detached HEAD，請先切換到一個 branch。');
  if (s.isRepo && s.hasCommits && s.dirty.length) {
    throw new PgError(
      `有 ${s.dirty.length} 個未 commit 的變更，請先 commit 或 stash：\n` +
        s.dirty.slice(0, 10).map((l) => `    ${l}`).join('\n') +
        '\n  worktree 是從 commit 分出來的，看不到未 commit 的內容。'
    );
  }
  if (!committerConfigured(s.exists ? dir : process.cwd())) {
    throw new PgError(
      'git 尚未設定提交者，安裝時需要建立 commit：\n' +
        '    git config --global user.name "你的名字"\n' +
        '    git config --global user.email "you@example.com"'
    );
  }

  // ---- 規劃步驟 ----
  const actions = [];
  const steps = [];
  const step = (desc, run) => steps.push({ desc, run });

  if (!s.exists) step('建立目錄', () => fs.mkdirSync(dir, { recursive: true }));

  if (!s.isRepo) {
    step('git init', () => {
      gitOrThrow(dir, ['init', '-q']);
      actions.push({ type: 'git-init' });
    });
  }

  if (!s.hasCommits) {
    let commitExisting = false;
    if (s.files.length) {
      commitExisting = await decideCommitExisting(o['commit-existing'], s.files, dry);
    }
    if (commitExisting) {
      step(`把既有的 ${s.files.length} 個檔案 commit 成初始版本`, () => {
        gitOrThrow(dir, ['add', '-A']);
        gitOrThrow(dir, ['commit', '-q', '-m', 'Initial commit']);
        actions.push({ type: 'commit', message: 'Initial commit', sha: head(dir) });
      });
    } else {
      step(
        s.files.length
          ? '建立空的初始 commit（既有檔案維持未追蹤，worktree 中不會有這些檔案）'
          : '建立空的初始 commit（worktree 需要至少一個 commit）',
        () => {
          gitOrThrow(dir, ['commit', '-q', '--allow-empty', '-m', 'Initial commit']);
          actions.push({ type: 'commit', message: 'Initial commit', sha: head(dir) });
        }
      );
    }
  }

  addExcludeStep(step, dir, o.exclude, actions);

  step(`建立狀態庫 ${STATE_DIR_NAME}/（獨立的 git repo）、複製協定與模板`, () => {
    const baseline = head(dir);
    const branch = gitOrThrow(dir, ['symbolic-ref', '--short', 'HEAD']);
    writeState({ dir, state, s, o, baseline, branch });
    actions.push({ type: 'state-dir', path: STATE_DIR_NAME });
    writeInstallJson(state, { dir, o, s, baseline, branch, actions });
    gitOrThrow(state, ['add', '-A']);
    gitOrThrow(state, ['commit', '-q', '-m', 'pgraph install']);
  });

  // ---- 執行或列出 ----
  console.log(dry ? '\n將會執行（--dry-run，不會做任何變更）：' : '\n執行：');
  steps.forEach((st, i) => {
    console.log(`  ${i + 1}. ${st.desc}`);
    if (!dry) st.run();
  });
  if (dry) return 0;

  const next = nextCommand({ engine: o.engine, cwd: toPosix(dir), state: toPosix(state), id: 'INIT' });
  console.log('\n✔ 安裝完成。');
  console.log(`  類型：${s.adoption === 'brownfield' ? '既有專案（brownfield）' : '新專案（greenfield）'}，等級：${o.profile}，引擎：${o.engine}`);
  console.log('\n下一步：在新的 console 執行 INIT 節點\n');
  console.log(`  ${next}\n`);
  console.log(`或在專案目錄執行 pgraph next（--loop 持續執行到需要 Owner 為止）。\n`);
  return 0;
}

async function decideCommitExisting(flag, files, dry) {
  if (flag) {
    if (!['yes', 'no'].includes(flag)) throw new PgError('--commit-existing 只能是 yes 或 no');
    return flag === 'yes';
  }
  const list = files.slice(0, 8).join('、') + (files.length > 8 ? ' …' : '');
  if (!process.stdin.isTTY || dry) {
    console.log(`目錄中已有檔案（${list}），將 commit 成初始版本（可用 --commit-existing no 改變）。`);
    return true;
  }
  const readline = require('node:readline/promises');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = (await rl.question(`目錄中已有檔案（${list}），要 commit 成初始版本嗎？[Y/n] `)).trim().toLowerCase();
  rl.close();
  return a === '' || a.startsWith('y');
}

function addExcludeStep(step, dir, mode, actions) {
  if (mode === 'local') {
    step(`在 .git/info/exclude 加入 ${IGNORE_LINE}（不修改受 git 管理的檔案）`, () => {
      const file = path.resolve(dir, gitOrThrow(dir, ['rev-parse', '--git-path', 'info/exclude']));
      if (!hasLine(file, IGNORE_LINE)) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        appendLine(file, IGNORE_LINE);
        actions.push({ type: 'exclude', mode: 'local', file: toPosix(path.relative(dir, file)), line: IGNORE_LINE });
      }
    });
    return;
  }
  const file = path.join(dir, '.gitignore');
  if (hasLine(file, IGNORE_LINE)) return;
  step(`在 .gitignore 加入 ${IGNORE_LINE}，並建立一個 commit`, () => {
    const created = !fs.existsSync(file);
    appendLine(file, IGNORE_LINE);
    gitOrThrow(dir, ['add', '.gitignore']);
    gitOrThrow(dir, ['commit', '-q', '-m', 'chore: ignore .projectgraph', '--', '.gitignore']);
    actions.push({ type: 'exclude', mode: 'gitignore', file: '.gitignore', line: IGNORE_LINE, createdFile: created, sha: head(dir) });
  });
}

function head(dir) {
  return gitOrThrow(dir, ['rev-parse', 'HEAD']);
}

function vars({ dir, state, s, o, baseline, branch }) {
  return {
    version: frameworkVersion(),
    framework_path: toPosix(FRAMEWORK_ROOT),
    profile: o.profile,
    adoption: s.adoption,
    repo: toPosix(dir),
    state: toPosix(state),
    base_branch: branch,
    baseline,
    engine: o.engine,
    engine_claude: ENGINES.claude,
    engine_codex: ENGINES.codex,
    date: isoNow(),
    files: s.files.length ? s.files.join(', ') : '（無）',
  };
}

function writeState(ctx) {
  const { state } = ctx;
  const v = vars(ctx);
  for (const d of ['nodes/INIT', 'templates']) fs.mkdirSync(path.join(state, d), { recursive: true });
  for (const [src, dst] of COPIED) fs.writeFileSync(path.join(state, dst), readTemplate(src));
  fs.writeFileSync(path.join(state, 'config.yaml'), render(readTemplate('config.yaml'), v));
  fs.writeFileSync(path.join(state, 'nodes/INIT/brief.md'), render(readTemplate('INIT.md'), v));
  fs.writeFileSync(path.join(state, '.gitignore'), 'worktrees/\n');
  fs.writeFileSync(path.join(state, 'events.log'), `${v.date} INSTALL version=${v.version} adoption=${v.adoption} profile=${v.profile}\n`);
  gitOrThrow(state, ['init', '-q']);
}

function writeInstallJson(state, { dir, o, s, baseline, branch, actions }) {
  const data = {
    framework: { version: frameworkVersion(), path: toPosix(FRAMEWORK_ROOT) },
    installedAt: isoNow(),
    repo: toPosix(dir),
    adoption: s.adoption,
    profile: o.profile,
    engine: o.engine,
    exclude: o.exclude,
    baseBranch: branch,
    baseline,
    actions,
  };
  fs.writeFileSync(path.join(state, 'install.json'), JSON.stringify(data, null, 2) + '\n');
}

/** 已安裝：補上缺少的檔案；指定 --upgrade 時更新協定檔與模板。 */
function repair({ dir, state, o, dry }) {
  const info = JSON.parse(fs.readFileSync(path.join(state, 'install.json'), 'utf8'));
  const fixes = [];
  for (const [src, dst] of COPIED) {
    const target = path.join(state, dst);
    if (o.upgrade || !fs.existsSync(target)) {
      fixes.push({
        desc: `${o.upgrade && fs.existsSync(target) ? '更新' : '補上'} ${dst}`,
        run: () => {
          fs.mkdirSync(path.dirname(target), { recursive: true });
          fs.writeFileSync(target, readTemplate(src));
        },
      });
    }
  }
  if (!fs.existsSync(path.join(state, '.git'))) {
    fixes.push({ desc: '狀態庫不是 git repo，重新 git init', run: () => gitOrThrow(state, ['init', '-q']) });
  }
  const excludeFile =
    info.exclude === 'local'
      ? path.resolve(dir, git(dir, ['rev-parse', '--git-path', 'info/exclude']).out)
      : path.join(dir, '.gitignore');
  if (!hasLine(excludeFile, IGNORE_LINE)) {
    fixes.push({
      desc: `${toPosix(path.relative(dir, excludeFile))} 缺少 ${IGNORE_LINE}，重新加入`,
      run: () => {
        appendLine(excludeFile, IGNORE_LINE);
        if (info.exclude !== 'local') {
          gitOrThrow(dir, ['add', '.gitignore']);
          gitOrThrow(dir, ['commit', '-q', '-m', 'chore: ignore .projectgraph', '--', '.gitignore']);
        }
      },
    });
  }
  if (o.upgrade) {
    fixes.push({
      desc: `config.yaml 的 framework.version：${info.framework.version} → ${frameworkVersion()}`,
      run: () => {
        const f = path.join(state, 'config.yaml');
        fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/^(\s+version:\s*).*$/m, `$1${frameworkVersion()}`));
        info.framework.version = frameworkVersion();
        fs.writeFileSync(path.join(state, 'install.json'), JSON.stringify(info, null, 2) + '\n');
      },
    });
  }

  if (!fixes.length) {
    console.log('\n✔ 已經安裝，沒有需要補上的項目。（要更新協定檔請加上 --upgrade）');
    return 0;
  }
  // 升級前先把狀態庫目前的內容 commit，升級的變更才能單獨檢視與還原
  if (o.upgrade && fs.existsSync(path.join(state, '.git')) && git(state, ['status', '--porcelain']).out) {
    fixes.unshift({
      desc: '升級前先 commit 狀態庫目前的內容',
      run: () => {
        git(state, ['add', '-A']);
        git(state, ['commit', '-q', '-m', 'pgraph：升級前的狀態']);
      },
    });
  }
  console.log(dry ? '\n將會執行（--dry-run）：' : '\n執行：');
  fixes.forEach((f, i) => {
    console.log(`  ${i + 1}. ${f.desc}`);
    if (!dry) f.run();
  });
  if (!dry) {
    fs.appendFileSync(path.join(state, 'events.log'), `${isoNow()} ${o.upgrade ? 'UPGRADE' : 'REPAIR'} version=${frameworkVersion()}\n`);
    git(state, ['add', '-A']);
    git(state, ['commit', '-q', '-m', o.upgrade ? 'pgraph install --upgrade' : 'pgraph install (repair)']);
    console.log('\n✔ 完成。');
  }
  return 0;
}

module.exports = { install };
