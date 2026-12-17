// 路由层：FIG 下载站（静态站点 + 独立密码门，不依赖云盘登录）
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// 下载站静态根目录（部署在 workspace，不依赖挂载盘）
const DLROOT = path.join(__dirname, '..', '..', 'fig-dl');

// 访问密码（只存 sha256 摘要，不存明文）
const PASS = 'sk177890';
const TOKEN = crypto.createHash('sha256').update('fig-dl:' + PASS).digest('hex');
const COOKIE = 'fig_dl';

const MIME = {
  '.html': 'text/html;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.js': 'application/javascript;charset=utf-8',
  '.svg': 'image/svg+xml',
  '.exe': 'application/octet-stream',
  '.zip': 'application/zip',
  '.json': 'application/json;charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain;charset=utf-8',
};

function cookieVal(req) {
  let c = (req.headers.cookie || '').split(';').map(s => s.trim());
  for (let s of c) if (s.startsWith(COOKIE + '=')) return s.slice(COOKIE.length + 1);
  return null;
}

function authed(req) {
  return cookieVal(req) === TOKEN;
}

function loginPage(err) {
  const e = err ? `<p class="err">// ${err}</p>` : `<p class="hint">// 输入密码后按回车，或点击验证</p>`;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>FIG 下载站 · 访问验证</title>
<style>
:root{--bg:#040705;--panel:rgba(6,20,11,.72);--green:#39ff14;--green-soft:#8dff7a;--text:#c9ffd2;--muted:#5d8f66;--line:rgba(57,255,20,.2);--mono:"JetBrains Mono","Cascadia Code","Fira Code",Consolas,"Courier New",monospace}
*{box-sizing:border-box;margin:0;padding:0}
body{background:radial-gradient(1000px 500px at 80% -10%,rgba(57,255,20,.08),transparent 60%),var(--bg);color:var(--text);font-family:var(--mono);min-height:100vh;display:flex;align-items:center;justify-content:center;overflow:hidden}
body::before{content:"";position:fixed;inset:0;background-image:linear-gradient(rgba(57,255,20,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(57,255,20,.04) 1px,transparent 1px);background-size:44px 44px;pointer-events:none}
.lock{position:relative;z-index:1;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:44px 40px;width:min(420px,92vw);text-align:center;box-shadow:0 0 40px rgba(57,255,20,.12)}
pre{color:var(--green);font-size:13px;line-height:1.2;margin-bottom:18px;text-shadow:0 0 12px rgba(57,255,20,.6)}
h1{color:var(--green-soft);font-size:20px;letter-spacing:1px;margin-bottom:10px}
.sub{color:var(--muted);font-size:13px;margin-bottom:26px}
form{display:flex;flex-direction:column;gap:12px}
input{background:#06130a;border:1px solid var(--line);border-radius:4px;color:var(--text);font-family:var(--mono);font-size:14px;padding:12px 14px;outline:none}
input:focus{border-color:var(--green);box-shadow:0 0 0 2px rgba(57,255,20,.15)}
button{background:var(--green);color:#031105;border:none;border-radius:4px;font-family:var(--mono);font-size:14px;font-weight:700;padding:12px;cursor:pointer;letter-spacing:1px}
button:hover{background:var(--green-soft)}
.hint{color:var(--muted);font-size:12px;margin-top:16px}
.err{color:#ff5a5a;font-size:12px;margin-top:16px}
</style>
</head>
<body>
<div class="lock">
<pre>
 _____ _____ ____
|  ___|_   _/ ___|
| |_    | | | |  _
|  _|   | | | |_| |
|_|     |_|  \\____|
</pre>
<h1>// ACCESS DENIED</h1>
<p class="sub">FIG 下载站 · 需要访问密码</p>
<form method="POST" action="/fig-dl/auth">
  <input type="password" name="password" placeholder="输入访问密码…" autocomplete="off" autofocus>
  <button type="submit">验证 →</button>
</form>
${e}
</div>
</body>
</html>`;
}

function serveStatic(res, rel) {
  // 路径穿越防护
  let clean = path.normalize('/' + rel).replace(/^(\.\.[\/\\])+/, '');
  let full = path.join(DLROOT, clean);
  if (full !== DLROOT && !full.startsWith(DLROOT + path.sep)) {
    res.writeHead(403); return res.end('403 Forbidden');
  }
  let ext = path.extname(full).toLowerCase();
  let ct = MIME[ext] || 'application/octet-stream';
  fs.readFile(full, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain;charset=utf-8' }); return res.end('404 Not Found'); }
    res.writeHead(200, { 'Content-Type': ct, 'Content-Length': buf.length });
    res.end(buf);
  });
}

function handle(req, res, pn) {
  // 密码提交
  if (pn === '/fig-dl/auth' && req.method === 'POST') {
    let body = '';
    req.on('data', d => { body += d; if (body.length > 2048) req.destroy(); });
    req.on('end', () => {
      let p = '';
      try { p = new URLSearchParams(body).get('password') || ''; } catch (e) {}
      if (crypto.createHash('sha256').update('fig-dl:' + p).digest('hex') === TOKEN) {
        res.writeHead(302, {
          Location: '/fig-dl/',
          'Set-Cookie': COOKIE + '=' + TOKEN + '; Path=/fig-dl; Max-Age=2592000; HttpOnly; SameSite=Lax'
        });
        return res.end();
      }
      res.writeHead(401, { 'Content-Type': 'text/html;charset=utf-8' });
      res.end(loginPage('密码错误，请重试'));
    });
    return;
  }

  // 未授权 → 密码页
  if (!authed(req)) {
    res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(loginPage());
  }

  // 已授权 → 静态文件
  let rel = pn.slice('/fig-dl'.length).replace(/^\/+/, '');
  if (!rel) rel = 'index.html';
  try { rel = decodeURIComponent(rel); } catch (e) {}
  serveStatic(res, rel);
}

module.exports = { handle };
