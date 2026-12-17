// 路由层：分片上传（断点续传）
const fs = require('fs');
const path = require('path');
const { CHUNKDIR } = require('../config');
const { sp, safeErr } = require('../util');
const { parseMultipart } = require('../multipart');

function handleUploadChunk(req, res) {
  req.socket.setTimeout(0);
  parseMultipart(req, (err, parts) => {
    try {
      if (err || !parts || !parts.length) { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: (err && err.message) || '上传中断' })); }
      let filename = '', uploadId = '', chunkIndex = -1, totalChunks = 0;
      for (let p of parts) {
        if (p.filename) continue;
        let v = p.data ? p.data.toString().trim() : '';
        if (p.name === 'filename') filename = v;
        else if (p.name === 'uploadId') uploadId = v;
        else if (p.name === 'chunkIndex') chunkIndex = parseInt(v, 10);
        else if (p.name === 'totalChunks') totalChunks = parseInt(v, 10);
      }
      if (!/^[A-Za-z0-9._-]{1,200}$/.test(uploadId)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '无效上传标识' })); }
      if (!(chunkIndex >= 0 && totalChunks > 0 && chunkIndex < totalChunks)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '无效分片序号' })); }
      let cp = null;
      for (let p of parts) { if (p.filename && p.name === 'chunk') { cp = p; break; } }
      if (!cp) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '缺少分片数据' })); }
      let dir = path.join(CHUNKDIR, uploadId);
      fs.mkdirSync(dir, { recursive: true });
      let dest = path.join(dir, String(chunkIndex));
      if (cp.tmpPath && cp.tmpWritten) { fs.renameSync(cp.tmpPath, dest); }
      else if (cp.data && cp.data.length > 0) { fs.writeFileSync(dest, cp.data); }
      else { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '分片数据为空' })); }
      console.log('[chunk] uid=' + uploadId + ' idx=' + chunkIndex + '/' + totalChunks);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, received: chunkIndex }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ err: safeErr(e) }));
    } finally {
      for (let p of parts) { if (p.tmpPath) try { fs.unlinkSync(p.tmpPath); } catch (e) {} }
    }
  });
}

function handleUploadStatus(req, res, q) {
  let uid = q.uploadId || '', total = parseInt(q.totalChunks, 10) || 0;
  if (!/^[A-Za-z0-9._-]{1,200}$/.test(uid)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '无效上传标识' })); }
  let dir = path.join(CHUNKDIR, uid), received = [];
  if (fs.existsSync(dir)) { for (let f of fs.readdirSync(dir)) { let n = parseInt(f, 10); if (!isNaN(n)) received.push(n); } }
  console.log('[status] uid=' + uid + ' total=' + total + ' received=' + received.length + ' -> ' + JSON.stringify(received));
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, received: received, totalChunks: total }));
}

function handleUploadComplete(req, res, uname) {
  let b = ''; req.on('data', c => { b += c; if (b.length > 1e6) req.destroy(); }); req.on('end', () => {
    try {
      let o = JSON.parse(b || '{}'), uid = o.uploadId || '', total = parseInt(o.totalChunks, 10) || 0;
      let base = o.path || '/', dirRel = o.dir || '', filename = o.filename || '';
      if (!/^[A-Za-z0-9._-]{1,200}$/.test(uid)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '无效上传标识' })); }
      if (total <= 0) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '无效分片总数' })); }
      let safe = sp(base, uname);
      if (!safe) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '无效路径' })); }
      let destD = safe;
      if (dirRel && dirRel !== '.') {
        destD = path.join(safe, dirRel);
        if (fs.existsSync(destD)) {
          if (!fs.statSync(destD).isDirectory()) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '目标目录「' + dirRel + '」已被同名文件占用，请先删除该文件再上传' })); }
        } else { fs.mkdirSync(destD, { recursive: true }); }
      }
      let dest = path.normalize(path.join(destD, path.basename(filename)));
      if (dest !== safe && !dest.startsWith(safe + path.sep)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '越权' })); }
      let dir = path.join(CHUNKDIR, uid);
      console.log('[complete] uid=' + uid + ' total=' + total + ' dirExists=' + fs.existsSync(dir));
      if (!fs.existsSync(dir)) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '分片不存在' })); }
      for (let i = 0; i < total; i++) { if (!fs.existsSync(path.join(dir, String(i)))) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '分片不完整，缺少第' + i + '片' })); } }
      let out = fs.openSync(dest, 'w');
      try { for (let i = 0; i < total; i++) { let data = fs.readFileSync(path.join(dir, String(i))); fs.writeSync(out, data); } } finally { fs.closeSync(out); }
      fs.rmSync(dir, { recursive: true, force: true });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    } catch (e) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ err: safeErr(e) })); }
  });
}

module.exports = { handleUploadChunk, handleUploadStatus, handleUploadComplete };
