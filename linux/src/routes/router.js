// 路由层：主分发器（请求入口 → 按路径分发到各模块）
const url = require('url');
const http = require('http');
const { ADMIN } = require('../config');
const { USERS, ACTIVE } = require('../state');
const { auth, authAdmin } = require('../util');
const { loginPage } = require('../views/login');
const authRoutes = require('./auth');
const davRoutes = require('./dav');
const zipRoutes = require('./zip');
const filesRoutes = require('./files');
const chunkRoutes = require('./chunk');
const adminRoutes = require('./admin');
const dlRoutes = require('./downloads');

const JSONH = { 'Content-Type': 'application/json' };
const NO_CACHE = { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate', 'Pragma': 'no-cache', 'Expires': '0' };

const NAV_HTML = '<html><head><meta charset="utf-8"><title>服务导航</title></head><body style="background:#0a0b10;color:#e8e8e8;font-family:monospace;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h1>🦀 服务导航</h1><p style="margin-top:28px"><a href="/FIG%20cloud%20drive/" style="color:#00ff88;font-size:18px;text-decoration:none">📁 FIG cloud drive</a></p><p style="margin-top:16px"><a href="/fig-dl/" style="color:#00c8ff;font-size:18px;text-decoration:none">📥 FIG 下载站</a></p></div></body></html>';

// 桌面客户端管理端访问的管理 API（用 X-Admin-Token 认证，不依赖 session cookie）
function isAdminApi(pn) {
  return pn === '/api/proc' || pn === '/api/ps' || pn === '/api/sizes' || pn === '/api/restart' || pn === '/api/kill'
    || pn === '/api/admin/adduser' || pn === '/api/admin/deluser' || pn === '/api/admin/chpass'
    || pn === '/api/users' || pn === '/api/users/add' || pn === '/api/users/del';
}

function handleRequest(req, res) {
  // 1. 活跃连接追踪（进程监控面板用）
  let sock = req.socket;
  if (sock) {
    let k = (sock.remoteAddress || '').replace(/^::ffff:/, '') + ':' + (sock.remotePort || 0);
    if (!ACTIVE.has(k)) {
      ACTIVE.set(k, { client: k, start: Date.now(), sock: sock });
      sock.once('close', () => ACTIVE.delete(k));
    }
  }

  // 2. 解析路径与用户
  let pn = url.parse(req.url, true).pathname, q = url.parse(req.url, true).query, uname = auth(req);
  let adminOk = authAdmin(req);

  // 3. 基础路径剥离 + 根路径服务导航
  const BASE = '/FIG cloud drive';
  let _d; try { _d = decodeURIComponent(pn); } catch (e) { _d = pn; }
  let _stripped = false;
  if (_d === BASE || _d.startsWith(BASE + '/')) { _stripped = true; let _rest = _d.slice(BASE.length); pn = (_rest === '' || _rest === '/') ? '/' : _rest; }
  if (!_stripped && pn === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-cache' });
    return res.end(NAV_HTML);
  }

  // 4. Basic Auth（WebDAV 客户端用）
  if (!uname && req.headers['authorization']) {
    let m = req.headers['authorization'].match(/Basic\s+(.+)/);
    if (m) {
      let dec = Buffer.from(m[1], 'base64').toString();
      let [user, pass] = dec.split(':');
      if (USERS[user] && pass === USERS[user]) uname = user;
    }
  }

  // 4.5 下载站（独立密码门，不依赖云盘登录）
  if (pn === '/fig-dl' || pn.startsWith('/fig-dl/')) {
    dlRoutes.handle(req, res, pn);
    return;
  }

  // 5. /pub/ → 代理到 pub-server (9099)
  if (pn === '/pub' || pn.startsWith('/pub/')) {
    let pr = http.request({ hostname: '127.0.0.1', port: 9099, path: pn + (req.url.indexOf('?') >= 0 ? req.url.slice(req.url.indexOf('?')) : ''), method: req.method, headers: req.headers }, prr => {
      res.writeHead(prr.statusCode, prr.headers); prr.pipe(res);
    });
    pr.on('error', () => { res.writeHead(502); res.end('502'); });
    req.pipe(pr); return;
  }

  // 6. 未登录拦截（管理 API 带 X-Admin-Token 则放行）
  if (pn !== '/login' && !uname && !(adminOk && isAdminApi(pn))) {
    if (pn.startsWith('/api/') || pn === '/upload' || pn.startsWith('/api/zip')) { res.writeHead(401, JSONH); return res.end(JSON.stringify({ err: '未登录' })); }
    if (pn.startsWith('/dl') || pn.startsWith('/preview')) { res.writeHead(302, { Location: '/FIG%20cloud%20drive/login' }); return res.end(); }
    res.writeHead(200, NO_CACHE); return res.end(loginPage());
  }

  // 7. 主分发
  try {
    if (pn === '/login') { authRoutes.handleLogin(req, res); return; }
    if (pn === '/logout') { authRoutes.handleLogout(req, res); return; }
    if (pn.startsWith('/dav/') || pn === '/dav') { davRoutes.handleDav(req, res, pn, uname); return; }
    if (pn === '/api/zip') { zipRoutes.handleZip(req, res, q, uname); return; }
    if (pn === '/api/admin/adduser' && (uname === ADMIN || adminOk)) { adminRoutes.handleUserAdd(req, res); return; }
    if (pn === '/api/admin/deluser' && (uname === ADMIN || adminOk)) { adminRoutes.handleUserDel(req, res); return; }
    if (pn === '/api/admin/chpass' && (uname === ADMIN || adminOk)) { adminRoutes.handleChpass(req, res); return; }
    if (pn === '/api/sizes' && (uname === ADMIN || adminOk)) { adminRoutes.handleSizes(req, res); return; }
    if (pn === '/api/users/add' && (uname === ADMIN || adminOk)) { adminRoutes.handleUserAdd(req, res); return; }
    if (pn === '/api/users/del' && (uname === ADMIN || adminOk)) { adminRoutes.handleUserDel(req, res); return; }
    if (pn === '/api/users' && (uname === ADMIN || adminOk)) { adminRoutes.handleUserList(req, res); return; }
    if (pn === '/api/ls') { filesRoutes.handleLs(req, res, q, uname); return; }
    if (pn === '/api/rename') { filesRoutes.handleRename(req, res, uname); return; }
    if (pn === '/api/mkdir') { filesRoutes.handleMkdir(req, res, uname); return; }
    if (pn === '/api/del') { filesRoutes.handleDel(req, res, uname); return; }
    if (pn === '/api/bdel') { filesRoutes.handleBdel(req, res, uname); return; }
    if (pn === '/upload' && req.method === 'POST') { filesRoutes.handleUpload(req, res, uname); return; }
    if (pn === '/api/upload_chunk' && req.method === 'POST') { chunkRoutes.handleUploadChunk(req, res); return; }
    if (pn === '/api/upload_status') { chunkRoutes.handleUploadStatus(req, res, q); return; }
    if (pn === '/api/upload_complete' && req.method === 'POST') { chunkRoutes.handleUploadComplete(req, res, uname); return; }
    if (pn === '/preview') { filesRoutes.handlePreview(req, res, q, uname); return; }
    if (pn === '/dl') { filesRoutes.handleDownload(req, res, q, uname); return; }
    if (pn === '/' || pn === '') { filesRoutes.handleIndex(req, res, q, uname); return; }
    if (pn === '/api/proc' && (uname === ADMIN || adminOk)) { adminRoutes.handleProc(req, res); return; }
    if (pn === '/api/restart' && (uname === ADMIN || adminOk)) { adminRoutes.handleRestart(req, res); return; }
    if (pn === '/api/ps' && (uname === ADMIN || adminOk)) { adminRoutes.handlePs(req, res); return; }
    if (pn === '/api/kill' && (uname === ADMIN || adminOk) && req.method === 'POST') { adminRoutes.handleKill(req, res); return; }
    res.writeHead(404, JSONH); res.end(JSON.stringify({ err: 'Not Found' }));
  } catch (e) {
    console.error(e);
    try { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: 'Server Error' })); } catch (e2) {}
  }
}

module.exports = { handleRequest };
