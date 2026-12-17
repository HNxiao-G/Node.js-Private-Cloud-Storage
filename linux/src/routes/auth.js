// 路由层：认证（登录/登出）
const { USERS, SESS, TTL, addSession } = require('../state');
const { loginPage } = require('../views/login');

const NO_CACHE = { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate', 'Pragma': 'no-cache', 'Expires': '0' };

function handleLogin(req, res) {
  if (req.method === 'GET') {
    res.writeHead(200, NO_CACHE);
    return res.end(loginPage());
  }
  let b = '';
  req.on('data', c => { b += c; if (b.length > 1e4) req.destroy(); });
  req.on('end', () => {
    let p = new URLSearchParams(b), u = p.get('user'), pw = p.get('password');
    if (USERS[u] && pw === USERS[u]) {
      let t = addSession(u);
      res.writeHead(302, { Location: '/FIG%20cloud%20drive/', 'Set-Cookie': 'session=' + t + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + (TTL / 1000) });
      res.end();
    } else {
      res.writeHead(200, NO_CACHE);
      res.end(loginPage('用户名或密码错误'));
    }
  });
}

function handleLogout(req, res) {
  let c = (req.headers.cookie || '').split(';').map(s => s.trim());
  for (let s of c) if (s.startsWith('session=')) { delete SESS[s.slice(8)]; break; }
  res.writeHead(302, { Location: '/FIG%20cloud%20drive/login' });
  return res.end();
}

module.exports = { handleLogin, handleLogout };
