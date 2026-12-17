// 路由层：ZIP 打包下载（流式，不落临时文件）
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { sr, sp, safeErr } = require('../util');

function handleZip(req, res, q, uname) {
  let r = sr(q.path || '/'), a = sp(r, uname);
  if (!a) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '无效路径' })); }
  let names = (q.names || '').split(/[,\n]/).map(decodeURIComponent).filter(Boolean);
  if (!names.length && fs.existsSync(a) && fs.statSync(a).isDirectory()) names = [path.basename(a)];
  if (!names.length) { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ err: '未指定文件/文件夹' })); }
  let zipName = (names.length === 1 ? names[0] : 'download') + '.zip';
  try {
    let args = ['-r', '-'].concat(names);
    let zip = cp.spawn('zip', args, { cwd: a, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '', done = false, headersSent = false;
    let softTimer = setTimeout(() => { if (!done) { done = true; zip.kill('SIGKILL'); if (!headersSent) { res.writeHead(413, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ err: '内容过大，建议分多次打包下载' })); } else { res.destroy(); } } }, 300000);
    let hardTimer = setTimeout(() => { if (!done) { done = true; zip.kill('SIGKILL'); if (!headersSent) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ err: '压缩超时(10分钟)' })); } else { res.destroy(); } } }, 600000);
    zip.stderr.on('data', c => { stderr += c.toString(); if (stderr.length > 4096) stderr = stderr.slice(-2048); });
    zip.on('error', e => { if (done) return; done = true; clearTimeout(softTimer); clearTimeout(hardTimer); if (!headersSent) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ err: '压缩失败: ' + e.message })); } });
    zip.stdout.on('data', chunk => {
      if (done) return;
      if (!headersSent) {
        headersSent = true;
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + encodeURIComponent(zipName) + '"', 'Transfer-Encoding': 'chunked' });
      }
      res.write(chunk);
    });
    zip.on('close', code => {
      if (done) return; done = true; clearTimeout(softTimer); clearTimeout(hardTimer);
      if (!headersSent) {
        if (code !== 0) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ err: '压缩失败: ' + (stderr.trim() || '退出码 ' + code) })); return; }
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="' + encodeURIComponent(zipName) + '"', 'Transfer-Encoding': 'chunked' });
      }
      res.end();
    });
    req.on('close', () => { if (!done) { done = true; clearTimeout(softTimer); clearTimeout(hardTimer); zip.kill('SIGKILL'); } });
  } catch (e) { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ err: safeErr(e) })); }
}

module.exports = { handleZip };
