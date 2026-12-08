'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readConfig, frontMatter } = require('./config');
const { fill, PROMPT, NEXT, ENGINES } = require('./engines');
const { toPosix } = require('./util');
const { annotate, parseApprovals } = require('./questions');
const { summarize, parseUsageLog } = require('./usage');

const FILES = ['brief', 'report', 'questions', 'decision', 'next'];
const KNOWN = ['MERGED', 'ACCEPTED', 'SKIPPED', 'CANCELLED', 'RUNNING', 'REVIEW', 'BLOCKED', 'FAIL', 'OK', 'READY', 'PLANNED', 'HOLD'];
const TERMINAL = new Set(['MERGED', 'ACCEPTED', 'SKIPPED', 'CANCELLED']);

function read(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function subdirs(dir, re) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && re.test(d.name))
      .map((d) => d.name)
      .sort((a, b) => num(a) - num(b));
  } catch {
    return [];
  }
}
const num = (s) => Number((/\d+/.exec(s) || [0])[0]);

/** 時間：`@秒數` 或 ISO 字串 → 毫秒。 */
function toMs(t) {
  if (!t) return null;
  if (t.startsWith('@')) return Number(t.slice(1)) * 1000;
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? null : ms;
}

function parseEvents(text) {
  return (text || '')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [t, id, status, ...rest] = line.split(/\s+/);
      return { t: toMs(t), id, status, text: rest.join(' '), raw: line };
    });
}

/** 從 Markdown 表格中，抓出第一欄是節點 ID 的列；以表頭判斷各欄的意義。 */
function parseTable(text, idRe) {
  const rows = {};
  let header = null;
  for (const line of (text || '').split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) {
      header = null;
      continue;
    }
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;
    if (!idRe.test(cells[0].replace(/`/g, ''))) {
      header = cells;
      continue;
    }
    const id = cells[0].replace(/`/g, '');
    const row = { id, title: cells[1] || '', cells };
    if (header) {
      header.forEach((h, i) => {
        if (/depends/i.test(h)) row.depends = cells[i];
        if (/REQ|涵蓋|covers/i.test(h)) row.covers = cells[i];
        if (/狀態|status/i.test(h)) row.statusText = cells[i];
      });
    }
    if (!row.statusText) row.statusText = cells[cells.length - 1];
    row.status = KNOWN.find((k) => row.statusText.toUpperCase().includes(k)) || null;
    rows[id] = row;
  }
  return rows;
}

function listOf(v) {
  if (Array.isArray(v)) return v;
  if (!v) return [];
  return String(v)
    .replace(/[[\]`]/g, '')
    .split(/[,、]/)
    .map((s) => s.replace(/（.*?）|\(.*?\)/g, '').trim())
    .filter(Boolean);
}

function readNode(dir, id, type, approvals = []) {
  const files = {};
  for (const f of FILES) {
    const t = read(path.join(dir, `${f}.md`));
    if (t !== null) files[f] = t;
  }
  const brief = frontMatter(files.brief);
  const report = frontMatter(files.report);
  const qs = annotate(id, files.questions, approvals);
  return {
    id,
    type,
    title: '',
    files,
    briefMeta: brief,
    reportMeta: report,
    reportStatus: report.status || null,
    depends: listOf(brief.depends_on),
    covers: listOf(brief.covers),
    review: brief.review === 'true',
    engine: brief.engine || report.engine || null,
    branch: brief.branch || report.branch || null,
    attempt: Number(report.attempt || brief.attempt || 1),
    unanswered: qs.filter((q) => !q.answered).length,
    approvals: qs.filter((q) => q.approval).map(({ round, q, title, answered, typedOnly, record }) => ({ round, q, title, answered, typedOnly, record })),
    hasDecision: Boolean(files.decision),
  };
}

function resolveStatus(node, planRow, lastEvent) {
  let s;
  if (planRow && TERMINAL.has(planRow.status)) s = planRow.status;
  else if (node.reportStatus) s = node.reportStatus.toUpperCase();
  else if (planRow && planRow.status) s = planRow.status;
  else s = node.files.brief ? 'READY' : 'PLANNED';
  if (lastEvent && lastEvent.status === 'RUNNING' && !TERMINAL.has(s)) s = 'RUNNING';
  return s;
}

/** 掃描狀態庫，組合出整張圖。只讀取，不修改任何檔案。 */
function scan(repoDir) {
  const state = path.join(repoDir, '.projectgraph');
  const cfg = readConfig(path.join(state, 'config.yaml'));
  const events = parseEvents(read(path.join(state, 'events.log')));
  const approvals = parseApprovals(read(path.join(state, 'approvals.log')));
  const last = {};
  for (const e of events) if (e.id) last[e.id] = e;
  const nodesDir = path.join(state, 'nodes');

  const control = ['INIT', 'DESIGN', 'MANAGE']
    .filter((id) => fs.existsSync(path.join(nodesDir, id)))
    .map((id) => {
      const n = readNode(path.join(nodesDir, id), id, id.toLowerCase(), approvals);
      n.title = { INIT: '初始化', DESIGN: '設計', MANAGE: '管理' }[id];
      n.status = resolveStatus(n, null, last[id]);
      return n;
    });

  const roadmap = parseTable(read(path.join(nodesDir, 'MANAGE', 'roadmap.md')), /^P\d+$/);
  const phaseIds = new Set([...subdirs(nodesDir, /^P\d+$/), ...Object.keys(roadmap)]);
  const phases = [...phaseIds]
    .sort((a, b) => num(a) - num(b))
    .map((pid) => {
      const pdir = path.join(nodesDir, pid);
      const p = readNode(pdir, pid, 'phase', approvals);
      const row = roadmap[pid];
      p.title = row ? row.title.replace(/`/g, '') : '';
      if (!p.covers.length && row) p.covers = listOf(row.covers);
      p.status = resolveStatus(p, row, last[pid]);
      p.plan = read(path.join(pdir, 'plan.md'));
      p.summary = read(path.join(pdir, 'summary.md'));
      if (p.plan !== null) p.files.plan = p.plan;
      if (p.summary !== null) p.files.summary = p.summary;
      const plan = parseTable(p.plan, /^P\d+\.T\d+$/);
      const phaseDecision = frontMatter(read(path.join(pdir, 'decision.md')));
      const coveredByPhaseDecision = new Set(listOf(phaseDecision.nodes));

      const taskIds = new Set([...subdirs(pdir, /^T\d+$/).map((t) => `${pid}.${t}`), ...Object.keys(plan)]);
      p.tasks = [];
      for (const tid of [...taskIds].sort((a, b) => num(a.split('.')[1]) - num(b.split('.')[1]))) {
        const tdir = path.join(pdir, tid.split('.')[1]);
        const t = readNode(tdir, tid, 'task', approvals);
        const prow = plan[tid];
        t.title = prow ? prow.title.replace(/`/g, '') : '';
        if (!t.depends.length && prow) t.depends = listOf(prow.depends);
        if (!t.covers.length && prow) t.covers = listOf(prow.covers);
        t.depends = t.depends.map((d) => (d.includes('.') ? d : `${pid}.${d}`));
        t.status = resolveStatus(t, prow, last[tid]);
        t.hasDecision = t.hasDecision || coveredByPhaseDecision.has(tid);
        p.tasks.push(t);
        for (const r of subdirs(tdir, /^R\d+$/)) {
          const rid = `${tid}.${r}`;
          const rn = readNode(path.join(tdir, r), rid, 'review', approvals);
          rn.title = '覆核';
          rn.depends = [tid];
          rn.status = resolveStatus(rn, null, last[rid]);
          p.tasks.push(rn);
        }
      }
      return p;
    });

  // ---- 規格總表與追溯 ----
  const repo = cfg.repo || toPosix(repoDir);
  const specText = read(path.join(repoDir, 'SPECS.md'));
  const reqRows = parseTable(specText, /^REQ-\d+$/);
  const allTasks = phases.flatMap((p) => p.tasks.filter((t) => t.type === 'task'));
  const reqs = Object.values(reqRows).map((r) => ({
    id: r.id,
    title: r.title.replace(/`/g, ''),
    version: r.cells[2] || '',
    status: (r.cells[3] || '').trim(),
    summary: r.cells[4] || '',
    coveredBy: allTasks.filter((t) => t.covers.includes(r.id)).map((t) => ({ id: t.id, status: t.status })),
  }));

  // ---- 等待 Owner 的事項與可以執行的節點 ----
  const all = [...control, ...phases, ...phases.flatMap((p) => p.tasks)];
  const command = (n) => launchCommand(n, cfg, state);
  const pending = { answer: [], decide: [], runnable: [] };
  for (const n of all) {
    if (n.unanswered && n.status === 'BLOCKED') {
      pending.answer.push({ id: n.id, count: n.unanswered, approvals: n.approvals.filter((q) => !q.answered), file: toPosix(path.join(state, nodePath(n.id), 'questions.md')), command: command(n) });
    }
    if (n.status === 'FAIL' && !n.hasDecision) {
      const parent = n.id.split('.').slice(0, -1).join('.') || 'MANAGE';
      pending.decide.push({ id: n.id, file: toPosix(path.join(state, nodePath(n.id), 'decision.md')), then: parent });
    }
    if (n.status === 'READY' && n.files.brief && !n.files.report && n.type !== 'phase') {
      pending.runnable.push({ id: n.id, command: command(n) });
    }
  }
  const lastFinished = [...events].reverse().find((e) => e.id && e.status !== 'RUNNING' && all.some((n) => n.id === e.id));
  const lastNode = lastFinished && all.find((n) => n.id === lastFinished.id);

  return {
    generatedAt: Date.now(),
    project: {
      name: path.basename(repoDir),
      repo,
      state: toPosix(state),
      base: cfg.base_branch,
      profile: cfg.profile,
      adoption: cfg.adoption,
      version: cfg.framework && cfg.framework.version,
      mode: cfg.mode,
    },
    control,
    phases,
    reqs,
    specFound: specText !== null,
    events,
    pending,
    usage: summarize(parseUsageLog(read(path.join(state, 'usage.log')))),
    budget: cfg.budget && typeof cfg.budget === 'object' ? cfg.budget : null,
    lastNext: lastNode && lastNode.files.next ? { id: lastNode.id, text: lastNode.files.next } : null,
  };
}

function nodePath(id) {
  return path.join('nodes', ...id.split('.'));
}

/** 依協定第 7 節組合啟動指令。 */
function launchCommand(n, cfg, state) {
  const { cwd, run } = launchParts(n, cfg, state);
  return fill(cfg.next || NEXT, { cwd, run });
}

/** 啟動一個節點所需的工作目錄、引擎與指令（pgraph next 直接執行它，不經過 NEXT 的文字）。 */
function launchParts(n, cfg, state) {
  const type = n.type;
  const engine = n.engine || (cfg.defaults && cfg.defaults[type]) || 'claude';
  const wt = cfg.worktree_dir || toPosix(path.join(state, 'worktrees'));
  let cwd = cfg.repo;
  if (type === 'phase' || type === 'task') cwd = `${wt}/${(n.branch || `pg/${n.id}`).replace(/^pg\//, '')}`;
  if (type === 'review') cwd = `${wt}/${n.id.split('.').slice(0, 2).join('.')}`;
  const st = cfg.state_dir || toPosix(state);
  const prompt = fill(cfg.prompt || PROMPT, { id: n.id, state: st });
  let run = fill((cfg.engines && cfg.engines[engine]) || ENGINES[engine] || ENGINES.claude, { prompt, state: st });
  if (engine === 'claude' && cfg.commands && typeof cfg.commands === 'object') {
    for (const c of Object.values(cfg.commands)) if (c) run += ` "Bash(${c}:*)"`;
  }
  return { cwd, run, engine };
}

/** 某個節點的啟動指令（pgraph approve 用）。 */
function launch(repoDir, id) {
  const st = scan(repoDir);
  const n = [...st.control, ...st.phases, ...st.phases.flatMap((p) => p.tasks)].find((x) => x.id === id);
  if (!n) return '';
  return launchCommand(n, readConfig(path.join(repoDir, '.projectgraph', 'config.yaml')), path.join(repoDir, '.projectgraph'));
}

module.exports = { scan, launch, launchParts, parseTable, parseEvents, toMs, readConfigOf: (dir) => readConfig(path.join(dir, ".projectgraph", "config.yaml")) };
