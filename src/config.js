'use strict';

const fs = require('node:fs');

/**
 * 讀取 pgraph install 產生的 config.yaml。
 * 只支援它用到的子集：頂層 `key: value`、兩格縮排的巢狀區塊、`{}` / `[]` 空值、單雙引號字串。
 * 不需要完整的 YAML 解析器，也就不需要任何相依套件。
 */
function parseConfig(text) {
  const root = {};
  let block = null;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const m = /^(\s*)([\w-]+):\s*(.*)$/.exec(raw);
    if (!m) continue;
    const [, indent, key, rest] = m;
    const value = scalar(rest);
    if (indent.length === 0) {
      if (value === undefined) {
        root[key] = {};
        block = root[key];
      } else {
        root[key] = value;
        block = null;
      }
    } else if (block) {
      block[key] = value === undefined ? {} : value;
    }
  }
  return root;
}

function scalar(rest) {
  let s = rest.trim();
  if (s === '') return undefined;
  if (s.startsWith("'")) return s.slice(1, s.indexOf("'", 1));
  if (s.startsWith('"')) return s.slice(1, s.indexOf('"', 1));
  s = s.replace(/\s+#.*$/, '').trim();
  if (s === '{}') return {};
  if (s === '[]') return [];
  if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean);
  return s;
}

function readConfig(file) {
  return parseConfig(fs.readFileSync(file, 'utf8'));
}

/** 解析 Markdown 檔開頭的 front matter（`---` 區塊），同樣只支援簡單的 key: value。 */
function frontMatter(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text || '');
  if (!m) return {};
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const v = scalar(kv[2]);
    out[kv[1]] = v === undefined ? null : v;
  }
  return out;
}

module.exports = { parseConfig, readConfig, frontMatter };
