'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { parseQuestions, parseApprovals, annotate } = require('../src/questions');
const { scan } = require('../src/state');

const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const PG = path.resolve(__dirname, '..', 'bin', 'pgraph.js');
const run = (...args) => spawnSync(process.execPath, [PG, ...args], { env: ENV, encoding: 'utf8' });

function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-test-'));
  assert.strictEqual(run('install', dir).status, 0);
  // approve 以 git config 取得核准者
  spawnSync('git', ['-C', dir, 'config', 'user.name', 'Owner Test']);
  spawnSync('git', ['-C', dir, 'config', 'user.email', 'owner@example.invalid']);
  const state = path.join(dir, '.projectgraph');
  const w = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(state, rel)), { recursive: true });
    fs.writeFileSync(path.join(state, rel), text);
  };
  w('nodes/MANAGE/brief.md', '---\nid: MANAGE\n---\n');
  w('nodes/MANAGE/report.md', '---\nstatus: BLOCKED\n---\n');
  return { dir, state, w };
}

const Q = '## 第 1 輪\n\n### Q1. 選哪個？\n> A: 同意\n\n## 第 2 輪\n\n### Q1. [核准] 把 pg/P1 合併到 master？\n- 建議：核准\n\n> A: 同意\n\n### Q2. 手動驗收\n> A:\n';

test('parseQuestions / annotate：核准題只看 approvals.log', () => {
  const qs = parseQuestions(Q);
  assert.deepStrictEqual(qs.map((q) => [q.round, q.q, q.approval, q.answer]), [
    [1, 'Q1', false, '同意'],
    [2, 'Q1', true, '同意'],
    [2, 'Q2', false, ''],
  ]);
  const a = annotate('MANAGE', Q, []);
  assert.deepStrictEqual(a.map((q) => q.answered), [true, false, false]);
  assert.strictEqual(a[1].typedOnly, true);
  const log = parseApprovals('@1 MANAGE r2 Q1 APPROVE by="Owner <o@x>" comment="ok \\"x\\""\n@2 DESIGN r1 Q1 REJECT by="O <o@x>"\n');
  assert.strictEqual(log[0].comment, 'ok "x"');
  assert.deepStrictEqual(annotate('MANAGE', Q, log).map((q) => q.answered), [true, true, false]);
});

test('pgraph approve：記錄核准者、寫回 A、commit 狀態庫，scan 反映結果', () => {
  const { dir, state, w } = project();
  w('nodes/MANAGE/questions.md', Q);
  let s = scan(dir);
  assert.strictEqual(s.pending.answer[0].count, 2);
  assert.strictEqual(s.pending.answer[0].approvals[0].typedOnly, true);

  const r = run('approve', 'MANAGE', '-C', dir);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /Owner Test <owner@example.invalid>/);
  const log = fs.readFileSync(path.join(state, 'approvals.log'), 'utf8');
  assert.match(log, /^@\d+ MANAGE r2 Q1 APPROVE by="Owner Test <owner@example\.invalid>"\n$/);
  const q = fs.readFileSync(path.join(state, 'nodes/MANAGE/questions.md'), 'utf8');
  assert.match(q, /> A: 同意（pgraph approve：Owner Test/);
  assert.match(q, /### Q1\. 選哪個？\n> A: 同意\n/); // 第 1 輪不受影響
  const head = spawnSync('git', ['-C', state, 'log', '-1', '--format=%s|%an'], { encoding: 'utf8' }).stdout.trim();
  assert.strictEqual(head, 'approve: MANAGE Q1 APPROVE|t');

  s = scan(dir);
  assert.strictEqual(s.pending.answer[0].count, 1);
  assert.strictEqual(s.pending.answer[0].approvals.length, 0);

  // 已經沒有待核准的題目
  const again = run('approve', 'MANAGE', '-C', dir);
  assert.notStrictEqual(again.status, 0);
  assert.match(again.stderr, /沒有等待核准的問題/);
});

test('pgraph approve：不核准必須附意見；多題時必須指定題號', () => {
  const { dir, state, w } = project();
  w('nodes/MANAGE/questions.md', '## 第 1 輪\n### Q1. [核准] 甲\n> A:\n### Q2. [核准] 乙\n> A:\n');
  assert.match(run('approve', 'MANAGE', '-C', dir).stderr, /請指定題號/);
  assert.match(run('approve', 'MANAGE', 'Q2', '--reject', '-C', dir).stderr, /--comment/);
  const r = run('approve', 'MANAGE', 'q2', '--reject', '--comment', '先修 "X"', '-C', dir);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(state, 'approvals.log'), 'utf8'), /MANAGE r1 Q2 REJECT by="[^"]+" comment="先修 \\"X\\""/);
  assert.match(fs.readFileSync(path.join(state, 'nodes/MANAGE/questions.md'), 'utf8'), /### Q2\. \[核准\] 乙\n> A: 不核准：先修 "X"/);
});

test('pgraph view：核准 API 需要 token，正確 token 才寫入', async () => {
  const { dir, state, w } = project();
  w('nodes/MANAGE/questions.md', '## 第 1 輪\n### Q1. [核准] 甲\n> A:\n');
  const port = 4790 + Math.floor(Math.random() * 100);
  const { spawn } = require('node:child_process');
  const child = spawn(process.execPath, [PG, 'view', dir, '--no-open', '--port', String(port)], { env: ENV });
  try {
    const base = `http://127.0.0.1:${port}`;
    let page;
    for (let i = 0; i < 50 && !page; i++) {
      try {
        page = await (await fetch(base + '/')).text();
      } catch {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const token = /__PG_TOKEN__="([0-9a-f]+)"/.exec(page)[1];
    const post = (headers) =>
      fetch(base + '/api/approve', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ id: 'MANAGE', q: 'Q1', action: 'APPROVE' }) });
    assert.strictEqual((await post({})).status, 403);
    assert.strictEqual((await post({ 'X-PG-Token': token, Origin: 'http://evil.example' })).status, 403);
    assert.strictEqual(fs.existsSync(path.join(state, 'approvals.log')), false);
    const ok = await post({ 'X-PG-Token': token, Origin: base });
    const body = await ok.json();
    assert.strictEqual(ok.status, 200, JSON.stringify(body));
    assert.strictEqual(body.action, 'APPROVE');
    assert.match(fs.readFileSync(path.join(state, 'approvals.log'), 'utf8'), /MANAGE r1 Q1 APPROVE/);
  } finally {
    child.kill();
  }
});
