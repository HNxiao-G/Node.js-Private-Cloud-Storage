// 工具层：转义、MIME、路径校验、目录列表等纯逻辑函数
const fs = require('fs');
const path = require('path');
const { ADMIN, ROOT, ADMIN_TOKEN } = require('./config');
const { SESS } = require('./state');

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function safeErr(e) {
  let m = { 'ENOENT': '文件不存在', 'EACCES': '权限不足', 'ENOSPC': '磁盘空间不足', 'EEXIST': '已存在', 'EISDIR': '是目录', 'ENOTDIR': '不是目录', 'ENAMETOOLONG': '文件名过长' };
  return m[e && e.code] || '操作失败';
}
function mime(e) {
  let m = { 'jpg': 'image/jpeg', 'png': 'image/png', 'gif': 'image/gif', 'webp': 'image/webp', 'mp4': 'video/mp4', 'mp3': 'audio/mpeg', 'pdf': 'application/pdf', 'txt': 'text/plain', 'zip': 'application/zip' }[e];
  return m || 'application/octet-stream';
}
function F(s) {
  if (!s) return '0B';
  let u = ['B', 'KB', 'MB', 'GB', 'TB'], i = Math.floor(Math.log(s) / Math.log(1024));
  return (s / Math.pow(1024, i)).toFixed(i ? 1 : 0) + u[i];
}
function I(n, d) {
  if (d) return '📁';
  let e = path.extname(n).toLowerCase();
  let m = { 'jpg': '🖼️', 'png': '🖼️', 'gif': '🖼️', 'mp4': '🎬', 'mp3': '🎵', 'pdf': '📄', 'txt': '📝', 'zip': '📦', 'js': '⚡', 'py': '🐍', 'html': '🌐', 'css': '🎨' };
  return m[e] || '📄';
}
function rootFor(u) {
  return u === ADMIN ? ROOT : path.join(ROOT, u);
}
function sp(p, u) {
  let b = rootFor(u || ADMIN);
  let raw = path.normalize('/' + (p || '/'));
  let pub = raw === '/公共文件夹' || raw.startsWith('/公共文件夹/');
  if (pub) {
    let sub = raw === '/公共文件夹' ? '' : raw.slice('/公共文件夹'.length);
    let pubBase = path.join(ROOT, '公共文件夹');
    let resolved = path.resolve(pubBase, '.' + path.normalize(sub || '/'));
    if (resolved !== pubBase && !resolved.startsWith(pubBase + path.sep)) return null;
    return resolved;
  }
  let resolved = path.resolve(b, '.' + raw);
  if (resolved !== b && !resolved.startsWith(b + path.sep)) return null;
  if (!fs.existsSync(b)) fs.mkdirSync(b, { recursive: true });
  return resolved;
}
function inScope(u, p) {
  let b = rootFor(u || ADMIN), pb = path.join(ROOT, '公共文件夹');
  return p === b || p.startsWith(b + path.sep) || p === pb || p.startsWith(pb + path.sep);
}
function sr(p) {
  let r = path.normalize('/' + (p || '/')).replace(/^(?:\.\.(\/|$))+/g, '/');
  if (!r.startsWith('/')) r = '/' + r;
  return r;
}
function auth(req) {
  let c = (req.headers.cookie || '').split(';').map(s => s.trim());
  for (let s of c) {
    if (s.startsWith('session=')) {
      let t = s.slice(8);
      if (SESS[t]) { SESS[t].t = Date.now(); return SESS[t].u; }
    }
  }
  return null;
}
// 桌面客户端管理端认证：X-Admin-Token 请求头（与 session cookie 独立）
function authAdmin(req) {
  if (!ADMIN_TOKEN) return false;
  let t = (req.headers['x-admin-token'] || '').trim();
  return t === ADMIN_TOKEN;
}
function dirSize(dir) {
  let s = 0;
  try {
    let e = fs.readdirSync(dir, { withFileTypes: true });
    for (let d of e) {
      let p = path.join(dir, d.name);
      if (d.isDirectory()) s += dirSize(p);
      else try { s += fs.statSync(p).size; } catch (e) {}
    }
  } catch (e) {}
  return s;
}
function listDir(abs, rel, sort, order, page, limit) {
  let e = fs.readdirSync(abs, { withFileTypes: true });
  let f = e.map(d => {
    let n = d.name, a = path.join(abs, n), D = d.isDirectory(), sz = 0, mt = '';
    try {
      let s = fs.statSync(a); sz = s.size; mt = s.mtime.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (e) {}
    return {
      name: n, isDir: D, size: D ? '-' : F(sz), mtime: mt, ico: I(n, D),
      mime: D ? '' : mime(path.extname(n).toLowerCase().slice(1)),
      sSize: sz,
      sTime: (() => { try { return fs.statSync(a).mtimeMs; } catch (e) { return 0; } })()
    };
  });
  f.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let c = 0;
    if (sort === 'size') c = a.sSize - b.sSize;
    else if (sort === 'time') c = a.sTime - b.sTime;
    else c = a.name.localeCompare(b.name, 'zh');
    return order === 'desc' ? -c : c;
  });
  let total = f.length, pg = page || 1, lm = limit || 50;
  if (lm < 1) lm = 50;
  let start = (pg - 1) * lm, end = start + lm, paged = f.slice(start, end);
  return { files: paged, path: rel, total: total, page: pg, limit: lm, hasMore: end < total, hasPrev: pg > 1 };
}

module.exports = { esc, safeErr, mime, F, I, rootFor, sp, inScope, sr, auth, authAdmin, dirSize, listDir };
