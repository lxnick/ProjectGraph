'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { scan, parseTable } = require('../src/state');
const { snapshot } = require('../src/view');
const { parseConfig, frontMatter } = require('../src/config');

const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-test-'));
  const r = spawnSync(process.execPath, [path.resolve(__dirname, '..', 'bin', 'pgraph.js'), 'install', dir], { env: ENV, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  const state = path.join(dir, '.projectgraph');
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(state, rel)), { recursive: true });
    fs.writeFileSync(path.join(state, rel), text);
  };
  return { dir, state, w };
}

test('config 與 front matter 解析', () => {
  const c = parseConfig("a: 1\nengines:\n  claude: 'x \"y\"'\ncommands: {}\nb: \"q\"   # c\n");
  assert.deepStrictEqual(c, { a: '1', engines: { claude: 'x "y"' }, commands: {}, b: 'q' });
  assert.deepStrictEqual(frontMatter('---\nid: P1.T1\ncovers: [REQ-01, REQ-02]\nstatus: OK   # 註解\n---\nbody'), {
    id: 'P1.T1',
    covers: ['REQ-01', 'REQ-02'],
    status: 'OK',
  });
});

test('parseTable：依表頭找出狀態、依賴與涵蓋', () => {
  const rows = parseTable('| ID | 標題 | depends_on | 涵蓋 REQ | 狀態 |\n|---|---|---|---|---|\n| P1.T2 | 錯題 | [P1.T1] | REQ-06 | ACCEPTED（已合併 abc） |', /^P\d+\.T\d+$/);
  assert.strictEqual(rows['P1.T2'].status, 'ACCEPTED');
  assert.strictEqual(rows['P1.T2'].depends, '[P1.T1]');
  assert.strictEqual(rows['P1.T2'].covers, 'REQ-06');
});

test('scan：狀態、Owner 待辦、可執行節點與規格追溯', () => {
  const { dir, w } = project();
  w('nodes/INIT/report.md', '---\nstatus: OK\n---\n');
  w('nodes/DESIGN/brief.md', '---\nid: DESIGN\n---\n');
  w('nodes/DESIGN/report.md', '---\nid: DESIGN\nstatus: OK\n---\n');
  w('nodes/MANAGE/brief.md', '---\nid: MANAGE\n---\n');
  w('nodes/MANAGE/report.md', '---\nstatus: BLOCKED\n---\n');
  w('nodes/MANAGE/questions.md', '### Q1\n> A: 同意\n### Q2\n> A:\n');
  w('nodes/MANAGE/roadmap.md', '| 階段 | 標題 | 狀態 |\n|---|---|---|\n| P1 | 核心 | READY |\n| P2 | 介面 | PLANNED |\n');
  w('nodes/P1/brief.md', '---\nid: P1\nbranch: pg/P1\n---\n');
  w('nodes/P1/plan.md', '| ID | 標題 | depends_on | 狀態 |\n|---|---|---|---|\n| P1.T1 | 甲 | [] | READY |\n| P1.T2 | 乙 | [P1.T1] | READY |\n| P1.T3 | 丙 | [P1.T2] | PLANNED |\n');
  w('nodes/P1/T1/brief.md', '---\nid: P1.T1\ncovers: [REQ-01]\nbranch: pg/P1.T1\n---\n');
  w('nodes/P1/T1/report.md', '---\nstatus: FAIL\n---\n');
  w('nodes/P1/T2/brief.md', '---\nid: P1.T2\ncovers: [REQ-02]\ndepends_on: [P1.T1]\nbranch: pg/P1.T2\n---\n');
  fs.writeFileSync(path.join(dir, 'SPECS.md'), '| 編號 | 標題 | 版本 | 狀態 | 驗收摘要 |\n|---|---|---|---|---|\n| REQ-01 | A | 1.0 | active | a |\n| REQ-02 | B | 1.0 | active | b |\n| REQ-03 | C | 1.0 | active | c |\n');

  const s = scan(dir);
  const byId = Object.fromEntries([...s.control, ...s.phases, ...s.phases.flatMap((p) => p.tasks)].map((n) => [n.id, n]));
  assert.strictEqual(byId.MANAGE.status, 'BLOCKED');
  assert.strictEqual(byId.MANAGE.unanswered, 1);
  assert.strictEqual(byId['P1.T1'].status, 'FAIL');
  assert.strictEqual(byId['P1.T3'].status, 'PLANNED');
  assert.strictEqual(byId.P2.status, 'PLANNED', 'roadmap 中尚未展開的階段也要出現');
  assert.deepStrictEqual(byId['P1.T2'].depends, ['P1.T1']);

  assert.deepStrictEqual(s.pending.answer.map((a) => a.id), ['MANAGE']);
  assert.deepStrictEqual(s.pending.decide.map((d) => d.id), ['P1.T1']);
  assert.deepStrictEqual(s.pending.runnable.map((r) => r.id), ['P1.T2']);
  assert.match(s.pending.runnable[0].command, /worktrees\/P1\.T2"; claude -p "Execute Project Graph node P1\.T2 per /);

  assert.deepStrictEqual(s.reqs.map((r) => [r.id, r.coveredBy.map((c) => c.id)]), [
    ['REQ-01', ['P1.T1']],
    ['REQ-02', ['P1.T2']],
    ['REQ-03', []],
  ]);

  // 階段層級的 decision.md 涵蓋 P1.T1 之後，就不再列為等待決定
  w('nodes/P1/decision.md', '---\nnodes: [P1.T1]\naction: ACCEPT\n---\n');
  assert.deepStrictEqual(scan(dir).pending.decide, []);
});

test('snapshot：資料嵌入頁面，內容中的 </script> 不會破壞頁面', () => {
  const html = snapshot({ project: { name: 'x' }, note: '</script><b>' });
  assert.match(html, /window\.__PG_STATE__=/);
  assert.ok(!html.includes('</script><b>'));
});
