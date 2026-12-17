'use strict';

const os = require('os');

function normalizeAddress(address) {
  return String(address || '').replace(/^::ffff:/, '');
}

function isPrivateIpv4(address) {
  const ip = normalizeAddress(address);
  const parts = ip.split('.').map((v) => parseInt(v, 10));
  if (parts.length !== 4 || parts.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) return false;
  const [a, b] = parts;
  return (
    a === 10 ||
    a === 127 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function isPrivateAddress(address) {
  const value = normalizeAddress(address);
  if (!value) return false;
  if (value === '::1' || value === 'localhost') return true;
  if (value.toLowerCase().startsWith('fe80:') || value.toLowerCase().startsWith('fc') || value.toLowerCase().startsWith('fd')) return true;
  return isPrivateIpv4(value);
}

function localIPv4s() {
  const result = [];
  const interfaces = os.networkInterfaces();
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const info of addresses || []) {
      const family = typeof info.family === 'string' ? info.family : (info.family === 4 ? 'IPv4' : '');
      if (family !== 'IPv4') continue;
      if (info.internal) continue;
      const ip = normalizeAddress(info.address);
      if (!ip || ip.startsWith('127.') || ip.startsWith('169.254.')) continue;
      if (!result.includes(ip)) result.push(ip);
    }
  }
  result.sort((a, b) => {
    const rank = (value) => {
      if (value.startsWith('192.168.')) return 0;
      if (value.startsWith('10.')) return 1;
      if (value.startsWith('172.')) return 2;
      return 3;
    };
    return rank(a) - rank(b);
  });
  return result;
}

function internalUrlList(port, configured) {
  const urls = [];
  if (configured) urls.push(configured);
  for (const ip of localIPv4s()) {
    const url = `http://${ip}:${port}`;
    if (!urls.includes(url)) urls.push(url);
  }
  return urls;
}

function buildServerInfo(cfg, options) {
  const opts = options || {};
  const includeInternal = opts.includeInternal !== false;
  const configuredInternal = cfg.internalUrl || '';
  const urls = includeInternal ? internalUrlList(cfg.port, configuredInternal) : [];
  const internalUrl = opts.overrideInternal || configuredInternal || (urls.length ? urls[0] : '');
  return {
    ok: true,
    app: 'FIGCloud',
    name: cfg.serverName || 'FIG 云盘 V6A',
    hostname: os.hostname(),
    version: cfg.version || '',
    port: cfg.port,
    discoveryPort: cfg.discoveryPort || 8098,
    internalUrl: includeInternal ? internalUrl : '',
    internalUrls: urls,
    externalUrl: cfg.externalUrl || '',
  };
}

module.exports = {
  normalizeAddress,
  isPrivateIpv4,
  isPrivateAddress,
  localIPv4s,
  internalUrlList,
  buildServerInfo,
};
