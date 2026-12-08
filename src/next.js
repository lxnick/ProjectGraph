'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { parseArgs } = require('node:util');
const { scan, launchParts, readConfigOf } = require('./state');
const { frontMatter } = require('./config');
const { fromCodex, fromClaude, formatUsage, overBudget } = require('./usage');
const { STATE_DIR_NAME, PgError, toPosix } = require('./util');

const USAGE = `用法：pgraph next [專案目錄] [選項]
      pgraph run <節點 ID> [選項]

pgraph next 依照狀態庫判斷下一步並直接執行：
  - 有等待 Owner 回答或決定的事項：列出來，不執行任何節點。
  - 有可以執行的節點：執行它們（多個時同時執行，輸出加上節點 ID 前綴）。
指令由 pgraph 依 config.yaml 自己組合，不執行節點寫在 next.md 裡的文字。

選項：
  -n, --dry-run     只列出會執行的指令
  --loop            完成後重新判斷，持續執行到需要 Owner 為止
  --max <n>         --loop 最多執行幾輪（預設 10）
  --force           即使有節點標示為執行中，也照樣執行
  -C, --dir <目錄>  專案目錄（pgraph run 用；預設為目前目錄）
  -h, --help        顯示說明`;

const OPTIONS = {
  'dry-run': { type: 'boolean', short: 'n', default: false },
  loop: { type: 'boolean', default: false },
  max: { type: 'string', default: '10' },
  force: { type: 'boolean', default: false },
  dir: { type: 'string', short: 'C' },
  help: { type: 'boolean', short: 'h', default: false },
};

function projectDir(p) {
  const dir = path.resolve(p || '.');
  if (!fs.existsSync(path.join(dir, STATE_DIR_NAME, 'config.yaml'))) {
    throw new PgError(`${toPosix(dir)} 沒有安裝 Project Graph（找不到 ${STATE_DIR_NAME}/config.yaml）`);
  }
  return dir;
}

const allNodes = (st) => [...st.control, ...st.phases, ...st.phases.flatMap((p) => p.tasks)];
const parentOf = (id) => (id.includes('.') ? id.split('.').slice(0, -1).join('.') : 'MANAGE');

/**
 * 判斷下一步。回傳 { wait: [...給 Owner 的訊息], run: [節點...], running: [節點...], done }
 */
function plan(st) {
  const nodes = allNodes(st);
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const wait = [];
  const run = new Map();
  const add = (id) => byId[id] && run.set(id, byId[id]);

  for (const a of st.pending.answer) {
    const how = a.approvals && a.approvals.length ? `；核准題用 pgraph approve ${a.id} ${a.approvals[0].q}` : '';
    wait.push(`${a.id}：${a.count} 題等待回答，${a.file}${how}`);
  }
  for (const d of st.pending.decide) wait.push(`${d.id}：失敗，等待決定，寫入 ${d.file}`);

  // 1. 可以執行、還沒執行過的節點（INIT、DESIGN、MANAGE 的第一次、任務、覆核）
  for (const r of st.pending.runnable) add(r.id);
  // 2. Owner 已經回答完問題的 BLOCKED 節點：重新執行它
  for (const n of nodes) {
    if (n.status === 'BLOCKED' && n.files.questions && !n.unanswered && (!n.reportMeta.blocked_by || n.reportMeta.blocked_by === 'owner')) add(n.id);
  }
  // 3. 有 Owner 決定、還沒套用的失敗節點：喚醒上層
  for (const n of nodes) {
    if (n.status !== 'FAIL' || !n.hasDecision) continue;
    const own = frontMatter(n.files.decision);
    const parent = byId[parentOf(n.id)];
    const phaseDec = parent ? frontMatter(parent.files.decision) : {};
    if (!(n.files.decision ? own.applied : phaseDec.applied)) add(parentOf(n.id));
  }
  // 4. 都沒有時，依最近完成的節點 NEXT 中提到的節點 ID
  let done = false;
  //    （還有問題沒回答的節點除外，重新執行它只會原地等待）
  if (!run.size && st.lastNext) {
    const ids = [...st.lastNext.text.matchAll(/Execute Project Graph node (\S+) per/g)].map((m) => m[1]);
    ids.filter((id) => !(byId[id] && byId[id].unanswered)).forEach(add);
    if (!ids.length && !wait.length && /專案完成|專案已終止/.test(st.lastNext.text)) done = true;
  }
  // 已經回答完的問題節點與決定，不會讓等待清單中的其他事項失效；兩者並存時仍然執行
  // 執行中的節點（events.log 最後一筆是 RUNNING）：另外列出，加上 --force 才重新執行
  const running = nodes.filter((n) => n.status === 'RUNNING' && n.type !== 'phase' && n.files.brief);
  for (const n of nodes) if (n.status === 'RUNNING' && run.has(n.id) && !running.includes(n)) running.push(n);
  for (const n of running) run.delete(n.id);
  return { wait, run: [...run.values()], running, done: done && !running.length };
}

/** 把指令字串拆成參數（支援雙引號與單引號）。 */
function tokenize(s) {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(s))) out.push(m[1] !== undefined ? m[1].replace(/\\"/g, '"') : m[2] !== undefined ? m[2] : m[3]);
  return out;
}

/** Windows 上 claude、codex 可能是 .cmd shim，必須經過 cmd.exe；為每個參數加上引號。 */
function quoteWin(a) {
  return /^[\w./:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`;
}

/**
 * 執行一個節點並取得用量。Claude 加上 --output-format json（放在提示詞之後，
 * 避免被 --allowedTools 等可變長度參數吃掉），結束後印出回覆文字；Codex 照常輸出，
 * 從結尾的 tokens used 取得用量。
 */
async function runNode(n, parts, prefix) {
  const argv = tokenize(parts.run);
  const isClaude = parts.engine === 'claude' && argv.includes('-p') && !argv.includes('--output-format');
  if (isClaude) argv.splice(argv.indexOf('-p') + 2, 0, '--output-format', 'json');
  const started = Date.now();
  const { code, out } = await spawnNode(argv, parts, prefix, isClaude);
  let usage = {};
  if (isClaude) {
    let json = null;
    try {
      json = JSON.parse(out.trim().split(/\r?\n/).filter((l) => l.startsWith('{')).pop() || '');
    } catch {
      /* 不是 JSON：可能是引擎在啟動前就失敗 */
    }
    if (json) {
      for (const l of String(json.result || '').split(/\r?\n/)) process.stdout.write(`${prefix}${l}\n`);
      usage = fromClaude(json);
    } else {
      for (const l of out.split(/\r?\n/)) if (l) process.stdout.write(`${prefix}${l}\n`);
    }
  } else {
    usage = fromCodex(out);
  }
  return { code, usage: { ...usage, duration_s: Math.round((Date.now() - started) / 1000), exit: code } };
}

function spawnNode(argv, parts, prefix, quiet) {
  if (!fs.existsSync(parts.cwd)) {
    console.log(`${prefix}✖ 工作目錄不存在：${parts.cwd}`);
    return Promise.resolve({ code: 1, out: '' });
  }
  let out = '';
  return new Promise((resolve) => {
    const opts = { cwd: parts.cwd, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true };
    const child =
      process.platform === 'win32'
        ? spawn(argv.map(quoteWin).join(' '), { ...opts, shell: true })
        : spawn(argv[0], argv.slice(1), opts);
    const pipe = (stream, dest) => {
      let buf = '';
      stream.setEncoding('utf8');
      stream.on('data', (d) => {
        out += d;
        if (quiet && stream === child.stdout) return; // Claude 的 JSON 結束後再整理輸出
        buf += d;
        const lines = buf.split(/\r?\n/);
        buf = lines.pop();
        for (const l of lines) dest.write(`${prefix}${l}\n`);
      });
      stream.on('end', () => buf && dest.write(`${prefix}${buf}\n`));
    };
    pipe(child.stdout, process.stdout);
    pipe(child.stderr, process.stderr);
    child.on('error', (err) => {
      console.log(`${prefix}✖ 無法啟動 ${argv[0]}：${err.message}`);
      resolve({ code: 1, out });
    });
    child.on('close', (code) => resolve({ code: code === null ? 1 : code, out }));
  });
}

async function step(dir, o, only) {
  const st = scan(dir);
  const cfg = readConfigOf(dir);
  const state = path.join(dir, STATE_DIR_NAME);
  let p;
  if (only) {
    const n = allNodes(st).find((x) => x.id === only);
    if (!n) throw new PgError(`找不到節點 ${only}`);
    p = { wait: [], run: n.status === 'RUNNING' ? [] : [n], running: n.status === 'RUNNING' ? [n] : [], done: false };
  } else {
    p = plan(st);
  }

  if (p.wait.length) {
    console.log('等待 Owner：');
    for (const w of p.wait) console.log(`  - ${w}`);
  }
  if (p.done) {
    console.log('✔ 專案已經完成，沒有待執行的節點。');
    return { ran: 0, stop: true, code: 0 };
  }
  if (p.running.length) {
    if (o.force) p.run.push(...p.running.filter((n) => !p.run.includes(n)));
    else {
      console.log(`\n${p.running.map((n) => n.id).join('、')} 標示為執行中（events.log 最後一筆是 RUNNING），這次不執行。`);
      console.log('如果確實已經結束（例如中途被中斷），加上 --force 重新執行。');
    }
  }
  if (!p.run.length) {
    if (!p.wait.length && !p.running.length) console.log('沒有可以執行的節點。（用 pgraph view 檢視目前狀態）');
    return { ran: 0, stop: true, code: p.wait.length ? 2 : p.running.length ? 3 : 0 };
  }

  // 預算：超過的節點不執行，列為等待 Owner
  const blockedByBudget = [];
  p.run = p.run.filter((n) => {
    const msg = overBudget(st.usage, cfg.budget, n.id);
    if (msg) blockedByBudget.push(`${n.id}：${msg}（提高 config.yaml 的 budget 後再執行）`);
    return !msg;
  });
  if (blockedByBudget.length) {
    console.log('超過預算，等待 Owner：');
    for (const b of blockedByBudget) console.log(`  - ${b}`);
    if (!p.run.length) return { ran: 0, stop: true, code: 2 };
  }

  const jobs = p.run.map((n) => ({ n, parts: launchParts(n, cfg, state) }));
  console.log(`\n${o['dry-run'] ? '將會執行' : '執行'}（${jobs.length} 個節點${jobs.length > 1 ? '，同時執行' : ''}）：`);
  for (const { n, parts } of jobs) console.log(`  ${n.id}  [${parts.engine}]  cwd=${parts.cwd}\n    ${parts.run}`);
  if (o['dry-run']) return { ran: 0, stop: true, code: 0 };

  console.log('');
  const multi = jobs.length > 1;
  const results = await Promise.all(
    jobs.map(async ({ n, parts }) => {
      const r = await runNode(n, parts, multi ? `[${n.id}] ` : '');
      // 每個節點結束就記錄，不等其他平行節點
      const entry = { t: Date.now(), id: n.id, engine: parts.engine, attempt: n.attempt || 1, ...r.usage, source: 'pgraph' };
      fs.appendFileSync(path.join(state, 'usage.log'), formatUsage(entry) + '\n');
      return { ...r, entry };
    })
  );
  const codes = results.map((r) => r.code);
  const failed = jobs.filter((_, i) => codes[i] !== 0).map((j) => j.n.id);
  console.log(`\n${failed.length ? `✖ 引擎異常結束：${failed.join('、')}` : '✔ 完成'}（${jobs.map((j) => j.n.id).join('、')}）`);
  for (const { entry: e } of results) {
    const parts = [e.tokens !== undefined ? `${e.tokens.toLocaleString()} tokens` : '用量不明', e.cost_usd !== undefined ? `US$${e.cost_usd}` : '', `${e.duration_s} 秒`].filter(Boolean);
    console.log(`  用量 ${e.id}：${parts.join('，')}`);
  }
  return { ran: jobs.length, stop: failed.length > 0, code: failed.length ? 1 : 0 };
}

async function next(argv) {
  const { values: o, positionals } = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS });
  if (o.help) {
    console.log(USAGE);
    return 0;
  }
  const dir = projectDir(o.dir || positionals[0]);
  const max = Math.max(1, Number(o.max) || 10);
  let r;
  for (let round = 1; ; round++) {
    if (o.loop) console.log(`\n=== 第 ${round} 輪 ===`);
    r = await step(dir, o);
    if (!o.loop || r.stop || !r.ran) break;
    if (round >= max) {
      console.log(`\n已執行 ${max} 輪（--max），暫停。再執行 pgraph next --loop 繼續。`);
      break;
    }
  }
  return r.code;
}

async function runOne(argv) {
  const { values: o, positionals } = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS });
  if (o.help || !positionals[0]) {
    console.log(USAGE);
    return o.help ? 0 : 1;
  }
  const dir = projectDir(o.dir);
  return (await step(dir, o, positionals[0])).code;
}

module.exports = { next, runOne, plan, tokenize };
