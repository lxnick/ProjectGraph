'use strict';

const { frameworkVersion, PgError } = require('./util');

const COMMANDS = {
  install: () => require('./install').install,
  doctor: () => require('./doctor').doctor,
  uninstall: () => require('./uninstall').uninstall,
  view: () => require('./view').view,
  approve: () => require('./approve').approveCli,
  next: () => require('./next').next,
  run: () => require('./next').runOne,
};

const HELP = `Project Graph ${frameworkVersion()}

用法：pgraph <指令> [選項]

指令：
  install [目錄]     把 Project Graph 安裝到目標專案（預設為目前目錄）
  doctor [目錄]      檢查執行環境與安裝狀態
  uninstall [目錄]   還原安裝時做的變更
  view [目錄]        以瀏覽器檢視流程圖、規格追溯與事件紀錄（--export 輸出 HTML 快照）
  approve <節點> [Q]  以 Owner 身分核准（--reject 不核准），記錄核准者
  next [目錄]        判斷下一步並直接執行節點（--loop 持續執行到需要 Owner 為止）
  run <節點>         直接執行指定的節點
  version            顯示版本

各指令加上 --help 可以看到詳細選項。`;

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(HELP);
    return 0;
  }
  if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
    console.log(frameworkVersion());
    return 0;
  }
  const load = COMMANDS[cmd];
  if (!load) throw new PgError(`未知的指令：${cmd}\n\n${HELP}`);
  return load()(rest);
}

module.exports = { main };
