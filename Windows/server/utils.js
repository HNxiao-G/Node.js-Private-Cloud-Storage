'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');

const PUBLIC_DIR = '公共文件夹';
const RESERVED_NAMES = new Set([
  '公共文件夹', '.users.json', 'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);

const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
  mp4: 'video/mp4', webm: 'video/webm', ogg: 'video/ogg',
  mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', flac: 'audio/flac',
  pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', html: 'text/html; charset=utf-8', xml: 'text/xml; charset=utf-8',
  zip: 'application/zip', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

const ICONS = {
  jpg: '🖼️', jpeg: '🖼️', png: '🖼️', gif: '🖼️', webp: '🖼️', svg: '🖼️',
  mp4: '🎬', webm: '🎬', mp3: '🎵', wav: '🎵', flac: '🎵',
  pdf: '📄', txt: '📝', md: '📝', zip: '📦',
  js: '⚡', py: '🐍', html: '🌐', css: '🎨',
  doc: '📃', docx: '📃', xls: '📊', xlsx: '📊', ppt: '📽️', pptx: '📽️',
};

const ERROR_TEXT = {
  ENOENT: '文件不存在', EACCES: '权限不足', ENOSPC: '磁盘空间不足',
  EEXIST: '已存在', EISDIR: '是目录', ENOTDIR: '不是目录',
  ENAMETOOLONG: '文件名过长', EPERM: '权限不足', EBUSY: '文件正在被占用',
};

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeError(error) {
  return ERROR_TEXT[error && error.code] || '操作失败';
}

function mimeFor(ext) {
  return MIME[String(ext || '').toLowerCase().replace(/^\./, '')] || 'application/octet-stream';
}

function iconFor(name, isDir) {
  if (isDir) return '📁';
  const ext = path.extname(String(name || '')).toLowerCase().slice(1);
  return ICONS[ext] || '📄';
}

function formatSize(size) {
  const value = Number(size);
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  const number = value / Math.pow(1024, index);
  return `${number.toFixed(index ? 1 : 0)} ${units[index]}`;
}

function formatDate(date) {
  try {
    return date.toLocaleString('zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
  } catch (e) {
    return '';
  }
}

function normalizeRel(rel) {
  const raw = '/' + String(rel || '/').replace(/\\/g, '/');
  const parts = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  return '/' + parts.join('/');
}

function validUsername(name) {
  const value = String(name || '');
  if (!value || value.length > 64 || value !== value.trim()) return false;
  if (RESERVED_NAMES.has(value.toLowerCase())) return false;
  if (/[\/\\<>:"|?*\x00-\x1f]/.test(value)) return false;
  if (value.endsWith('.') || value.endsWith(' ')) return false;
  return true;
}

function validFilename(name) {
  const value = String(name || '');
  if (!value || value.length > 200 || value !== value.trim()) return false;
  if (value === '.' || value === '..') return false;
  if (/[<>:"|?*\x00-\x1f]/.test(value)) return false;
  if (value.endsWith('.') || value.endsWith(' ')) return false;
  return true;
}

function createPathTools(cfg) {
  const dataRoot = path.resolve(cfg.dataDir);

  function rootFor(user) {
    if (user === cfg.admin) return dataRoot;
    return path.join(dataRoot, String(user || ''));
  }

  function userPath(rel, user) {
    const normalized = normalizeRel(rel);
    if (normalized === `/${PUBLIC_DIR}` || normalized.startsWith(`/${PUBLIC_DIR}/`)) {
      const publicBase = path.join(dataRoot, PUBLIC_DIR);
      const sub = normalized.slice(PUBLIC_DIR.length + 1);
      const resolved = path.resolve(publicBase, '.' + (sub || '/'));
      if (resolved !== publicBase && !resolved.startsWith(publicBase + path.sep)) return null;
      return resolved;
    }
    const base = path.resolve(rootFor(user));
    const resolved = path.resolve(base, '.' + normalized);
    if (resolved !== base && !resolved.startsWith(base + path.sep)) return null;
    return resolved;
  }

  function safeJoin(base, name) {
    const target = path.resolve(base, String(name || ''));
    if (target !== path.resolve(base) && !target.startsWith(path.resolve(base) + path.sep)) return null;
    return target;
  }

  return { rootFor, userPath, safeJoin, normalizeRel };
}

function listDir(dir, rel, sort, order, page, limit) {
  const empty = {
    ok: true, files: [], path: rel, total: 0, page: 1,
    limit: limit || 50, hasMore: false, hasPrev: false,
  };
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return empty;
  }

  const files = [];
  for (const entry of entries) {
    if (entry.name === '.users.json') continue;
    const full = path.join(dir, entry.name);
    let stat = null;
    try {
      stat = fs.statSync(full);
    } catch (e) {}
    const isDir = stat ? stat.isDirectory() : entry.isDirectory();
    const size = isDir ? 0 : (stat ? stat.size : 0);
    files.push({
      name: entry.name,
      isDir,
      size: isDir ? '-' : formatSize(size),
      mtime: stat ? formatDate(stat.mtime) : '',
      ico: iconFor(entry.name, isDir),
      mime: isDir ? '' : mimeFor(path.extname(entry.name)),
      sSize: size,
      sTime: stat ? stat.mtimeMs : 0,
    });
  }

  files.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    let result;
    if (sort === 'size') result = a.sSize - b.sSize;
    else if (sort === 'time') result = a.sTime - b.sTime;
    else result = a.name.localeCompare(b.name, 'zh');
    return order === 'desc' ? -result : result;
  });

  let pageNumber = parseInt(page, 10) || 1;
  if (pageNumber < 1) pageNumber = 1;
  let pageSize = parseInt(limit, 10) || 50;
  if (pageSize < 1) pageSize = 50;
  if (pageSize > 500) pageSize = 500;

  const total = files.length;
  const start = (pageNumber - 1) * pageSize;
  const end = start + pageSize;

  return {
    ok: true,
    files: files.slice(start, end),
    path: rel,
    total,
    page: pageNumber,
    limit: pageSize,
    hasMore: end < total,
    hasPrev: pageNumber > 1,
  };
}

function createSizeCache(cfg, paths) {
  const cache = new Map();

  async function walk(dir) {
    let total = 0;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (e) {
      return 0;
    }
    for (const entry of entries) {
      if (entry.name === '.users.json') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        total += await walk(full);
      } else {
        try {
          const stat = await fs.promises.stat(full);
          total += stat.size;
        } catch (e) {}
      }
    }
    return total;
  }

  function startKey(key, dir) {
    const current = cache.get(key);
    if (current && current.promise) return current.promise;
    const promise = walk(dir)
      .then((size) => {
        cache.set(key, { size, at: Date.now(), promise: null });
        return size;
      })
      .catch(() => {
        cache.set(key, { size: 0, at: Date.now(), promise: null });
        return 0;
      });
    cache.set(key, { size: current ? current.size : null, at: current ? current.at : 0, promise });
    return promise;
  }

  function getKey(key, dir, maxAge = 20000) {
    const entry = cache.get(key);
    if (!entry) {
      startKey(key, dir);
      return null;
    }
    if (Date.now() - entry.at > maxAge) startKey(key, dir);
    return entry.size;
  }

  function start(user) {
    return startKey(user, paths.rootFor(user));
  }

  function get(user, maxAge = 20000) {
    return getKey(user, paths.rootFor(user), maxAge);
  }

  function startFolder(user) {
    return startKey(`folder:${user}`, path.join(cfg.dataDir, String(user)));
  }

  function getFolder(user, maxAge = 20000) {
    return getKey(`folder:${user}`, path.join(cfg.dataDir, String(user)), maxAge);
  }

  function invalidate(user) {
    if (user) {
      cache.delete(user);
      cache.delete(`folder:${user}`);
    } else {
      cache.clear();
    }
  }

  return { get, start, getFolder, startFolder, invalidate };
}

function createDiskInfo(cfg) {
  let cached = null;
  let cachedAt = 0;

  function windowsDiskFallback() {
    if (process.platform !== 'win32') return { total: 0, free: 0 };
    try {
      const root = path.parse(path.resolve(cfg.dataDir)).root;
      const device = root.replace(/\\$/, '').replace(/'/g, "''");
      const script = `Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='${device}'" | ForEach-Object { Write-Output ($_.Size); Write-Output ($_.FreeSpace) }`;
      const out = cp.execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { timeout: 6000, encoding: 'utf8', windowsHide: true }
      );
      const nums = String(out).trim().split(/\r?\n/).map((v) => parseInt(v, 10)).filter((v) => !isNaN(v) && v > 0);
      if (nums.length >= 2) return { total: nums[0], free: nums[1] };
    } catch (e) {}
    return { total: 0, free: 0 };
  }

  function snapshot() {
    if (cached && Date.now() - cachedAt < 30000) return cached;
    let total = 0;
    let free = 0;
    try {
      const stat = fs.statfsSync(cfg.dataDir);
      total = Number(stat.bsize) * Number(stat.blocks);
      free = Number(stat.bsize) * Number(stat.bfree);
    } catch (e) {
      const fallback = windowsDiskFallback();
      total = fallback.total;
      free = fallback.free;
    }
    if (!total) {
      const fallback = windowsDiskFallback();
      total = fallback.total;
      free = fallback.free;
    }
    const used = Math.max(0, total - free);
    cached = {
      total,
      free,
      used,
      pct: total > 0 ? Math.round((used / total) * 100) : 0,
      usedStr: total > 0 ? formatSize(used) : '-',
      freeStr: total > 0 ? formatSize(free) : '-',
      totalStr: total > 0 ? formatSize(total) : '-',
    };
    cachedAt = Date.now();
    return cached;
  }

  return { snapshot };
}

function createZip(files, callback) {
  const name = `cloud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.zip`;
  const zipPath = path.join(os.tmpdir(), `cloudzip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.zip`);
  let done = false;

  function finish(error) {
    if (done) return;
    done = true;
    if (error) {
      try { fs.unlinkSync(zipPath); } catch (e) {}
      callback(error);
    } else {
      callback(null, zipPath, name);
    }
  }

  if (process.platform === 'win32') {
    const listFile = path.join(os.tmpdir(), `cloudzip_list_${Date.now()}.txt`);
    try {
      fs.writeFileSync(listFile, files.join('\r\n'), 'utf8');
    } catch (e) {
      return finish(e);
    }
    const script = [
      "$ErrorActionPreference='Stop'",
      '$items=Get-Content -LiteralPath $env:FIG_ZIP_LIST -Encoding UTF8',
      'Compress-Archive -LiteralPath $items -DestinationPath $env:FIG_ZIP_OUT -Force',
    ].join('; ');
    cp.execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      {
        timeout: 300000,
        windowsHide: true,
        env: Object.assign({}, process.env, { FIG_ZIP_LIST: listFile, FIG_ZIP_OUT: zipPath }),
      },
      (error) => {
        try { fs.unlinkSync(listFile); } catch (e) {}
        finish(error);
      }
    );
  } else {
    const args = ['-j', '-q', zipPath, ...files];
    cp.execFile('zip', args, { timeout: 300000 }, (error) => finish(error));
  }
}

module.exports = {
  PUBLIC_DIR,
  escapeHtml,
  safeError,
  mimeFor,
  iconFor,
  formatSize,
  formatDate,
  normalizeRel,
  validUsername,
  validFilename,
  createPathTools,
  listDir,
  createSizeCache,
  createDiskInfo,
  createZip,
};
