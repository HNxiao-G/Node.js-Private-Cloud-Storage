'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const { loadConfig } = require('./config');
const { createApp } = require('./routes');
const { startDiscovery } = require('./discovery');

const serverDir = path.resolve(__dirname, '..');
const cfg = loadConfig(serverDir);
const handler = createApp(cfg);
const server = http.createServer(handler);

server.timeout = 300000;
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.on('clientError', (error, socket) => {
  try { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); } catch (e) {}
});

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.error(`[错误] 端口 ${cfg.port} 已被占用，请关闭占用程序或在设置中更换端口。`);
  } else if (error && error.code === 'EACCES') {
    console.error(`[错误] 无权监听端口 ${cfg.port}，请更换端口。`);
  } else {
    console.error('[错误] 服务启动失败：' + (error && error.message ? error.message : error));
  }
  process.exitCode = 1;
  setTimeout(() => process.exit(1), 120);
});

const discoverySocket = startDiscovery(cfg);

server.listen(cfg.port, '0.0.0.0', () => {
  console.log('☁️ FIG 云盘 V6A 已启动');
  console.log('  版本: v' + cfg.version);
  console.log('  端口: ' + cfg.port);
  console.log('  管理员: ' + cfg.admin);
  console.log('  用户: ' + (Object.keys(cfg.users).join(', ') || '（尚未创建）'));
  console.log('  数据目录: ' + cfg.dataDir);
  if (cfg.externalUrl) console.log('  外网地址: ' + cfg.externalUrl);
  if (!Object.keys(cfg.users).length) {
    console.warn('[警告] 当前没有任何账户，请通过本地管理端创建管理员后再登录。');
  }
});

function cleanupTempFiles() {
  const started = Date.now();
  const tempDir = os.tmpdir();
  const cutoff = started - 6 * 60 * 60 * 1000;
  let removed = 0;
  try {
    for (const name of fs.readdirSync(tempDir)) {
      if (!name.startsWith('cloud_') && !name.startsWith('cloudzip_')) continue;
      const full = path.join(tempDir, name);
      try {
        const stat = fs.statSync(full);
        if (stat.isFile() && stat.mtimeMs < cutoff) {
          fs.unlinkSync(full);
          removed += 1;
        }
      } catch (e) {}
    }
  } catch (e) {}
  if (removed) console.log('🧹 清理过期临时文件: ' + removed + ' 个');
}

cleanupTempFiles();

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[系统] 收到 ${signal}，正在停止服务…`);
  try { discoverySocket.close(); } catch (e) {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (error) => {
  console.error('[未捕获异常]', error);
});
process.on('unhandledRejection', (error) => {
  console.error('[未处理 Promise]', error);
});
