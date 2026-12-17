// 视图层：登录页模板
const fs = require('fs');
const path = require('path');
const CSS = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');

function loginPage(err) {
  return '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FIG云盘 · V6A</title><style>' + CSS + '</style></head><body class="lp-body"><div class="lp-grid"></div><div class="lp-scan"></div><div class="lp-dots"><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div><div class="lp-dot"></div></div><div class="lp-card"><div class="lp-logo"><div class="lp-icon">⬡</div><h1>FIG 云盘</h1><div class="lp-sub">[ V6A ]</div></div><form method="post" action="/FIG%20cloud%20drive/login"><div class="lp-fg"><label>用户名</label><input name="user" placeholder="输入用户名" autofocus></div><div class="lp-fg"><label>密码</label><input type="password" name="password" placeholder="输入密码"></div><button type="submit" class="lp-btn ripple">登 录 系 统</button><div class="lp-err">' + (err || '') + '</div></form></div></body></html>';
}

module.exports = { loginPage };
