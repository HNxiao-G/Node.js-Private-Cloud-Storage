// 路由层：WebDAV
const fs = require('fs');
const path = require('path');
const { sp, mime } = require('../util');

function handleDav(req, res, pn, uname) {
  let davPath = pn === '/dav' ? '/' : pn.slice(4);
  let abs = sp(decodeURIComponent(davPath), uname);
  if (!abs) { res.writeHead(400); return res.end(); }
  let parentDir = path.dirname(abs);
  if (!fs.existsSync(parentDir)) fs.mkdirSync(parentDir, { recursive: true });

  if (req.method === 'PROPFIND') {
    let depth = req.headers['depth'] || '1';
    let result = '<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">';
    try {
      if (!fs.existsSync(abs)) { res.writeHead(404); return res.end(); }
      let stat = fs.statSync(abs);
      let href = encodeURI('/dav' + davPath);
      result += '<D:response><D:href>' + href + '</D:href><D:propstat><D:prop>';
      if (stat.isDirectory()) {
        result += '<D:resourcetype><D:collection/></D:resourcetype>';
        result += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
        if (depth !== '0') {
          let entries = fs.readdirSync(abs, { withFileTypes: true });
          for (let e of entries) {
            let ep = encodeURI('/dav' + (davPath === '/' ? '' : davPath) + '/' + e.name);
            let es = fs.statSync(path.join(abs, e.name));
            result += '<D:response><D:href>' + ep + '</D:href><D:propstat><D:prop>';
            if (e.isDirectory()) result += '<D:resourcetype><D:collection/></D:resourcetype>';
            result += '<D:getcontentlength>' + (es.size || 0) + '</D:getcontentlength>';
            result += '<D:getlastmodified>' + es.mtime.toUTCString() + '</D:getlastmodified>';
            result += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
          }
        }
      } else {
        result += '<D:resourcetype></D:resourcetype>';
        result += '<D:getcontentlength>' + stat.size + '</D:getcontentlength>';
        result += '<D:getlastmodified>' + stat.mtime.toUTCString() + '</D:getlastmodified>';
        result += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
      }
    } catch (e) {}
    result += '</D:multistatus>';
    res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' });
    return res.end(result);
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) { res.writeHead(404); return res.end(); }
    let stat = fs.statSync(abs);
    let headers = { 'Content-Type': mime(path.extname(abs).toLowerCase().slice(1)), 'Content-Length': stat.size, 'Last-Modified': stat.mtime.toUTCString(), 'Cache-Control': 'no-cache' };
    if (req.method === 'HEAD') { res.writeHead(200, headers); return res.end(); }
    res.writeHead(200, headers);
    if (res.socket) res.socket.setNoDelay(true);
    return fs.createReadStream(abs, { highWaterMark: 1024 * 1024 }).pipe(res);
  }

  if (req.method === 'PUT') {
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    let tmpPath = abs + '.tmp_' + Date.now();
    let fd = fs.openSync(tmpPath, 'w'); let bytes = 0;
    req.on('data', c => { try { bytes += fs.writeSync(fd, c); } catch (e) {} });
    req.on('end', () => { try { fs.closeSync(fd); } catch (e) {} try { fs.renameSync(tmpPath, abs); } catch (e) { fs.copyFileSync(tmpPath, abs); fs.unlinkSync(tmpPath); } res.writeHead(201); res.end(); });
    req.on('error', () => { try { fs.closeSync(fd); } catch (e) {} try { fs.unlinkSync(tmpPath); } catch (e) {} });
    return;
  }

  if (req.method === 'DELETE') {
    if (!fs.existsSync(abs)) { res.writeHead(404); return res.end(); }
    let s = fs.statSync(abs);
    if (s.isDirectory()) fs.rmSync(abs, { recursive: true }); else fs.unlinkSync(abs);
    res.writeHead(204); return res.end();
  }

  if (req.method === 'MKCOL') {
    if (fs.existsSync(abs)) { res.writeHead(405); return res.end(); }
    fs.mkdirSync(abs, { recursive: true }); res.writeHead(201); return res.end();
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(200, { 'Allow': 'OPTIONS,PROPFIND,GET,HEAD,PUT,DELETE,MKCOL', 'DAV': '1,2', 'MS-Author-Via': 'DAV' });
    return res.end();
  }

  res.writeHead(405); return res.end();
}

module.exports = { handleDav };
