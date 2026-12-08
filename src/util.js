'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FRAMEWORK_ROOT = path.resolve(__dirname, '..');
const STATE_DIR_NAME = '.projectgraph';
const IGNORE_LINE = '.projectgraph/';

class PgError extends Error {
  constructor(message) {
    super(message);
    this.pgError = true;
  }
}

function frameworkVersion() {
  return JSON.parse(fs.readFileSync(path.join(FRAMEWORK_ROOT, 'package.json'), 'utf8')).version;
}

/** 轉成正斜線路徑，NEXT 指令與設定檔都使用這種格式，PowerShell 與 bash 都能接受。 */
function toPosix(p) {
  return p.replace(/\\/g, '/');
}

function samePath(a, b) {
  const norm = (p) => {
    const r = path.resolve(p);
    return process.platform === 'win32' ? r.toLowerCase() : r;
  };
  return norm(a) === norm(b);
}

/** 以 {{key}} 置換模板中的值。 */
function render(template, vars) {
  return template.replace(/\{\{(\w+)\}\}/g, (m, key) => (key in vars ? String(vars[key]) : m));
}

function readTemplate(name) {
  return fs.readFileSync(path.join(FRAMEWORK_ROOT, 'templates', name), 'utf8');
}

/** 附加一行文字；檔案結尾沒有換行時先補上。 */
function appendLine(file, line) {
  let prefix = '';
  if (fs.existsSync(file)) {
    const cur = fs.readFileSync(file, 'utf8');
    if (cur.length && !cur.endsWith('\n')) prefix = '\n';
  }
  fs.appendFileSync(file, `${prefix}${line}\n`);
}

function hasLine(file, line) {
  if (!fs.existsSync(file)) return false;
  const want = line.replace(/^\//, '').replace(/\/$/, '');
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .some((l) => l.trim().replace(/^\//, '').replace(/\/$/, '') === want);
}

function removeLine(file, line) {
  if (!fs.existsSync(file)) return false;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const kept = lines.filter((l) => l.trim() !== line);
  if (kept.length === lines.length) return false;
  fs.writeFileSync(file, kept.join('\n'));
  return true;
}

function isoNow() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function stamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
}

module.exports = {
  FRAMEWORK_ROOT,
  STATE_DIR_NAME,
  IGNORE_LINE,
  PgError,
  frameworkVersion,
  toPosix,
  samePath,
  render,
  readTemplate,
  appendLine,
  hasLine,
  removeLine,
  isoNow,
  stamp,
};
