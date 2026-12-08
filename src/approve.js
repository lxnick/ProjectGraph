'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { git } = require('./git');
const { annotate, parseApprovals } = require('./questions');
const { STATE_DIR_NAME, PgError, toPosix } = require('./util');

const USAGE = `用法：pgraph approve <節點 ID> [Q編號] [選項]

以 Owner 身分核准（或不核准）節點提出的核准題（標題含 [核准] 的問題），
並在 .projectgraph/approvals.log 記錄核准者（取自 git 的 user.name 與 user.email）。

選項：
  --reject            不核准（需要同時提供 --comment 說明原因）
  --comment <文字>    附上意見
  -C, --dir <目錄>    專案目錄（預設為目前目錄）
  -h, --help          顯示說明

範例：
  pgraph approve MANAGE
  pgraph approve DESIGN Q1 --comment "A2 改用半形分號"
  pgraph approve MANAGE --reject --comment "先處理 Q2 的問題"`;

async function approveCli(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      reject: { type: 'boolean', default: false },
      comment: { type: 'string' },
      dir: { type: 'string', short: 'C', default: '.' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (o.help || !positionals[0]) {
    console.log(USAGE);
    return o.help ? 0 : 1;
  }
  const result = approve({ dir: path.resolve(o.dir), id: positionals[0], q: positionals[1], reject: o.reject, comment: o.comment });
  console.log(`✔ ${result.id} ${result.q}（第 ${result.round} 輪）：${result.action === 'APPROVE' ? '核准' : '不核准'}`);
  console.log(`  核准者：${result.by}`);
  console.log(`  已記錄於 ${toPosix(result.logFile)}`);
  console.log(`\n下一步：重新執行 ${result.id}\n\n  ${result.next}\n`);
  return 0;
}

function identity(dir) {
  const name = git(dir, ['config', 'user.name']).out;
  const email = git(dir, ['config', 'user.email']).out;
  if (!name || !email) throw new PgError('git 尚未設定 user.name / user.email，無法記錄核准者。');
  return `${name} <${email}>`;
}

/** 核准或不核准一題；pgraph view 也呼叫這個函式。 */
function approve({ dir, id, q, reject = false, comment }) {
  const state = path.join(dir, STATE_DIR_NAME);
  if (!fs.existsSync(path.join(state, 'config.yaml'))) throw new PgError(`${toPosix(dir)} 沒有安裝 Project Graph`);
  if (!/^(INIT|DESIGN|MANAGE|P\d+(\.T\d+(\.R\d+)?)?)$/.test(id)) throw new PgError(`節點 ID 格式不正確：${id}`);
  const qFile = path.join(state, 'nodes', ...id.split('.'), 'questions.md');
  if (!fs.existsSync(qFile)) throw new PgError(`${id} 沒有 questions.md`);
  if (reject && !comment) throw new PgError('不核准時請用 --comment 說明原因，節點會依照你的意見處理。');

  const logFile = path.join(state, 'approvals.log');
  const approvals = parseApprovals(fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '');
  let text = fs.readFileSync(qFile, 'utf8');
  const pending = annotate(id, text, approvals).filter((x) => x.approval && !x.answered);
  if (!pending.length) throw new PgError(`${id} 沒有等待核准的問題（核准題的標題需含 [核准]）。`);

  let target;
  if (q) {
    const want = q.toUpperCase();
    target = pending.filter((x) => x.q === want).pop();
    if (!target) throw new PgError(`${id} 沒有等待核准的 ${want}。等待核准的有：${pending.map((x) => `${x.q}（第 ${x.round} 輪）`).join('、')}`);
  } else if (pending.length === 1) {
    target = pending[0];
  } else {
    throw new PgError(`${id} 有多題等待核准，請指定題號：\n${pending.map((x) => `    ${x.q}（第 ${x.round} 輪）${x.title}`).join('\n')}`);
  }

  const by = identity(dir);
  const t = `@${Math.floor(Date.now() / 1000)}`;
  const action = reject ? 'REJECT' : 'APPROVE';
  // 檔案中已經手寫的回答，沒有另外提供意見時，保留成意見
  const note = comment || (target.answer && !/^(同意|核准|通過|ok|yes)$/i.test(target.answer) ? target.answer : '');
  const answer = `> A: ${reject ? '不核准' : '同意'}${note ? `：${note}` : ''}（pgraph approve：${by}，${t}）`;

  const lines = text.split(/\r?\n/);
  if (target.answerLine === null) throw new PgError(`${id} ${target.q} 找不到回答欄（> A:）`);
  lines[target.answerLine] = answer;
  text = lines.join('\n');
  fs.writeFileSync(qFile, text);

  const esc = (s) => s.replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
  fs.appendFileSync(logFile, `${t} ${id} r${target.round} ${target.q} ${action} by="${esc(by)}"${note ? ` comment="${esc(note)}"` : ''}\n`);
  fs.appendFileSync(path.join(state, 'events.log'), `${t} ${id} ${action} q=${target.q} round=${target.round} by=owner\n`);

  // 只 commit 這兩個檔案，留下可追查的歷史（作者是 git 設定的 Owner）
  const rel = (f) => toPosix(path.relative(state, f));
  git(state, ['add', '--', rel(logFile), rel(qFile)]);
  git(state, ['commit', '-q', '-m', `approve: ${id} ${target.q} ${action}`, '--', rel(logFile), rel(qFile)]);

  const { launch } = require('./state');
  return { id, q: target.q, round: target.round, action, by, logFile, next: launch(dir, id) };
}

module.exports = { approveCli, approve };
