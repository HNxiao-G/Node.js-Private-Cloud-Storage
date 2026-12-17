// 路由层：管理功能（用户管理 + 进程监控/重启/连接管理）
const fs = require('fs');
const os = require('os');
const cp = require('child_process');
const { ADMIN, VERSION, PORT, ROOT } = require('../config');
const { USERS, saveUsers, ACTIVE } = require('../state');
const { safeErr, F, dirSize, rootFor } = require('../util');

const JSONH = { 'Content-Type': 'application/json' };

// /api/users/add —— 添加用户 / 改管理员密码
function handleUserAdd(req, res) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b);
      if (!o.user || !o.pass) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '缺少参数' })); }
      if (o.user === ADMIN && o.pass) { USERS[ADMIN] = o.pass; saveUsers(); res.writeHead(200, JSONH); return res.end(JSON.stringify({ ok: true, msg: '管理员密码已更新' })); }
      USERS[o.user] = o.pass; saveUsers();
      let ud = rootFor(o.user); if (!fs.existsSync(ud)) fs.mkdirSync(ud, { recursive: true });
      res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

// /api/users/del —— 删除用户
function handleUserDel(req, res) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b);
      if (!o.user || o.user === ADMIN) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '不能删除管理员' })); }
      if (!USERS[o.user]) { res.writeHead(404, JSONH); return res.end(JSON.stringify({ err: '用户不存在' })); }
      delete USERS[o.user]; saveUsers(); res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

// /api/users —— 用户列表（带各用户占用空间）
function handleUserList(req, res) {
  let ulist = Object.keys(USERS).map(function (u) {
    let sz = '-'; try { sz = F(dirSize(rootFor(u))); } catch (e) {}
    return { user: u, isAdmin: u === ADMIN, size: sz };
  });
  res.writeHead(200, JSONH); return res.end(JSON.stringify(ulist));
}

// /api/admin/chpass —— 修改用户密码（含管理员）
function handleChpass(req, res) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b);
      if (!o.user || !o.pass) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '缺少参数' })); }
      if (!USERS[o.user]) { res.writeHead(404, JSONH); return res.end(JSON.stringify({ err: '用户不存在' })); }
      USERS[o.user] = o.pass; saveUsers();
      res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

// /api/sizes —— 各用户存储占用（桌面客户端仪表盘用）
function handleSizes(req, res) {
  let sizes = {};
  for (let u of Object.keys(USERS)) {
    try { sizes[u] = F(dirSize(rootFor(u))); } catch (e) { sizes[u] = '-'; }
  }
  res.writeHead(200, JSONH);
  return res.end(JSON.stringify({ ok: true, sizes: sizes }));
}

// /api/proc —— 进程监控
function handleProc(req, res) {
  let mem = process.memoryUsage(), uptime = process.uptime();
  let d = Math.floor(uptime / 86400), h = Math.floor((uptime % 86400) / 3600), m = Math.floor((uptime % 3600) / 60);
  let upStr = (d > 0 ? d + '天 ' : '') + (h > 0 ? h + '时 ' : '') + m + '分';
  let totalMem = os.totalmem(), usedPercent = (mem.rss / totalMem * 100).toFixed(1);
  let conns = 0; for (let [k, info] of ACTIVE) if (info.sock && !info.sock.destroyed) conns++;
  let cpu = 0;
  try {
    let pid = process.pid;
    let out = cp.execSync('ps -o %cpu= -p ' + pid).toString().trim();
    cpu = parseFloat(out) || 0;
  } catch (e) {}
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
  return res.end(JSON.stringify({ ok: true, pid: process.pid, uptime: upStr, memRSS: F(mem.rss), memHeap: F(mem.heapUsed), memPercent: usedPercent, conns: conns, cpu: cpu, version: VERSION, port: PORT, dataDir: ROOT, admin: ADMIN }));
}

// /api/restart —— 重启服务（systemd 会拉起）
function handleRestart(req, res) {
  res.writeHead(200, JSONH);
  res.end(JSON.stringify({ ok: true, msg: '重启中...3秒后刷新页面' }));
  setTimeout(() => { process.exit(0); }, 500);
}

// /api/ps —— 活跃连接列表
function handlePs(req, res) {
  let conns = [];
  for (let [k, info] of ACTIVE) {
    if (info.sock && info.sock.destroyed) continue;
    let dur = Math.floor((Date.now() - info.start) / 1000);
    let durStr = dur < 60 ? dur + '秒' : dur < 3600 ? Math.floor(dur / 60) + '分' + (dur % 60) + '秒' : Math.floor(dur / 3600) + '时' + Math.floor((dur % 3600) / 60) + '分';
    conns.push({ client: k, duration: durStr, durSec: dur });
  }
  conns.sort((a, b) => b.durSec - a.durSec);
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' });
  return res.end(JSON.stringify(conns));
}

// /api/kill —— 断开指定连接
function handleKill(req, res) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b), target = o.client;
      if (!target) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '未指定连接' })); }
      let info = ACTIVE.get(target);
      if (!info || !info.sock || info.sock.destroyed) { res.writeHead(404, JSONH); return res.end(JSON.stringify({ err: '连接不存在或已断开' })); }
      if (info.sock === req.socket) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '不能断开当前管理页面的连接，请用退出登录' })); }
      info.sock.destroy();
      res.writeHead(200, JSONH);
      res.end(JSON.stringify({ ok: true, msg: '已断开 ' + target }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

module.exports = { handleUserAdd, handleUserDel, handleUserList, handleChpass, handleSizes, handleProc, handleRestart, handlePs, handleKill };
