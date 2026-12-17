// 路由层：文件操作（列表/重命名/新建/删除/批量删除/上传/下载/预览/主页）
const fs = require('fs');
const path = require('path');
const url = require('url');
const { WEBROOT, ADMIN } = require('../config');
const { USERS } = require('../state');
const { sr, sp, inScope, safeErr, mime, listDir } = require('../util');
const { parseMultipart } = require('../multipart');
const { mainPage } = require('../views/main');

const JSONH = { 'Content-Type': 'application/json' };

function serveFile(req, res, filePath, mimeType, extraHeaders) {
  let stat = fs.statSync(filePath), size = stat.size;
  if (res.socket) res.socket.setNoDelay(true);
  let range = req.headers['range'], stream;
  if (range) {
    let m = range.match(/bytes=(\d+)-(\d*)/);
    if (!m) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); return res.end(); }
    let start = parseInt(m[1], 10), end = m[2] ? parseInt(m[2], 10) : size - 1;
    if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); return res.end(); }
    if (end >= size) end = size - 1;
    let chunk = end - start + 1;
    let h = { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Accept-Ranges': 'bytes', 'Content-Length': chunk, 'Content-Type': mimeType };
    if (extraHeaders) for (let k in extraHeaders) h[k] = extraHeaders[k];
    res.writeHead(206, h);
    stream = fs.createReadStream(filePath, { start, end, highWaterMark: 1024 * 1024 });
  } else {
    if (res.socket) res.socket.setNoDelay(true);
    let h = { 'Content-Type': mimeType, 'Content-Length': size, 'Accept-Ranges': 'bytes' };
    if (extraHeaders) for (let k in extraHeaders) h[k] = extraHeaders[k];
    res.writeHead(200, h);
    stream = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
  }
  stream.on('error', e => { try { if (!res.headersSent) res.writeHead(500); res.end(); } catch (e2) {} });
  res.on('close', () => { if (!stream.destroyed) stream.destroy(); });
  return stream.pipe(res);
}

// /api/ls —— 目录列表（前端 ld() 动态刷新用）
function handleLs(req, res, q, uname) {
  let r = sr(q.path || '/'), a = sp(r, uname);
  if (!a || !fs.existsSync(a)) { res.writeHead(404, JSONH); return res.end(JSON.stringify({ err: '不存在' })); }
  let pg = parseInt(q.page) || 1, lm = parseInt(q.limit) || 50;
  let d = listDir(a, r, q.sort || 'name', q.order || 'asc', pg, lm);
  res.writeHead(200, JSONH);
  if (r === '/' && uname !== ADMIN) d.files.unshift({ name: '公共文件夹', isDir: true, size: '-', mtime: '', ico: '📂', mime: '', sSize: 0, sTime: 0 });
  return res.end(JSON.stringify({ ok: true, ...d }));
}

// /api/rename
function handleRename(req, res, uname) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b), a = sp(o.path || '/', uname);
      if (!a) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '无效路径' })); }
      let old = path.join(a, path.basename(o.old || '')), nw = path.join(a, path.basename(o.new || ''));
      if (!inScope(uname, old)) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '越权' })); }
      if (!fs.existsSync(old)) { res.writeHead(404, JSONH); return res.end(JSON.stringify({ err: '不存在' })); }
      if (fs.existsSync(nw)) { res.writeHead(409, JSONH); return res.end(JSON.stringify({ err: '已存在' })); }
      fs.renameSync(old, nw);
      res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

// /api/mkdir
function handleMkdir(req, res, uname) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b), a = sp(o.path || '/', uname);
      if (!a) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '无效路径' })); }
      let nd = path.join(a, path.basename(o.name || ''));
      if (!inScope(uname, nd)) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '越权' })); }
      if (fs.existsSync(nd)) { res.writeHead(409, JSONH); return res.end(JSON.stringify({ err: '已存在' })); }
      fs.mkdirSync(nd, { recursive: true });
      res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

// /api/del
function handleDel(req, res, uname) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b), a = sp(o.path, uname);
      if (!a || !fs.existsSync(a)) { res.writeHead(404, JSONH); return res.end(JSON.stringify({ err: '不存在' })); }
      let s = fs.statSync(a);
      if (s.isDirectory()) fs.rmSync(a, { recursive: true }); else fs.unlinkSync(a);
      res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

// /api/bdel —— 批量删除
function handleBdel(req, res, uname) {
  let b = ''; req.on('data', c => { b += c; }); req.on('end', () => {
    try {
      let o = JSON.parse(b), a = sp(o.path || '/', uname);
      if (!a) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '无效路径' })); }
      let cnt = 0;
      for (let n of o.names || []) {
        let f = path.join(a, path.basename(n));
        if (inScope(uname, f) && fs.existsSync(f)) {
          try {
            let s = fs.statSync(f);
            if (s.isDirectory()) fs.rmSync(f, { recursive: true }); else fs.unlinkSync(f);
            cnt++;
          } catch (e) {}
        }
      }
      res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true, count: cnt }));
    } catch (e) { res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

// /upload —— 普通表单上传（选文件/文件夹/拖拽）
function handleUpload(req, res, uname) {
  req.socket.setTimeout(0);
  parseMultipart(req, (err, parts) => {
    try {
      if (err || !parts || !parts.length) { res.writeHead(500, JSONH); return res.end(JSON.stringify({ err: (err && err.message) || '上传连接中断，请重试' })); }
      let base = '/';
      // 桌面客户端用 query 参数传 path（?path=xxx）；Web 端用 multipart 的 path 字段，两者都兼容
      try {
        let qp = (url.parse(req.url, true).query || {}).path;
        if (qp) base = String(qp).trim() || '/';
      } catch (e) {}
      for (let p of parts) if (p.name === 'path' && p.data) base = p.data.toString().trim() || '/';
      let safe = sp(base, uname);
      if (!safe) { res.writeHead(400, JSONH); return res.end(JSON.stringify({ err: '无效路径' })); }
      let cnt = 0, diskErr = null;
      for (let p of parts) {
        if (p.name === 'files' && p.filename) {
          if (p.fdError) { diskErr = '磁盘写入失败: ' + p.fdError; break; }
          let d = path.dirname(p.filename), n = path.basename(p.filename), destD = safe;
          if (d && d !== '.') { destD = path.join(safe, d); if (!fs.existsSync(destD)) fs.mkdirSync(destD, { recursive: true }); }
          let dest = path.join(destD, n);
          if (inScope(uname, dest)) {
            if (p.tmpPath && p.tmpWritten) { fs.copyFileSync(p.tmpPath, dest); cnt++; }
            else if (p.data && p.data.length > 0) { fs.writeFileSync(dest, p.data); cnt++; }
          }
        }
      }
      if (diskErr) { res.writeHead(507, JSONH); res.end(JSON.stringify({ err: diskErr })); }
      else { res.writeHead(200, JSONH); res.end(JSON.stringify({ ok: true, count: cnt, path: base })); }
    } catch (e) {
      res.writeHead(500, JSONH); res.end(JSON.stringify({ err: safeErr(e) }));
    } finally {
      for (let p of parts) { if (p.tmpPath) try { fs.unlinkSync(p.tmpPath); } catch (e) {} }
    }
  });
}

// /preview —— 文件预览
function handlePreview(req, res, q, uname) {
  let r = sr(q.path || '/'), a = sp(r, uname);
  if (!a || !fs.existsSync(a)) { res.writeHead(404); return res.end(); }
  let s = fs.statSync(a);
  if (s.isDirectory()) { res.writeHead(302, { Location: WEBROOT + '/?path=' + encodeURIComponent(r) }); return res.end(); }
  return serveFile(req, res, a, mime(path.extname(a).toLowerCase().slice(1)), { 'Cache-Control': 'private,max-age=3600' });
}

// /dl —— 文件下载
function handleDownload(req, res, q, uname) {
  let r = sr(q.path || '/'), a = sp(r, uname);
  if (!a || !fs.existsSync(a)) { res.writeHead(404); return res.end(); }
  let s = fs.statSync(a);
  if (s.isDirectory()) { res.writeHead(302, { Location: WEBROOT + '/?path=' + encodeURIComponent(r) }); return res.end(); }
  return serveFile(req, res, a, mime(path.extname(a).toLowerCase().slice(1)), { 'Content-Disposition': 'attachment; filename="' + encodeURIComponent(path.basename(a)) + '"', 'Cache-Control': 'private,max-age=3600' });
}

// / —— 主页（目录页）
function handleIndex(req, res, q, uname) {
  let r = sr(q.path || '/'), a = sp(r, uname);
  if (!a) { res.writeHead(400, { 'Content-Type': 'text/html;charset=utf-8' }); return res.end('<h1>无效路径</h1>'); }
  if (!fs.existsSync(a)) { res.writeHead(404, { 'Content-Type': 'text/html;charset=utf-8' }); return res.end('<h1>不存在</h1>'); }
  let sk = q.sort || 'name', so = q.order || 'asc', pg = parseInt(q.page) || 1, lm = parseInt(q.limit) || 50;
  let d = listDir(a, r, sk, so, pg, lm);
  res.writeHead(200, { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate', 'Pragma': 'no-cache', 'Expires': '0' });
  return res.end(mainPage(uname, r, d.files, sk, so, d.page, d.limit, d.total, d.hasMore, d.hasPrev, Object.keys(USERS)));
}

module.exports = { serveFile, handleLs, handleRename, handleMkdir, handleDel, handleBdel, handleUpload, handlePreview, handleDownload, handleIndex };
