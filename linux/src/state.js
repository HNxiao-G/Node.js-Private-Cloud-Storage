// 状态层：用户表、Session、活跃连接等运行时共享状态（单例）
const fs = require('fs');
const crypto = require('crypto');
const { USERFILE } = require('./config');

// 默认用户表（.users.json 存在时会被覆盖为真实数据）
let USERS = {
  zh208522: (process.env.CLOUD_PASS || '123456'),
  wcz: '12345678', wq: '12345678', cgh: '12345678', lzx: '12345678',
  xsr: '12345678', lyz: '12345678', bb: '12345678'
};
try {
  if (fs.existsSync(USERFILE)) USERS = JSON.parse(fs.readFileSync(USERFILE, 'utf8'));
} catch (e) {}

function saveUsers() {
  try { fs.writeFileSync(USERFILE, JSON.stringify(USERS, null, 2)); } catch (e) {}
}

// Session 管理
const SESS = {}, TTL = 864e5, SESS_MAX = 1000;
function addSession(u) {
  let k = Object.keys(SESS);
  if (k.length >= SESS_MAX) { k.sort((a, b) => SESS[a].t - SESS[b].t); delete SESS[k[0]]; }
  let t = crypto.randomBytes(24).toString('hex');
  SESS[t] = { u, t: Date.now() };
  return t;
}
setInterval(() => {
  let n = Date.now();
  for (let k in SESS) if (n - SESS[k].t > TTL) delete SESS[k];
}, 9e4);

// 活跃连接追踪（进程监控面板用）
const ACTIVE = new Map();

module.exports = { USERS, saveUsers, SESS, TTL, SESS_MAX, addSession, ACTIVE };
