'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PG = path.resolve(__dirname, '..', 'bin', 'pgraph.js');
const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'PG Test',
  GIT_AUTHOR_EMAIL: 'pg-test@example.invalid',
  GIT_COMMITTER_NAME: 'PG Test',
  GIT_COMMITTER_EMAIL: 'pg-test@example.invalid',
};

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pg-test-'));
}
function pg(...args) {
  const r = spawnSync(process.execPath, [PG, ...args], { encoding: 'utf8', env: ENV, stdin: 'ignore' });
  return { code: r.status, out: r.stdout + r.stderr };
}
function git(cwd, ...args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV });
  return r.stdout.trim();
}
function exists(...p) {
  return fs.existsSync(path.join(...p));
}

test('空目錄：git init、空的初始 commit、.gitignore commit、狀態庫', () => {
  const dir = tmp();
  const r = pg('install', dir);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /Execute Project Graph node INIT per .*\/\.projectgraph\/PROTOCOL\.md/);
  assert.match(r.out, /cd ".*"; claude -p "Execute/);

  assert.deepStrictEqual(git(dir, 'log', '--format=%s').split('\n'), ['chore: ignore .projectgraph', 'Initial commit']);
  assert.strictEqual(git(dir, 'status', '--porcelain'), '', '工作目錄應該是乾淨的');
  for (const f of ['PROTOCOL.md', 'config.yaml', 'install.json', 'events.log', 'nodes/INIT/brief.md', 'templates/report.md', 'templates/SPECS.md', '.git']) {
    assert.ok(exists(dir, '.projectgraph', f), `缺少 ${f}`);
  }
  assert.strictEqual(git(path.join(dir, '.projectgraph'), 'log', '--format=%s'), 'pgraph install');

  const config = fs.readFileSync(path.join(dir, '.projectgraph', 'config.yaml'), 'utf8');
  assert.doesNotMatch(config, /\{\{\w+\}\}/, 'config.yaml 不應該有未置換的變數');
  assert.match(config, /adoption: greenfield/);
  const info = JSON.parse(fs.readFileSync(path.join(dir, '.projectgraph', 'install.json'), 'utf8'));
  assert.strictEqual(info.baseline, git(dir, 'rev-parse', 'HEAD'));
});

test('只有 README、沒有 git：README 成為初始 commit，仍是 greenfield', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'README.md'), '# 我的影片專案\n');
  const r = pg('install', dir);
  assert.strictEqual(r.code, 0, r.out);
  assert.strictEqual(git(dir, 'ls-files', '--', 'README.md'), 'README.md');
  assert.match(fs.readFileSync(path.join(dir, '.projectgraph', 'config.yaml'), 'utf8'), /adoption: greenfield/);
  assert.match(fs.readFileSync(path.join(dir, '.projectgraph', 'nodes', 'INIT', 'brief.md'), 'utf8'), /README\.md/);
});

test('既有專案 + --commit-existing no + --exclude local：不改動受 git 管理的檔案', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'main.py'), 'print(1)\n');
  const r = pg('install', dir, '--commit-existing', 'no', '--exclude', 'local', '--engine', 'codex');
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /codex exec "Execute Project Graph node INIT/);
  assert.ok(!exists(dir, '.gitignore'));
  assert.match(fs.readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8'), /^\.projectgraph\/$/m);
  assert.strictEqual(git(dir, 'ls-files'), '', 'main.py 不應該被 commit');
  assert.match(fs.readFileSync(path.join(dir, '.projectgraph', 'config.yaml'), 'utf8'), /adoption: brownfield/);
});

test('有未 commit 的變更：停止，不做任何變更', () => {
  const dir = tmp();
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'a.txt'), '1');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'first');
  fs.writeFileSync(path.join(dir, 'a.txt'), '2');
  const r = pg('install', dir);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /未 commit 的變更/);
  assert.ok(!exists(dir, '.projectgraph'));
});

test('位於另一個 repo 的子目錄：停止', () => {
  const dir = tmp();
  git(dir, 'init', '-q');
  fs.mkdirSync(path.join(dir, 'sub'));
  const r = pg('install', path.join(dir, 'sub'));
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /另一個 repo/);
});

test('--dry-run：不做任何變更', () => {
  const dir = tmp();
  const r = pg('install', dir, '--dry-run');
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /--dry-run/);
  assert.deepStrictEqual(fs.readdirSync(dir), []);
});

test('重複執行：不覆蓋；刪掉的檔案會補回；--upgrade 更新協定檔', () => {
  const dir = tmp();
  pg('install', dir);
  const state = path.join(dir, '.projectgraph');
  assert.match(pg('install', dir).out, /沒有需要補上的項目/);

  fs.unlinkSync(path.join(state, 'PROTOCOL.md'));
  fs.writeFileSync(path.join(state, 'templates', 'brief.md'), 'custom');
  const r = pg('install', dir);
  assert.match(r.out, /補上 PROTOCOL\.md/);
  assert.ok(exists(state, 'PROTOCOL.md'));
  assert.strictEqual(fs.readFileSync(path.join(state, 'templates', 'brief.md'), 'utf8'), 'custom', '不應該覆蓋');

  pg('install', dir, '--upgrade');
  assert.notStrictEqual(fs.readFileSync(path.join(state, 'templates', 'brief.md'), 'utf8'), 'custom');
});

test('uninstall：移除 worktree、已合併的 pg/* branch、.gitignore 設定，並封存狀態庫', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'README.md'), '# demo\n');
  pg('install', dir);
  const state = path.join(dir, '.projectgraph');
  // 模擬流程進行中：一個已合併的 branch、一個未合併的 branch 加上 worktree
  git(dir, 'branch', 'pg/P1');
  git(dir, 'worktree', 'add', '-q', path.join(state, 'worktrees', 'P1.T1'), '-b', 'pg/P1.T1');
  fs.writeFileSync(path.join(state, 'worktrees', 'P1.T1', 'x.txt'), 'x');
  git(path.join(state, 'worktrees', 'P1.T1'), 'add', '.');
  git(path.join(state, 'worktrees', 'P1.T1'), 'commit', '-q', '-m', 'work');

  const r = pg('uninstall', dir);
  assert.strictEqual(r.code, 0, r.out);
  assert.match(r.out, /pg\/P1\.T1 尚未合併/);
  assert.deepStrictEqual(git(dir, 'branch', '--list', 'pg/*').split('\n').map((s) => s.trim()), ['pg/P1.T1']);
  assert.ok(!exists(dir, '.gitignore'), '.gitignore 是安裝時建立的，移除最後一行後應該一併刪除');
  assert.ok(!exists(dir, '.projectgraph'));
  const archived = fs.readdirSync(path.dirname(dir)).filter((n) => n.startsWith(path.basename(dir) + '.projectgraph-archive-'));
  assert.strictEqual(archived.length, 1);
  assert.strictEqual(git(dir, 'status', '--porcelain'), '');
});
