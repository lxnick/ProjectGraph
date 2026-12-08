'use strict';

/**
 * 用量紀錄：.projectgraph/usage.log，由 pgraph next / run 在每次執行節點後附加一行：
 *
 *   @<秒數> <節點 ID> engine=<引擎> attempt=<n> tokens=<n> input=<n> output=<n> cached=<n> cost_usd=<x> duration_s=<n> exit=<n> source=<來源>
 *
 * - tokens：這次執行的 token 總數（Codex 是它印出的 tokens used；Claude 是 input + output + cache）。
 * - 取不到的欄位省略。source：pgraph（執行時記錄）或 log（從執行輸出補登）。
 * 數字由 pgraph 從引擎輸出取得，不由節點自己填寫。
 */

const NUM = ['attempt', 'tokens', 'input', 'output', 'cached', 'cost_usd', 'duration_s', 'exit'];

function parseUsageLog(text) {
  return (text || '')
    .split(/\r?\n/)
    .map((line) => {
      const m = /^(@\d+)\s+(\S+)\s*(.*)$/.exec(line.trim());
      if (!m) return null;
      const e = { t: Number(m[1].slice(1)) * 1000, id: m[2] };
      for (const kv of m[3].split(/\s+/)) {
        const [k, v] = kv.split('=');
        if (!k || v === undefined) continue;
        e[k] = NUM.includes(k) ? Number(v) : v;
      }
      return e;
    })
    .filter(Boolean);
}

function formatUsage(e) {
  const keys = ['engine', 'attempt', 'tokens', 'input', 'output', 'cached', 'cost_usd', 'duration_s', 'exit', 'source'];
  const parts = keys.filter((k) => e[k] !== undefined && e[k] !== null && !Number.isNaN(e[k])).map((k) => `${k}=${e[k]}`);
  return `@${Math.floor((e.t || Date.now()) / 1000)} ${e.id} ${parts.join(' ')}`;
}

/** P1.T2.R1 → P1；控制節點維持原樣。 */
const phaseOf = (id) => (/^P\d+/.exec(id) || [id])[0];

function add(acc, e) {
  acc.runs += 1;
  acc.tokens += e.tokens || 0;
  acc.cost_usd += e.cost_usd || 0;
  acc.duration_s += e.duration_s || 0;
  if (e.tokens === undefined) acc.unknown += 1;
  return acc;
}
const empty = () => ({ runs: 0, tokens: 0, cost_usd: 0, duration_s: 0, unknown: 0 });

function summarize(entries) {
  const total = empty();
  const byNode = {};
  const byPhase = {};
  const byEngine = {};
  for (const e of entries) {
    add(total, e);
    add((byNode[e.id] = byNode[e.id] || empty()), e);
    add((byPhase[phaseOf(e.id)] = byPhase[phaseOf(e.id)] || empty()), e);
    add((byEngine[e.engine || '?'] = byEngine[e.engine || '?'] || empty()), e);
  }
  return { total, byNode, byPhase, byEngine, entries };
}

/** Codex 結束時印出「tokens used」，下一行是數字（可能有千分位）。取最後一次。 */
function fromCodex(text) {
  const all = [...String(text).matchAll(/^tokens used\s*\r?\n\s*([\d,]+)/gm)];
  if (!all.length) return {};
  return { tokens: Number(all[all.length - 1][1].replace(/,/g, '')) };
}

/** Claude --output-format json 的結果。 */
function fromClaude(json) {
  const u = json.usage || {};
  const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  const cached = u.cache_read_input_tokens || 0;
  const output = u.output_tokens || 0;
  return {
    tokens: input + cached + output,
    input,
    output,
    cached,
    cost_usd: typeof json.total_cost_usd === 'number' ? Number(json.total_cost_usd.toFixed(4)) : undefined,
  };
}

/**
 * 預算檢查：config.yaml 的 budget（per_phase_tokens、per_phase_usd、total_tokens、total_usd，皆為選用）。
 * 回傳超過預算的說明；沒有超過時回傳 null。
 */
function overBudget(summary, budget, id) {
  if (!budget || typeof budget !== 'object') return null;
  const num = (v) => (v === undefined || v === '' ? null : Number(v));
  const p = summary.byPhase[phaseOf(id)] || empty();
  const t = summary.total;
  const checks = [
    [/^P\d+/.test(id) && num(budget.per_phase_tokens), p.tokens, `${phaseOf(id)} 已使用 ${p.tokens.toLocaleString()} tokens，預算 per_phase_tokens=${budget.per_phase_tokens}`],
    [/^P\d+/.test(id) && num(budget.per_phase_usd), p.cost_usd, `${phaseOf(id)} 已使用 US$${p.cost_usd.toFixed(2)}，預算 per_phase_usd=${budget.per_phase_usd}`],
    [num(budget.total_tokens), t.tokens, `專案已使用 ${t.tokens.toLocaleString()} tokens，預算 total_tokens=${budget.total_tokens}`],
    [num(budget.total_usd), t.cost_usd, `專案已使用 US$${t.cost_usd.toFixed(2)}，預算 total_usd=${budget.total_usd}`],
  ];
  for (const [limit, used, msg] of checks) if (limit && used >= limit) return msg;
  return null;
}

module.exports = { parseUsageLog, formatUsage, summarize, fromCodex, fromClaude, overBudget, phaseOf };
