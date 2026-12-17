'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const { parseMultipart } = require('../multipart');
const { loginPage, mainPage } = require('../pages');
const security = require('../security');
const { buildServerInfo, isPrivateAddress, normalizeAddress } = require('../network');
const {
  PUBLIC_DIR,
  escapeHtml,
  safeError,
  mimeFor,
  formatSize,
  validUsername,
  validFilename,
  createPathTools,
  listDir,
  createSizeCache,
  createDiskInfo,
  createZip,
} = require('../utils');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

const ASSET_DIR = path.join(__dirname, '..', 'public');
const ALLOWED_ASSETS = new Set(['theme.css', 'app.js', 'favicon.svg']);

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        reject(Object.assign(new Error('请求体过大'), { statusCode: 413 }));
        try { req.destroy(); } catch (e) {}
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

function contentDisposition(filename, inline) {
  const fallback = String(filename).replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(filename);
  return `${inline ? 'inline' : 'attachment'}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function parseRange(header, total) {
  const match = String(header || '').match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  let start = match[1] ? parseInt(match[1], 10) : null;
  let end = match[2] ? parseInt(match[2], 10) : null;
  if (start === null && end === null) return null;
  if (start === null) {
    start = Math.max(0, total - end);
    end = total - 1;
  } else if (end === null || end >= total) {
    end = total - 1;
  }
  if (start > end || start >= total) return null;
  return { start, end };
}

function createApp(cfg) {
  const access = security.createAccess(cfg);
  const paths = createPathTools(cfg);
  const sizes = createSizeCache(cfg, paths);
  const disk = createDiskInfo(cfg);
  const active = new Map();

  function sendJson(res, code, data) {
    const body = JSON.stringify(data);
    res.writeHead(code, Object.assign({
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    }, SECURITY_HEADERS));
    res.end(body);
  }

  function sendHtml(res, code, html) {
    res.writeHead(code, Object.assign({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'Content-Security-Policy': CSP,
    }, SECURITY_HEADERS));
    res.end(html);
  }

  function redirect(res, location, headers) {
    res.writeHead(302, Object.assign({
      Location: location,
      'Cache-Control': 'no-store',
    }, SECURITY_HEADERS, headers || {}));
    res.end();
  }

  function sendAsset(req, res, name) {
    if (!ALLOWED_ASSETS.has(name)) return sendJson(res, 404, { err: 'Not Found' });
    const file = path.join(ASSET_DIR, name);
    let stat;
    try {
      stat = fs.statSync(file);
      if (!stat.isFile()) throw new Error('not a file');
    } catch (e) {
      return sendJson(res, 404, { err: 'Not Found' });
    }
    const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    const headers = Object.assign({
      'Content-Type': mimeFor(path.extname(name)),
      'Cache-Control': 'public, max-age=3600',
      ETag: etag,
      'Last-Modified': stat.mtime.toUTCString(),
    }, SECURITY_HEADERS);
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers);
      return res.end();
    }
    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  }

  function serveFile(req, res, file, inline) {
    let stat;
    try {
      stat = fs.statSync(file);
    } catch (e) {
      return sendJson(res, 404, { err: safeErr(e) });
    }
    if (stat.isDirectory()) return sendJson(res, 400, { err: '这是一个文件夹' });

    const total = stat.size;
    const type = mimeFor(path.extname(file));
    const headers = Object.assign({
      'Content-Type': type,
      'Accept-Ranges': 'bytes',
      'Content-Disposition': contentDisposition(path.basename(file), inline),
    }, SECURITY_HEADERS);

    const range = parseRange(req.headers.range, total);
    if (req.headers.range && !range) {
      headers['Content-Range'] = `bytes */${total}`;
      res.writeHead(416, headers);
      return res.end();
    }
    if (range) {
      headers['Content-Range'] = `bytes ${range.start}-${range.end}/${total}`;
      headers['Content-Length'] = range.end - range.start + 1;
      res.writeHead(206, headers);
      return fs.createReadStream(file, { start: range.start, end: range.end }).pipe(res);
    }
    headers['Content-Length'] = total;
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  }

  function safeErr(error) {
    return safeError(error);
  }

  function trackSocket(req) {
    const socket = req.socket;
    if (!socket) return;
    if (!active.has(socket)) {
      active.set(socket, {
        socket,
        start: Date.now(),
        address: `${security.normalizeAddress(socket.remoteAddress)}:${socket.remotePort || 0}`,
      });
      socket.once('close', () => active.delete(socket));
    }
  }

  function currentSizes(users) {
    const result = {};
    for (const user of users) {
      const value = sizes.getFolder(user);
      result[user] = value == null ? null : formatSize(value);
    }
    return result;
  }

  function isAdminUser(user) {
    return Boolean(user) && user === cfg.admin;
  }

  function canAdmin(req, user) {
    return isAdminUser(user) || access.isAdminRequest(req, user);
  }

  async function jsonBody(req, limit) {
    const body = await readBody(req, limit || 1024 * 1024);
    if (!body.length) return {};
    try {
      const data = JSON.parse(body.toString('utf8'));
      return data && typeof data === 'object' ? data : {};
    } catch (e) {
      const error = new Error('请求数据格式错误');
      error.statusCode = 400;
      throw error;
    }
  }

  function cleanupPart(part) {
    if (part && part.tmpPath) {
      try { fs.unlinkSync(part.tmpPath); } catch (e) {}
    }
  }

  function invalidateAll() {
    sizes.invalidate();
  }

  function handler(req, res) {
    let parsed;
    try {
      parsed = new URL(req.url || '/', 'http://localhost');
    } catch (e) {
      return sendJson(res, 400, { err: '请求地址无效' });
    }
    const pathname = parsed.pathname || '/';
    const query = Object.fromEntries(parsed.searchParams.entries());

    trackSocket(req);

    try {
      /* ── 静态资源（无需登录） ── */
      if (pathname.startsWith('/assets/')) {
        return sendAsset(req, res, pathname.slice('/assets/'.length));
      }
      if (pathname === '/favicon.ico') {
        res.writeHead(204, SECURITY_HEADERS);
        return res.end();
      }

      /* ── 登录 / 登出 ── */
      if (pathname === '/login') {
        if (req.method === 'GET') {
          return sendHtml(res, 200, loginPage('', cfg.version));
        }
        if (req.method === 'POST') {
          readBody(req, 64 * 1024).then((body) => {
            try {
              const params = new URLSearchParams(body.toString('utf8'));
              const user = (params.get('user') || '').trim();
              const password = params.get('password') || '';
              if (!Object.keys(cfg.users).length) {
                return sendHtml(res, 200, loginPage('系统尚未创建账户，请通过本地管理端创建管理员', cfg.version));
              }
              if (!access.loginAllowed(req)) {
                return sendHtml(res, 200, loginPage('尝试次数过多，请稍后再试', cfg.version));
              }
              const stored = cfg.users[user];
              if (stored && security.verifyPassword(stored, password)) {
                access.loginSucceeded(req);
                if (!security.isHashed(stored)) {
                  cfg.users[user] = security.hashPassword(password);
                  cfg.saveUsers();
                }
                const token = access.addSession(user);
                return redirect(res, '/', {
                  'Set-Cookie': `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`,
                });
              }
              access.loginFailed(req);
              return sendHtml(res, 200, loginPage('用户名或密码错误', cfg.version));
            } catch (error) {
              return sendHtml(res, 200, loginPage('登录失败，请重试', cfg.version));
            }
          }).catch(() => sendHtml(res, 200, loginPage('登录请求异常，请重试', cfg.version)));
          return;
        }
        return sendJson(res, 405, { err: 'Method Not Allowed' });
      }

      if (pathname === '/logout') {
        access.removeSession(req);
        return redirect(res, '/login', { 'Set-Cookie': 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
      }

      if (pathname === '/api/info' && req.method === 'GET') {
        const address = normalizeAddress(req.socket && req.socket.remoteAddress);
        return sendJson(res, 200, buildServerInfo(cfg, { includeInternal: isPrivateAddress(address) }));
      }

      const user = access.auth(req);
      const tokenAdmin = security.isLocalRequest(req) && access.tokenMatches(req);
      if (!user && !tokenAdmin) {
        if (pathname.startsWith('/api/') || pathname === '/preview' || pathname === '/dl' || pathname === '/upload') {
          return sendJson(res, 401, { err: '未登录', login: true });
        }
        return sendHtml(res, 200, loginPage('请先登录', cfg.version));
      }

      /* ── WebDAV ── */
      if (pathname.startsWith('/dav/')) {
        return handleWebdav(req, res, pathname, user);
      }

      /* ── 首页 ── */
      if (pathname === '/' && req.method === 'GET') {
        if (!user) return redirect(res, '/login');
        let rel = paths.normalizeRel(query.path || '/');
        const dir = paths.userPath(rel, user);
        if (!dir) return sendJson(res, 403, { err: '禁止访问' });
        try {
          if (fs.existsSync(dir) && !fs.statSync(dir).isDirectory()) {
            return redirect(res, '/dl?path=' + encodeURIComponent(rel));
          }
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        } catch (e) {
          return sendJson(res, 500, { err: '无法访问目录：' + safeErr(e) });
        }
        const sort = String(query.sort || 'name');
        const order = String(query.order || 'asc');
        const page = parseInt(query.page, 10) || 1;
        const limit = parseInt(query.limit, 10) || 50;
        const data = listDir(dir, rel, sort, order, page, limit);
        if (!data.ok) return sendJson(res, 500, { err: '读取目录失败' });
        const isAdmin = isAdminUser(user);
        const users = isAdmin ? Object.keys(cfg.users) : [user];
        return sendHtml(res, 200, mainPage({
          uname: user,
          isAdmin,
          admin: cfg.admin,
          rel,
          sort,
          order,
          page: data.page,
          limit: data.limit,
          files: data.files,
          total: data.total,
          hasMore: data.hasMore,
          hasPrev: data.hasPrev,
          users: isAdmin ? Object.keys(cfg.users) : [user],
          sizes: currentSizes(users),
          disk: disk.snapshot(),
          version: cfg.version,
        }));
      }

      /* ── API: 文件列表 ── */
      if (pathname === '/api/ls') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        let rel = paths.normalizeRel(query.path || '/');
        const dir = paths.userPath(rel, user);
        if (!dir) return sendJson(res, 403, { err: '禁止访问' });
        try {
          if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        } catch (e) {}
        const sort = String(query.sort || 'name');
        const order = String(query.order || 'asc');
        const page = parseInt(query.page, 10) || 1;
        const limit = parseInt(query.limit, 10) || 50;
        return sendJson(res, 200, listDir(dir, rel, sort, order, page, limit));
      }

      /* ── API: 下载 / 预览 ── */
      if (pathname === '/dl' || pathname === '/preview') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        const rel = paths.normalizeRel(query.path || '/');
        const file = paths.userPath(rel, user);
        if (!file) return sendJson(res, 403, { err: '禁止访问' });
        return serveFile(req, res, file, pathname === '/preview');
      }

      /* ── API: 上传 ── */
      if (pathname === '/upload' && req.method === 'POST') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        const rel = paths.normalizeRel(query.path || '/');
        const targetBase = paths.userPath(rel, user);
        if (!targetBase) return sendJson(res, 403, { err: '禁止访问' });

        parseMultipart(req, (error, parts) => {
          if (error) {
            for (const part of parts || []) cleanupPart(part);
            return sendJson(res, 500, { err: error.message || '上传失败' });
          }
          try {
            fs.mkdirSync(targetBase, { recursive: true });
          } catch (e) {
            for (const part of parts) cleanupPart(part);
            return sendJson(res, 500, { err: '无法创建目标目录' });
          }

          let count = 0;
          const errors = [];
          for (const part of parts) {
            if (!part.filename) {
              cleanupPart(part);
              continue;
            }
            let filename = String(part.filename).replace(/\\/g, '/');
            let relative = '';
            if (filename.includes('/')) {
              relative = path.posix.dirname(filename);
              filename = path.posix.basename(filename);
            }
            filename = filename.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim();
            if (!validFilename(filename)) {
              cleanupPart(part);
              continue;
            }
            try {
              let destinationDir = targetBase;
              if (relative && relative !== '.') {
                destinationDir = paths.safeJoin(targetBase, relative);
                if (!destinationDir) {
                  errors.push(filename + ': 非法路径');
                  cleanupPart(part);
                  continue;
                }
                fs.mkdirSync(destinationDir, { recursive: true });
              }
              const destination = paths.safeJoin(destinationDir, filename);
              if (!destination) {
                errors.push(filename + ': 非法路径');
                cleanupPart(part);
                continue;
              }
              if (part.tmpPath && part.tmpWritten) {
                try {
                  fs.renameSync(part.tmpPath, destination);
                } catch (e) {
                  if (e.code === 'EXDEV') {
                    fs.copyFileSync(part.tmpPath, destination);
                    fs.unlinkSync(part.tmpPath);
                  } else {
                    try { fs.unlinkSync(destination); } catch (e2) {}
                    fs.renameSync(part.tmpPath, destination);
                  }
                }
              } else if (part.data) {
                fs.writeFileSync(destination, part.data);
              } else {
                continue;
              }
              count += 1;
            } catch (e) {
              errors.push(filename + ': ' + (e.message || '写入失败'));
              cleanupPart(part);
            }
          }
          if (count) invalidateAll();
          return sendJson(res, 200, {
            ok: true,
            count,
            path: rel,
            errors: errors.length ? errors : undefined,
          });
        });
        return;
      }

      /* ── API: 新建文件夹 ── */
      if (pathname === '/api/mkdir' && req.method === 'POST') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        return jsonBody(req).then((body) => {
          const base = paths.userPath(body.path || '/', user);
          if (!base) return sendJson(res, 403, { err: '禁止访问' });
          if (!validFilename(body.name)) return sendJson(res, 400, { err: '文件夹名称无效' });
          const target = paths.safeJoin(base, body.name);
          if (!target) return sendJson(res, 403, { err: '禁止访问' });
          if (fs.existsSync(target)) return sendJson(res, 400, { err: '已存在同名文件夹' });
          fs.mkdirSync(target, { recursive: true });
          invalidateAll();
          return sendJson(res, 200, { ok: true });
        }).catch(handleApiError(res));
      }

      /* ── API: 删除 ── */
      if (pathname === '/api/del' && req.method === 'POST') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        return jsonBody(req).then((body) => {
          const rel = paths.normalizeRel(body.path || '/');
          const target = paths.userPath(rel, user);
          if (!target) return sendJson(res, 403, { err: '禁止访问' });
          if (isProtectedPath(target)) return sendJson(res, 403, { err: '不能删除此目录' });
          if (!fs.existsSync(target)) return sendJson(res, 404, { err: '文件不存在' });
          const stat = fs.statSync(target);
          if (stat.isDirectory()) fs.rmSync(target, { recursive: true, force: true });
          else fs.unlinkSync(target);
          invalidateAll();
          return sendJson(res, 200, { ok: true });
        }).catch(handleApiError(res));
      }

      /* ── API: 批量删除 ── */
      if (pathname === '/api/bdel' && req.method === 'POST') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        return jsonBody(req).then((body) => {
          const base = paths.userPath(body.path || '/', user);
          if (!base) return sendJson(res, 403, { err: '禁止访问' });
          let count = 0;
          for (const name of body.names || []) {
            const target = paths.safeJoin(base, name);
            if (!target || isProtectedPath(target)) continue;
            try {
              if (!fs.existsSync(target)) continue;
              const stat = fs.statSync(target);
              if (stat.isDirectory()) fs.rmSync(target, { recursive: true, force: true });
              else fs.unlinkSync(target);
              count += 1;
            } catch (e) {}
          }
          if (count) invalidateAll();
          return sendJson(res, 200, { ok: true, count });
        }).catch(handleApiError(res));
      }

      /* ── API: 重命名 ── */
      if (pathname === '/api/rename' && req.method === 'POST') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        return jsonBody(req).then((body) => {
          const base = paths.userPath(body.path || '/', user);
          if (!base) return sendJson(res, 403, { err: '禁止访问' });
          if (!validFilename(body.new)) return sendJson(res, 400, { err: '名称无效' });
          const source = paths.safeJoin(base, body.old);
          const destination = paths.safeJoin(base, body.new);
          if (!source || !destination) return sendJson(res, 403, { err: '禁止访问' });
          if (isProtectedPath(source)) return sendJson(res, 403, { err: '不能重命名此目录' });
          if (!fs.existsSync(source)) return sendJson(res, 404, { err: '文件不存在' });
          if (source !== destination && fs.existsSync(destination)) {
            return sendJson(res, 400, { err: '已存在同名文件或文件夹' });
          }
          fs.renameSync(source, destination);
          invalidateAll();
          return sendJson(res, 200, { ok: true });
        }).catch(handleApiError(res));
      }

      /* ── API: ZIP 打包下载 ── */
      if (pathname === '/api/zip') {
        if (!user) return sendJson(res, 401, { err: '未登录' });
        const base = paths.userPath(query.path || '/', user);
        if (!base) return sendJson(res, 403, { err: '禁止访问' });
        const rawNames = String(query.names || '');
        const names = (rawNames.includes('\n') ? rawNames.split('\n') : rawNames.split(','))
          .map((item) => item.trim())
          .filter(Boolean);
        const files = [];
        for (const name of names) {
          const target = paths.safeJoin(base, name);
          if (target && fs.existsSync(target)) files.push(target);
        }
        if (!files.length) return sendJson(res, 400, { err: '没有可打包的文件' });
        createZip(files, (error, zipPath, zipName) => {
          if (error) return sendJson(res, 500, { err: '打包失败：' + (error.message || '未知错误') });
          let cleaned = false;
          const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            try { fs.unlinkSync(zipPath); } catch (e) {}
          };
          let stat;
          try {
            stat = fs.statSync(zipPath);
          } catch (e) {
            cleanup();
            return sendJson(res, 500, { err: '打包失败' });
          }
          res.writeHead(200, Object.assign({
            'Content-Type': 'application/zip',
            'Content-Disposition': contentDisposition(zipName, false),
            'Content-Length': stat.size,
          }, SECURITY_HEADERS));
          const stream = fs.createReadStream(zipPath);
          stream.on('end', cleanup);
          res.on('close', cleanup);
          stream.on('error', () => { cleanup(); try { res.destroy(); } catch (e) {} });
          stream.pipe(res);
        });
        return;
      }

      /* ── API: 用户存储空间 ── */
      if (pathname === '/api/sizes' && req.method === 'GET') {
        if (!canAdmin(req, user)) return sendJson(res, 403, { err: '仅管理员可操作' });
        const result = {};
        for (const name of Object.keys(cfg.users)) {
          const value = sizes.getFolder(name);
          result[name] = value == null ? null : formatSize(value);
        }
        return sendJson(res, 200, { ok: true, sizes: result });
      }

      /* ── API: 管理员操作 ── */
      if (pathname.startsWith('/api/admin/')) {
        if (!canAdmin(req, user)) return sendJson(res, 403, { err: '仅管理员可操作' });
        return handleAdmin(req, res);
      }

      /* ── API: 进程状态 / 连接列表 ── */
      if (pathname === '/api/proc' && req.method === 'GET') {
        if (!canAdmin(req, user)) return sendJson(res, 403, { err: '仅管理员可操作' });
        const memory = process.memoryUsage();
        const uptime = process.uptime();
        const cpuUsage = process.cpuUsage();
        const cpuCores = Math.max(1, os.cpus().length);
        const cpuPercent = uptime > 0
          ? ((cpuUsage.user + cpuUsage.system) / (uptime * 1e6 * cpuCores)) * 100
          : 0;
        const days = Math.floor(uptime / 86400);
        const hours = Math.floor((uptime % 86400) / 3600);
        const minutes = Math.floor((uptime % 3600) / 60);
        const uptimeText = (days > 0 ? days + '天 ' : '') + (hours > 0 ? hours + '时 ' : '') + minutes + '分';
        let connections = 0;
        for (const info of active.values()) {
          if (info.socket && !info.socket.destroyed) connections += 1;
        }
        return sendJson(res, 200, {
          ok: true,
          pid: process.pid,
          version: cfg.version,
          uptime: uptimeText,
          memRSS: formatSize(memory.rss),
          memHeap: formatSize(memory.heapUsed),
          memPercent: ((memory.rss / os.totalmem()) * 100).toFixed(1),
          cpu: Number(cpuPercent.toFixed(1)),
          conns: connections,
          port: cfg.port,
          dataDir: cfg.dataDir,
          admin: cfg.admin,
        });
      }

      if (pathname === '/api/ps' && req.method === 'GET') {
        if (!canAdmin(req, user)) return sendJson(res, 403, { err: '仅管理员可操作' });
        const now = Date.now();
        const list = [];
        for (const info of active.values()) {
          if (!info.socket || info.socket.destroyed) continue;
          const seconds = Math.floor((now - info.start) / 1000);
          const duration = seconds >= 3600
            ? Math.floor(seconds / 3600) + '时' + Math.floor((seconds % 3600) / 60) + '分'
            : seconds >= 60
              ? Math.floor(seconds / 60) + '分' + (seconds % 60) + '秒'
              : seconds + '秒';
          list.push({ client: info.address, duration, durSec: seconds });
        }
        return sendJson(res, 200, list);
      }

      return sendJson(res, 404, { err: 'Not Found' });
    } catch (error) {
      console.error('[请求异常]', error);
      if (!res.headersSent) {
        try { sendJson(res, error.statusCode || 500, { err: '服务器内部错误' }); } catch (e) {}
      } else {
        try { res.end(); } catch (e) {}
      }
    }

    /* ── 内部辅助：管理员接口 ── */
    function handleAdmin(request, response) {
      const pathname2 = new URL(request.url || '/', 'http://localhost').pathname;
      return jsonBody(request).then((body) => {
        if (pathname2 === '/api/admin/adduser') {
          const name = String(body.user || '').trim();
          const pass = String(body.pass || '');
          if (!validUsername(name)) return sendJson(response, 400, { err: '用户名无效' });
          if (!pass || pass.length < 6) return sendJson(response, 400, { err: '密码至少 6 位' });
          if (Object.prototype.hasOwnProperty.call(cfg.users, name)) {
            return sendJson(response, 400, { err: '用户已存在' });
          }
          cfg.users[name] = security.hashPassword(pass);
          cfg.saveUsers();
          try { fs.mkdirSync(paths.rootFor(name), { recursive: true }); } catch (e) {}
          invalidateAll();
          return sendJson(response, 200, { ok: true });
        }
        if (pathname2 === '/api/admin/deluser') {
          const name = String(body.user || '');
          if (!name || name === cfg.admin) return sendJson(response, 400, { err: '不能删除管理员' });
          if (!Object.prototype.hasOwnProperty.call(cfg.users, name)) {
            return sendJson(response, 404, { err: '用户不存在' });
          }
          delete cfg.users[name];
          cfg.saveUsers();
          invalidateAll();
          return sendJson(response, 200, { ok: true });
        }
        if (pathname2 === '/api/admin/chpass') {
          const name = String(body.user || '');
          const pass = String(body.pass || '');
          if (!Object.prototype.hasOwnProperty.call(cfg.users, name)) {
            return sendJson(response, 404, { err: '用户不存在' });
          }
          if (!pass || pass.length < 6) return sendJson(response, 400, { err: '密码至少 6 位' });
          cfg.users[name] = security.hashPassword(pass);
          cfg.saveUsers();
          return sendJson(response, 200, { ok: true });
        }
        return sendJson(response, 404, { err: 'Not Found' });
      }).catch(handleApiError(response));
    }

    function handleApiError(response) {
      return (error) => {
        if (response.headersSent) return;
        sendJson(response, error.statusCode || 500, { err: error.statusCode ? error.message : '操作失败' });
      };
    }

    function isProtectedPath(target) {
      const resolved = path.resolve(target);
      const dataRoot = path.resolve(cfg.dataDir);
      const publicRoot = path.join(dataRoot, PUBLIC_DIR);
      return resolved === dataRoot || resolved === path.resolve(publicRoot);
    }

    /* ── WebDAV ── */
    function handleWebdav(request, response, pathname2, user2) {
      if (!user2) return sendJson(response, 401, { err: '未登录' });
      let raw;
      try {
        raw = decodeURIComponent(pathname2.slice('/dav'.length));
      } catch (e) {
        return sendJson(response, 400, { err: '路径无效' });
      }
      const target = paths.userPath(raw, user2);
      if (!target) return sendJson(response, 403, { err: '禁止访问' });
      const method = request.method;

      if (method === 'OPTIONS') {
        response.writeHead(200, Object.assign({
          Allow: 'OPTIONS,PROPFIND,GET,PUT,DELETE,MKCOL',
          DAV: '1',
          'Content-Length': '0',
        }, SECURITY_HEADERS));
        return response.end();
      }

      if (method === 'PROPFIND') {
        const depth = request.headers.depth || '1';
        let xml = '<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">';
        try {
          if (fs.existsSync(target)) {
            const stat = fs.statSync(target);
            xml += '<D:response><D:href>' + escapeHtml(encodeURI(pathname2)) + '</D:href><D:propstat><D:prop>';
            if (stat.isDirectory()) xml += '<D:resourcetype><D:collection/></D:resourcetype>';
            else {
              xml += '<D:resourcetype/><D:getcontentlength>' + stat.size + '</D:getcontentlength>';
              xml += '<D:getcontenttype>' + mimeFor(path.extname(target)) + '</D:getcontenttype>';
            }
            xml += '<D:getlastmodified>' + stat.mtime.toISOString() + '</D:getlastmodified>';
            xml += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
            if (depth !== '0' && stat.isDirectory()) {
              for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
                if (entry.name === '.users.json') continue;
                const child = path.join(target, entry.name);
                const href = pathname2.replace(/\/$/, '') + '/' + encodeURIComponent(entry.name);
                let childStat;
                try { childStat = fs.statSync(child); } catch (e) { continue; }
                xml += '<D:response><D:href>' + escapeHtml(href) + '</D:href><D:propstat><D:prop>';
                if (childStat.isDirectory()) xml += '<D:resourcetype><D:collection/></D:resourcetype>';
                else xml += '<D:resourcetype/><D:getcontentlength>' + childStat.size + '</D:getcontentlength>';
                xml += '<D:getlastmodified>' + childStat.mtime.toISOString() + '</D:getlastmodified>';
                xml += '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
              }
            }
          }
        } catch (e) {}
        xml += '</D:multistatus>';
        response.writeHead(207, Object.assign({ 'Content-Type': 'application/xml; charset=utf-8' }, SECURITY_HEADERS));
        return response.end(xml);
      }

      if (method === 'GET') {
        return serveFile(request, response, target, true);
      }

      if (method === 'PUT') {
        let chunks = [];
        let size = 0;
        request.on('data', (chunk) => {
          size += chunk.length;
          if (size > 2 * 1024 * 1024 * 1024) {
            request.destroy();
            return;
          }
          chunks.push(chunk);
        });
        request.on('end', () => {
          try {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, Buffer.concat(chunks));
            invalidateAll();
            sendJson(response, 201, { ok: true });
          } catch (e) {
            sendJson(response, 500, { err: safeErr(e) });
          }
        });
        request.on('error', () => sendJson(response, 500, { err: '写入失败' }));
        return;
      }

      if (method === 'DELETE') {
        try {
          if (isProtectedPath(target)) return sendJson(response, 403, { err: '不能删除此目录' });
          if (!fs.existsSync(target)) return sendJson(response, 404, { err: '文件不存在' });
          const stat = fs.statSync(target);
          if (stat.isDirectory()) fs.rmSync(target, { recursive: true, force: true });
          else fs.unlinkSync(target);
          invalidateAll();
          return sendJson(response, 200, { ok: true });
        } catch (e) {
          return sendJson(response, 500, { err: safeErr(e) });
        }
      }

      if (method === 'MKCOL') {
        try {
          fs.mkdirSync(target, { recursive: true });
          invalidateAll();
          return sendJson(response, 201, { ok: true });
        } catch (e) {
          return sendJson(response, 500, { err: safeErr(e) });
        }
      }

      return sendJson(response, 405, { err: 'Method Not Allowed' });
    }
  }

  handler.getConnections = function () {
    let count = 0;
    for (const info of active.values()) if (info.socket && !info.socket.destroyed) count += 1;
    return count;
  };

  return handler;
}

module.exports = { createApp, readBody };
