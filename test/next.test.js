'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { tokenize } = require('../src/next');

const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const PG = path.resolve(__dirname, '..', 'bin', 'pgraph.js');
const run = (...args) => spawnSync(process.execPath, [PG, ...args], { env: ENV, encoding: 'utf8' });

/**
 * 假引擎：依提示詞中的節點 ID 寫 Report 與 NEXT，模擬 INIT → DESIGN（提問）→ 回答後完成。
 */
const FAKE = `
const fs = require('fs'), path = require('path');
const m = /node (\\S+) per (.+)\\/PROTOCOL\\.md/.exec(process.argv[2]);
const [id, state] = [m[1], m[2]];
const dir = path.join(state, 'nodes', ...id.split('.'));
fs.mkdirSync(dir, { recursive: true });
const w = (f, t) => fs.writeFileSync(path.join(dir, f), t);
const log = (s) => fs.appendFileSync(path.join(state, 'events.log'), '@1 ' + id + ' ' + s + '\\n');
fs.appendFileSync(path.join(state, 'calls.txt'), id + ' cwd=' + process.cwd().replace(/\\\\/g, '/') + '\\n');
const nx = (n) => 'Execute Project Graph node ' + n + ' per ' + state + '/PROTOCOL.md';
if (id === 'INIT') {
  w('report.md', '---\\nstatus: OK\\n---\\n'); w('next.md', nx('DESIGN'));
  fs.mkdirSync(path.join(state, 'nodes/DESIGN'), { recursive: true }); fs.writeFileSync(path.join(state, 'nodes/DESIGN/brief.md'), '---\\nid: DESIGN\\n---\\n'); log('OK');
} else if (id === 'DESIGN') {
  const q = path.join(dir, 'questions.md');
  if (!fs.existsSync(q)) {
    w('questions.md', '## 第 1 輪\\n### Q1. 目標？\\n> A:\\n'); w('report.md', '---\\nstatus: BLOCKED\\nblocked_by: owner\\n---\\n');
    w('next.md', nx('DESIGN')); log('BLOCKED');
  } else { w('report.md', '---\\nstatus: OK\\n---\\n'); w('next.md', '專案完成'); log('OK'); }
}
console.log('fake ran ' + id);
console.log('tokens used');
console.log('1,500');
`;

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-test-'));
  assert.strictEqual(run('install', dir).status, 0);
  const state = path.join(dir, '.projectgraph');
  const fake = path.join(dir, '..', path.basename(dir) + '-fake.js');
  fs.writeFileSync(fake, FAKE);
  const cfgFile = path.join(state, 'config.yaml');
  const cfg = fs.readFileSync(cfgFile, 'utf8').replace(/^  claude: .*$/m, `  claude: 'node "${fake.replace(/\\/g, '/')}" "{prompt}"'`);
  fs.writeFileSync(cfgFile, cfg);
  return { dir, state };
}

test('tokenize：引號內的空白與跳脫', () => {
  assert.deepStrictEqual(tokenize('claude -p "a b c" --x \'d e\' "Bash(npm test:*)" "q\\"x"'), ['claude', '-p', 'a b c', '--x', 'd e', 'Bash(npm test:*)', 'q"x']);
});

test('pgraph next：執行 INIT；--loop 停在需要 Owner 回答；回答後完成', () => {
  const { dir, state } = project();

  let r = run('next', dir, '--dry-run');
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /INIT {2}\[claude\]/);
  assert.strictEqual(fs.existsSync(path.join(state, 'calls.txt')), false);

  r = run('next', dir, '--loop');
  assert.strictEqual(r.status, 2, r.stdout + r.stderr); // 停在等待 Owner
  assert.match(r.stdout, /fake ran INIT/);
  assert.match(r.stdout, /fake ran DESIGN/);
  assert.match(r.stdout, /DESIGN：1 題等待回答/);
  const calls = fs.readFileSync(path.join(state, 'calls.txt'), 'utf8').trim().split('\n');
  assert.deepStrictEqual(calls.map((c) => c.split(' ')[0]), ['INIT', 'DESIGN']);
  assert.match(calls[0], new RegExp(`cwd=${dir.replace(/\\/g, '/').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));

  // 還沒回答：不執行
  r = run('next', dir);
  assert.strictEqual(r.status, 2);
  assert.doesNotMatch(r.stdout, /fake ran/);

  // 回答後：重新執行 DESIGN，然後專案完成
  const q = path.join(state, 'nodes/DESIGN/questions.md');
  fs.writeFileSync(q, fs.readFileSync(q, 'utf8').replace('> A:', '> A: 單字卡'));
  r = run('next', dir, '--loop');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /fake ran DESIGN/);
  assert.match(r.stdout, /專案已經完成/);
});

test('pgraph next：執行中的節點不重複執行（--force 例外）；pgraph run 指定節點', () => {
  const { dir, state } = project();
  fs.appendFileSync(path.join(state, 'events.log'), '@1 INIT RUNNING engine=claude\n');
  let r = run('next', dir);
  assert.strictEqual(r.status, 3);
  assert.match(r.stdout, /INIT 標示為執行中/);
  r = run('next', dir, '--force');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /fake ran INIT/);

  r = run('run', 'NOPE', '-C', dir);
  assert.notStrictEqual(r.status, 0);
  r = run('run', 'INIT', '-C', dir, '-n');
  assert.strictEqual(r.status, 0);
  assert.match(r.stdout, /將會執行/);
});

test('用量：每次執行記錄到 usage.log；超過預算就停下來', () => {
  const { dir, state } = project();
  let r = run('next', dir);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /用量 INIT：1,500 tokens/);
  const log = fs.readFileSync(path.join(state, 'usage.log'), 'utf8');
  assert.match(log, /^@\d+ INIT engine=claude attempt=1 tokens=1500 duration_s=\d+ exit=0 source=pgraph\n$/);

  // 專案總預算 1000 tokens：已經用了 1500，DESIGN 不執行
  const cfgFile = path.join(state, 'config.yaml');
  fs.writeFileSync(cfgFile, fs.readFileSync(cfgFile, 'utf8').replace(/^budget: \{\}$/m, 'budget:\n  total_tokens: 1000'));
  r = run('next', dir);
  assert.strictEqual(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stdout, /超過預算/);
  assert.match(r.stdout, /專案已使用 1,500 tokens，預算 total_tokens=1000/);
  assert.doesNotMatch(r.stdout, /fake ran/);

  const { scan } = require('../src/state');
  const s = scan(dir);
  assert.strictEqual(s.usage.total.tokens, 1500);
  assert.strictEqual(s.usage.byNode.INIT.runs, 1);
  assert.strictEqual(s.budget.total_tokens, '1000');
});
