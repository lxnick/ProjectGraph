'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { parseUsageLog, formatUsage, summarize, fromCodex, fromClaude, overBudget, phaseOf } = require('../src/usage');

test('usage.log 的格式與解析互相對應', () => {
  const e = { t: 1796713366000, id: 'P1.T2', engine: 'codex', attempt: 2, tokens: 31345, duration_s: 69, exit: 0, source: 'pgraph' };
  const line = formatUsage(e);
  assert.strictEqual(line, '@1796713366 P1.T2 engine=codex attempt=2 tokens=31345 duration_s=69 exit=0 source=pgraph');
  assert.deepStrictEqual(parseUsageLog(line + '\n\n'), [e]);
});

test('從引擎輸出取得用量', () => {
  assert.deepStrictEqual(fromCodex('...\ntokens used\n12,000\nmore\ntokens used\r\n49,729\nDONE'), { tokens: 49729 });
  assert.deepStrictEqual(fromCodex('no usage here'), {});
  assert.deepStrictEqual(
    fromClaude({ result: 'x', total_cost_usd: 0.123456, usage: { input_tokens: 10, cache_creation_input_tokens: 5, cache_read_input_tokens: 100, output_tokens: 20 } }),
    { tokens: 135, input: 15, output: 20, cached: 100, cost_usd: 0.1235 }
  );
});

test('彙總與預算', () => {
  const s = summarize(
    parseUsageLog('@1 DESIGN engine=codex tokens=100\n@2 P1 engine=codex tokens=50\n@3 P1.T1 engine=claude tokens=30 cost_usd=0.5\n@4 P1.T1.R1 engine=codex\n')
  );
  assert.strictEqual(phaseOf('P1.T1.R1'), 'P1');
  assert.strictEqual(s.total.tokens, 180);
  assert.strictEqual(s.byPhase.P1.tokens, 80);
  assert.strictEqual(s.byPhase.P1.runs, 3);
  assert.strictEqual(s.byPhase.P1.unknown, 1);
  assert.strictEqual(s.byEngine.claude.cost_usd, 0.5);
  assert.strictEqual(overBudget(s, { per_phase_tokens: '80' }, 'P1.T2'), 'P1 已使用 80 tokens，預算 per_phase_tokens=80');
  assert.strictEqual(overBudget(s, { per_phase_tokens: '81' }, 'P1.T2'), null);
  assert.strictEqual(overBudget(s, { per_phase_tokens: '1' }, 'MANAGE'), null); // 控制節點不受階段預算限制
  assert.match(overBudget(s, { total_usd: '0.5' }, 'MANAGE'), /US\$0\.50/);
  assert.strictEqual(overBudget(s, {}, 'P1'), null);
});
