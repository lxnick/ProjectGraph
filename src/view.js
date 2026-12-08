'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const { parseArgs } = require('node:util');
const { scan } = require('./state');
const { approve } = require('./approve');
const { FRAMEWORK_ROOT, STATE_DIR_NAME, PgError, toPosix } = require('./util');

const USAGE = `用法：pgraph view [專案目錄] [選項]

以瀏覽器檢視專案的流程圖、規格追溯與事件紀錄。只讀取，不會修改任何檔案。

選項：
  --port <n>        本機服務的埠號（預設 4747）
  --no-open         不要自動開啟瀏覽器
  --export <檔案>   不啟動服務，輸出一個內含資料的 HTML 快照（可以直接分享）
  -h, --help        顯示說明`;

const PAGE = path.join(FRAMEWORK_ROOT, 'viewer', 'index.html');

async function view(argv) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      port: { type: 'string', default: '4747' },
      'no-open': { type: 'boolean', default: false },
      export: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (o.help) {
    console.log(USAGE);
    return 0;
  }
  const dir = path.resolve(positionals[0] || '.');
  if (!fs.existsSync(path.join(dir, STATE_DIR_NAME, 'config.yaml'))) {
    throw new PgError(`${toPosix(dir)} 沒有安裝 Project Graph（找不到 ${STATE_DIR_NAME}/config.yaml）`);
  }

  if (o.export) {
    const out = path.resolve(o.export);
    fs.writeFileSync(out, snapshot(scan(dir)));
    console.log(`✔ 已輸出快照：${toPosix(out)}`);
    return 0;
  }

  const port = Number(o.port);
  // 寫入操作（核准）只接受本頁發出的請求：頁面內嵌一次性的 token，並檢查 Origin，
  // 避免其他網站利用瀏覽器對 127.0.0.1 送出請求。
  const token = crypto.randomBytes(24).toString('hex');
  const origin = `http://127.0.0.1:${port}`;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/approve') {
        if (req.method !== 'POST') return send(res, 405, 'text/plain; charset=utf-8', 'method not allowed');
        if (req.headers['x-pg-token'] !== token || (req.headers.origin && req.headers.origin !== origin)) {
          return send(res, 403, 'text/plain; charset=utf-8', 'forbidden');
        }
        let body = '';
        req.on('data', (c) => {
          body += c;
          if (body.length > 65536) req.destroy();
        });
        req.on('end', () => {
          try {
            const b = JSON.parse(body || '{}');
            const r = approve({ dir, id: String(b.id || ''), q: b.q ? String(b.q) : undefined, reject: b.action === 'REJECT', comment: b.comment ? String(b.comment) : undefined });
            console.log(`${r.action === 'APPROVE' ? '核准' : '不核准'}：${r.id} ${r.q}（${r.by}）`);
            send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true, ...r, logFile: toPosix(r.logFile) }));
          } catch (err) {
            send(res, err instanceof PgError ? 400 : 500, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: err.message }));
          }
        });
        return;
      }
      if (url.pathname === '/api/state') {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify(scan(dir)));
      } else if (url.pathname === '/' || url.pathname === '/index.html') {
        send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(PAGE, 'utf8').replace('<script id="pg-data"></script>', `<script id="pg-data">window.__PG_TOKEN__="${token}";</script>`));
      } else {
        send(res, 404, 'text/plain; charset=utf-8', 'not found');
      }
    } catch (err) {
      send(res, 500, 'text/plain; charset=utf-8', String(err && err.stack ? err.stack : err));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', (err) =>
      reject(err.code === 'EADDRINUSE' ? new PgError(`埠號 ${port} 已被使用，請改用 --port 指定其他埠號`) : err)
    );
    // 只綁定本機位址：狀態庫可能包含不該對外公開的內容
    server.listen(port, '127.0.0.1', resolve);
  });
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Project Graph viewer：${url}`);
  console.log(`專案：${toPosix(dir)}`);
  console.log('畫面每 3 秒自動更新；按 Ctrl+C 結束。');
  if (!o['no-open']) openBrowser(url);
  await new Promise(() => {}); // 持續執行，直到使用者按 Ctrl+C
  return 0;
}

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

/** 把資料嵌入頁面；把 `<` 轉義，避免內容中的 `</script>` 提前結束 script。 */
function snapshot(state) {
  const json = JSON.stringify(state).replace(/</g, '\\u003c');
  return fs.readFileSync(PAGE, 'utf8').replace('<script id="pg-data"></script>', `<script id="pg-data">window.__PG_STATE__=${json};</script>`);
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch {
    /* 開啟失敗時，使用者仍可手動開啟網址 */
  }
}

module.exports = { view, snapshot };
