// 云盘入口：加载各模块 → 启动 HTTP 服务
const http = require('http');
const fs = require('fs');
const path = require('path');
const { PORT, TMPDIR, ADMIN } = require('./src/config');
const { USERS } = require('./src/state');
const { handleRequest } = require('./src/routes/router');

const server = http.createServer(handleRequest);
server.timeout = 120000;
server.headersTimeout = 70000;
server.requestTimeout = 0;

// 启动前清理旧临时文件
let t0 = Date.now();
try {
  let cleaned = 0;
  for (let f of fs.readdirSync(TMPDIR)) {
    if (f.startsWith('cloud_') || f.startsWith('cloudzip_')) {
      let fp = path.join(TMPDIR, f);
      try { fs.unlinkSync(fp); cleaned++; } catch (e) {}
    }
  }
  if (cleaned > 0) console.log('🧹 清理旧临时文件:' + cleaned + '个 (' + (Date.now() - t0) + 'ms)');
} catch (e) {}

server.timeout = 300000;
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.listen(PORT, '::', () => {
  console.log('☁️ 云盘 V6A 已启动,端口:' + PORT + ',管理员:' + ADMIN + ',账号:' + Object.keys(USERS).join(','));
});
