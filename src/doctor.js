'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { git, gitVersion, committerConfigured } = require('./git');
const { STATE_DIR_NAME, IGNORE_LINE, hasLine, toPosix } = require('./util');

function cliVersion(cmd) {
  // Windows 上 codex 等工具可能是 .cmd shim，需要透過 shell 執行
  const r = spawnSync(`${cmd} --version`, { shell: true, encoding: 'utf8', windowsHide: true });
  if (r.error || r.status !== 0) return null;
  return (r.stdout || '').trim().split('\n')[0];
}

async function doctor(argv) {
  const dir = path.resolve(argv.find((a) => !a.startsWith('-')) || '.');
  const results = [];
  const ok = (msg) => results.push(['✔', msg]);
  const warn = (msg) => results.push(['!', msg]);
  const fail = (msg) => results.push(['✖', msg]);

  // ---- 環境 ----
  const [major] = process.versions.node.split('.').map(Number);
  (major >= 18 ? ok : fail)(`Node.js ${process.versions.node}${major >= 18 ? '' : '（需要 18 以上）'}`);

  const gv = gitVersion();
  if (!gv) fail('找不到 git');
  else if (gv.major > 2 || (gv.major === 2 && gv.minor >= 20)) ok(gv.text);
  else fail(`${gv.text}（需要 2.20 以上）`);

  (committerConfigured(fs.existsSync(dir) ? dir : process.cwd()) ? ok : fail)(
    committerConfigured(fs.existsSync(dir) ? dir : process.cwd()) ? 'git 提交者已設定' : 'git 尚未設定 user.name / user.email'
  );

  if (process.platform === 'win32') {
    const lp = git(process.cwd(), ['config', 'core.longpaths']).out;
    (lp === 'true' ? ok : warn)(
      lp === 'true' ? 'core.longpaths = true' : 'Windows 建議設定 git config --global core.longpaths true（worktree 路徑容易過長）'
    );
  }

  const engines = { claude: cliVersion('claude'), codex: cliVersion('codex') };
  for (const [name, v] of Object.entries(engines)) (v ? ok : warn)(v ? `${name}：${v}` : `找不到 ${name}`);
  if (!engines.claude && !engines.codex) fail('至少需要安裝一種引擎（claude 或 codex）');

  // ---- 目標專案（已安裝時） ----
  const state = path.join(dir, STATE_DIR_NAME);
  const infoFile = path.join(state, 'install.json');
  if (fs.existsSync(infoFile)) {
    const info = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
    ok(`已安裝於 ${toPosix(dir)}（框架 ${info.framework.version}，${info.adoption}，${info.profile}）`);
    for (const f of ['PROTOCOL.md', 'config.yaml', 'events.log']) {
      (fs.existsSync(path.join(state, f)) ? ok : fail)(`${STATE_DIR_NAME}/${f}${fs.existsSync(path.join(state, f)) ? '' : ' 不存在（執行 pgraph install 補上）'}`);
    }
    (fs.existsSync(path.join(state, '.git')) ? ok : fail)('狀態庫是獨立的 git repo');

    const excludeFile =
      info.exclude === 'local'
        ? path.resolve(dir, git(dir, ['rev-parse', '--git-path', 'info/exclude']).out)
        : path.join(dir, '.gitignore');
    (hasLine(excludeFile, IGNORE_LINE) ? ok : fail)(`${toPosix(path.relative(dir, excludeFile))} 包含 ${IGNORE_LINE}`);

    // worktree：是否已完成 setup（目前只檢查 Node 專案的 node_modules）
    const wts = git(dir, ['worktree', 'list', '--porcelain']).out
      .split('\n')
      .filter((l) => l.startsWith('worktree '))
      .map((l) => l.slice(9))
      .filter((p) => toPosix(p).toLowerCase().startsWith(toPosix(state).toLowerCase()));
    if (wts.length) ok(`worktree：${wts.length} 個`);
    for (const wt of wts) {
      if (fs.existsSync(path.join(wt, 'package.json')) && !fs.existsSync(path.join(wt, 'node_modules'))) {
        warn(`${toPosix(path.relative(dir, wt))} 沒有 node_modules：未執行 setup 時，Node 會往上用到主專案的套件`);
      }
    }
  } else if (fs.existsSync(dir)) {
    warn(`${toPosix(dir)} 尚未安裝 Project Graph（執行 pgraph install）`);
  }

  console.log('Project Graph doctor\n');
  for (const [mark, msg] of results) console.log(`  ${mark} ${msg}`);
  const failed = results.some(([m]) => m === '✖');
  console.log(failed ? '\n有項目需要處理。' : '\n檢查通過。');
  return failed ? 1 : 0;
}

module.exports = { doctor };
