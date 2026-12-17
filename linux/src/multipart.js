// 上传层：multipart 流式解析（大文件落盘到临时文件，避免 OOM）
const fs = require('fs');
const path = require('path');
const { TMPDIR } = require('./config');

function parseMultipart(req, cb) {
  let ct = req.headers['content-type'] || '', m = ct.match(/boundary=([^;]+)/);
  if (!m) return cb(Error('no boundary'));
  let b = m[1], buf = Buffer.alloc(0), state = 0, parts = [], cur = null, totalBytes = 0;
  const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
  let BS = Buffer.from('--' + b), BP = Buffer.from('\r\n--' + b), BE = Buffer.from('\r\n--' + b + '--'), HE = Buffer.from('\r\n\r\n');
  let BUFSIZE = 65536;
  function flushCur() {
    if (cur && cur.fd != null) { try { fs.closeSync(cur.fd); } catch (e) {} cur.fd = null; }
    if (cur && cur.tmpPath) cur.tmpWritten = true;
  }
  function step() {
    for (let i = 0; i < 500 && state !== 3; i++) {
      if (state === 0) { let j = buf.indexOf(BS); if (j < 0) break; buf = buf.subarray(j + BS.length); if (buf[0] === 13 && buf[1] === 10) buf = buf.subarray(2); state = 1; }
      if (state === 1) {
        let j = buf.indexOf(HE); if (j < 0) break;
        let h = buf.subarray(0, j).toString(); buf = buf.subarray(j + 4);
        let cd = h.match(/Content-Disposition:\s*form-data;\s*name="([^"]+)"(?:;\s*filename="([^"]+)")?/);
        let fn = cd ? cd[2] || '' : '';
        cur = { name: cd ? cd[1] : '', filename: fn, chunks: [], fd: null, tmpPath: null, tmpWritten: false, fdError: false }; parts.push(cur);
        if (fn) {
          cur.tmpPath = path.join(TMPDIR, 'cloud_' + Date.now() + '_' + Math.random().toString(36).slice(2) + '.tmp');
          try { cur.fd = fs.openSync(cur.tmpPath, 'w'); } catch (e) { cur.fd = null; cur.fdError = e.message; }
        }
        state = 2;
      }
      if (state === 2) {
        let j = buf.indexOf(BP), k = buf.indexOf(BE), e = -1, f = false;
        if (j >= 0 && (k < 0 || j < k)) { e = j; } else if (k >= 0) { e = k; f = true; }
        if (e < 0) {
          if (cur && cur.fd != null) { try { fs.writeSync(cur.fd, buf); } catch (e) {} buf = Buffer.alloc(0); }
          else if (cur && cur.chunks) { cur.chunks.push(Buffer.from(buf)); buf = Buffer.alloc(0); }
          else { buf = Buffer.alloc(0); }
          break;
        }
        if (e > 0 && cur) {
          if (cur.fd != null) try { fs.writeSync(cur.fd, buf.subarray(0, e)); } catch (e) {}
          else if (cur.chunks) cur.chunks.push(Buffer.from(buf.subarray(0, e)));
        }
        buf = buf.subarray(e);
        if (f) { flushCur(); state = 3; break; }
        if (buf.length >= BP.length && buf.subarray(0, BP.length).equals(BP)) buf = buf.subarray(BP.length);
        if (buf[0] === 13 && buf[1] === 10) buf = buf.subarray(2);
        flushCur(); state = 1;
      }
    }
    if (buf.length > BUFSIZE * 4) buf = buf.subarray(buf.length - BUFSIZE);
  }
  req.on('data', c => {
    totalBytes += c.length;
    if (totalBytes > MAX_UPLOAD) { req.destroy(); return cb(Error('上传超过2GB限制')); }
    buf = Buffer.concat([buf, c]); step();
  });
  req.on('end', () => {
    if (state === 2 && cur && buf.length > 0) {
      if (cur.fd != null) { try { fs.writeSync(cur.fd, buf); } catch (e) {} }
      else if (cur.chunks) cur.chunks.push(Buffer.from(buf));
    }
    buf = Buffer.alloc(0); flushCur();
    for (let p of parts) {
      if (p.tmpPath && p.tmpWritten) { p.chunks = null; }
      else if (p.chunks && p.chunks.length > 0) { p.data = Buffer.concat(p.chunks); p.chunks = null; }
      else if (p.chunks) p.data = Buffer.alloc(0);
    }
    cb(null, parts);
  });
  req.on('error', e => {
    flushCur();
    for (let p of parts) if (p.tmpPath) try { fs.unlinkSync(p.tmpPath); } catch (e2) {}
    cb(e, parts);
  });
}

module.exports = { parseMultipart };
