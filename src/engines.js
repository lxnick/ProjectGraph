'use strict';

/**
 * 各引擎的 headless 啟動指令。
 *
 * - 已在 Claude Code 2.1.339 與 codex-cli 0.167.0 確認參數存在。
 * - Claude 的 --add-dir 與 --allowedTools 接受多個值，提示詞必須緊接在 -p 之後，
 *   否則會被當成這些參數的值。
 * - NEXT 指令以 `;` 串接，Windows PowerShell 5.1 不支援 `&&`。
 * - 提示詞使用 ASCII，避免不同 console 編碼造成亂碼；節點輸出的語言由 config.yaml 的 language 決定。
 */
const ENGINES = {
  claude: 'claude -p "{prompt}" --permission-mode acceptEdits --add-dir "{state}" --allowedTools "Bash(git:*)"',
  // Windows 上 -s workspace-write 實際上無法寫入（read-only sandbox）；--approve-for-me 使用
  // workspace-write 沙箱，並把需要授權的動作交給 Codex 的自動審查（0.167 實測可以寫檔與 git commit）
  codex: 'codex exec "{prompt}" --approve-for-me --add-dir "{state}"',
};

const PROMPT = 'Execute Project Graph node {id} per {state}/PROTOCOL.md';
const NEXT = 'cd "{cwd}"; {run}';

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}

function nextCommand({ engine, cwd, state, id }) {
  const template = ENGINES[engine];
  if (!template) throw new Error(`未知的引擎：${engine}`);
  const prompt = fill(PROMPT, { id, state });
  const run = fill(template, { prompt, state });
  return fill(NEXT, { cwd, run });
}

module.exports = { ENGINES, PROMPT, NEXT, fill, nextCommand };
