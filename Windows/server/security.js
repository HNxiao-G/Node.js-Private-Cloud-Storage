'use strict';

const crypto = require('crypto');

const SESSION_TTL = 24 * 60 * 60 * 1000;
const SESSION_MAX = 1000;
const LOGIN_WINDOW = 5 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;

function hashPassword(password, iterations = 120000) {
  const salt = crypto.randomBytes(16);
  const digest = crypto.pbkdf2Sync(String(password), salt, iterations, 32, 'sha256');
  return `pbkdf2$${iterations}$${salt.toString('hex')}$${digest.toString('hex')}`;
}

function verifyPassword(stored, password, iterations = 120000) {
  stored = String(stored || '');
  if (!stored) return false;
  if (!stored.startsWith('pbkdf2$')) {
    return safeEqual(stored, String(password || ''));
  }
  const parts = stored.split('$');
  if (parts.length !== 4) return false;
  const rounds = parseInt(parts[1], 10);
  if (!Number.isInteger(rounds) || rounds < 1000) return false;
  try {
    const digest = crypto.pbkdf2Sync(String(password || ''), Buffer.from(parts[2], 'hex'), rounds, 32, 'sha256');
    return safeEqual(digest.toString('hex'), parts[3]);
  } catch (e) {
    return false;
  }
}

function isHashed(value) {
  return String(value || '').startsWith('pbkdf2$');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function parseCookies(header) {
  const result = {};
  for (const item of String(header || '').split(';')) {
    const index = item.indexOf('=');
    if (index < 0) continue;
    const key = item.slice(0, index).trim();
    if (key) result[key] = item.slice(index + 1).trim();
  }
  return result;
}

function normalizeAddress(value) {
  return String(value || '').replace(/^::ffff:/, '');
}

function isLocalRequest(req) {
  const address = normalizeAddress(req.socket && req.socket.remoteAddress);
  return address === '127.0.0.1' || address === '::1' || address === 'localhost';
}

function createAccess(cfg) {
  const sessions = new Map();
  const loginFailures = new Map();

  function addSession(user) {
    if (sessions.size >= SESSION_MAX) {
      const oldest = [...sessions.entries()].sort((a, b) => a[1].t - b[1].t)[0];
      if (oldest) sessions.delete(oldest[0]);
    }
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { u: user, t: Date.now() });
    return token;
  }

  function auth(req) {
    const token = parseCookies(req.headers.cookie).session;
    if (!token) return null;
    const session = sessions.get(token);
    if (!session) return null;
    if (Date.now() - session.t > SESSION_TTL) {
      sessions.delete(token);
      return null;
    }
    session.t = Date.now();
    return session.u;
  }

  function removeSession(req) {
    const token = parseCookies(req.headers.cookie).session;
    if (token) sessions.delete(token);
  }

  function tokenMatches(req) {
    if (!cfg.adminToken) return false;
    return safeEqual(req.headers['x-admin-token'] || '', cfg.adminToken);
  }

  function isAdmin(user) {
    return user === cfg.admin;
  }

  function isAdminRequest(req, user) {
    if (isAdmin(user)) return true;
    return isLocalRequest(req) && tokenMatches(req);
  }

  function loginAllowed(req) {
    const key = normalizeAddress(req.socket && req.socket.remoteAddress);
    const entry = loginFailures.get(key);
    if (!entry) return true;
    if (Date.now() - entry.first > LOGIN_WINDOW) {
      loginFailures.delete(key);
      return true;
    }
    return entry.count < LOGIN_MAX_FAILS;
  }

  function loginFailed(req) {
    const key = normalizeAddress(req.socket && req.socket.remoteAddress);
    const now = Date.now();
    const entry = loginFailures.get(key);
    if (!entry || now - entry.first > LOGIN_WINDOW) {
      loginFailures.set(key, { first: now, count: 1 });
    } else {
      entry.count += 1;
    }
  }

  function loginSucceeded(req) {
    loginFailures.delete(normalizeAddress(req.socket && req.socket.remoteAddress));
  }

  setInterval(() => {
    const now = Date.now();
    for (const [token, session] of sessions) {
      if (now - session.t > SESSION_TTL) sessions.delete(token);
    }
  }, 90 * 1000).unref();

  return {
    sessions,
    addSession,
    auth,
    removeSession,
    tokenMatches,
    isAdmin,
    isAdminRequest,
    loginAllowed,
    loginFailed,
    loginSucceeded,
  };
}

module.exports = {
  createAccess,
  hashPassword,
  verifyPassword,
  isHashed,
  safeEqual,
  parseCookies,
  isLocalRequest,
  normalizeAddress,
};
