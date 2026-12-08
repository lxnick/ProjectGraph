'use strict';

/**
 * questions.md 與 approvals.log 的解析。
 *
 * questions.md：`## 第 N 輪` 分隔輪次；`### Q<n>. 標題` 是一題，標題含 `[核准]` 的是核准題；
 * 每題的第一個 `> A:` 是回答欄。
 *
 * approvals.log：只由 pgraph approve（或 pgraph view）寫入，一行一筆：
 *   @<秒數> <節點 ID> r<輪次> Q<n> APPROVE|REJECT by="<姓名> <email>" comment="<意見>"
 * 核准題只有在 approvals.log 中有對應紀錄時才算數。
 */

const APPROVAL_MARK = /\[核准\]|【核准】/;

function parseQuestions(text) {
  const lines = (text || '').split(/\r?\n/);
  const qs = [];
  let round = 1;
  let cur = null;
  lines.forEach((line, i) => {
    const r = /^##\s*第\s*(\d+)\s*輪/.exec(line);
    if (r) {
      round = Number(r[1]);
      cur = null;
      return;
    }
    const h = /^###\s*(Q\d+)\s*[.．、:：]?\s*(.*)$/.exec(line);
    if (h) {
      cur = { round, q: h[1], title: h[2].trim(), approval: APPROVAL_MARK.test(h[2]), answerLine: null, answer: null };
      qs.push(cur);
      return;
    }
    const a = /^>\s*A:(.*)$/.exec(line);
    if (a && cur && cur.answerLine === null) {
      cur.answerLine = i;
      cur.answer = a[1].trim();
    }
  });
  return qs;
}

function parseApprovals(text) {
  return (text || '')
    .split(/\r?\n/)
    .map((line) => {
      const m = /^(\S+)\s+(\S+)\s+r(\d+)\s+(Q\d+)\s+(APPROVE|REJECT)\s+by="([^"]*)"(?:\s+comment="((?:[^"\\]|\\.)*)")?/.exec(line);
      if (!m) return null;
      return { t: m[1], id: m[2], round: Number(m[3]), q: m[4], action: m[5], by: m[6], comment: (m[7] || '').replace(/\\"/g, '"') };
    })
    .filter(Boolean);
}

function recordFor(approvals, id, q) {
  return approvals.filter((a) => a.id === id && a.round === q.round && a.q === q.q).pop() || null;
}

/** 每一題的狀態：answered（一般題有回答，或核准題有紀錄）。 */
function annotate(id, questionsText, approvals) {
  return parseQuestions(questionsText).map((q) => {
    const rec = q.approval ? recordFor(approvals, id, q) : null;
    const answered = q.approval ? Boolean(rec) : Boolean(q.answer);
    return { ...q, record: rec, answered, typedOnly: q.approval && !rec && Boolean(q.answer) };
  });
}

module.exports = { parseQuestions, parseApprovals, recordFor, annotate, APPROVAL_MARK };
