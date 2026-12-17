'use strict';

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DEFAULT_PORT = 8080;

function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return data && typeof data === 'object' ? data : {};
  } catch (e) {
    return {};
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function readVersion(root) {
  try {
    return fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim() || '6.1.0';
  } catch (e) {
    return '6.1.0';
  }
}

function defaultDataDir() {
  const home = os.homedir();
  const legacy = path.join(home, 'clouddrive-data');
  try {
    if (fs.existsSync(path.join(legacy, '.users.json'))) return legacy;
  } catch (e) {}
  return path.join(home, 'FIGCloudData');
}

function loadConfig(serverDir) {
  const root = path.resolve(serverDir);
  const configFile = path.join(root, 'config.json');
  const file = readJson(configFile);
  const isWin = process.platform === 'win32';

  let port = parseInt(process.env.CLOUD_PORT || file.port || DEFAULT_PORT, 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) port = DEFAULT_PORT;

  const configuredRoot = process.env.CLOUD_ROOT || file.data_dir;
  let dataDir = configuredRoot
    ? path.resolve(root, String(configuredRoot))
    : path.resolve(defaultDataDir());
  if (!process.env.CLOUD_ROOT && !fs.existsSync(dataDir) && !fs.existsSync(path.join(dataDir, '.users.json'))) {
    const fallback = defaultDataDir();
    if (fallback !== dataDir && fs.existsSync(path.join(fallback, '.users.json'))) {
      dataDir = fallback;
    }
  }
  fs.mkdirSync(dataDir, { recursive: true });

  const userFile = path.join(dataDir, '.users.json');
  let users = readJson(userFile);
  users = Object.fromEntries(
    Object.entries(users).filter(([name, value]) => String(name).trim() && typeof value === 'string')
  );

  let admin = String(process.env.CLOUD_ADMIN || file.admin_user || '').trim();
  if (!admin || !Object.prototype.hasOwnProperty.call(users, admin)) {
    admin = Object.keys(users)[0] || admin || 'admin';
  }

  if (!Object.keys(users).length && process.env.CLOUD_PASS) {
    users[admin] = process.env.CLOUD_PASS;
    writeJsonAtomic(userFile, users);
  }

  let adminToken = String(process.env.CLOUD_ADMIN_TOKEN || file.admin_token || '').trim();
  if (!adminToken && !process.env.CLOUD_ADMIN_TOKEN) {
    adminToken = crypto.randomBytes(24).toString('hex');
    try {
      const data = readJson(configFile);
      data.admin_token = adminToken;
      writeJsonAtomic(configFile, data);
      console.log('[系统] 已生成本地管理令牌并写入 config.json');
    } catch (e) {
      console.warn('[警告] 无法写入 admin_token，本地管理端将无法通过令牌管理服务。');
    }
  }

  const serverName = String(process.env.CLOUD_NAME || file.server_name || 'FIG 云盘 V6A').trim() || 'FIG 云盘 V6A';
  const internalUrl = String(process.env.CLOUD_INTERNAL_URL || file.internal_url || '').trim();
  const externalUrl = String(process.env.CLOUD_EXTERNAL_URL || file.external_url || '').trim();
  let discoveryPort = parseInt(process.env.CLOUD_DISCOVERY_PORT || file.discovery_port || 8098, 10);
  if (!Number.isInteger(discoveryPort) || discoveryPort < 1 || discoveryPort > 65535) discoveryPort = 8098;
  const version = String(process.env.CLOUD_VERSION || readVersion(root)).trim();

  return {
    root,
    configFile,
    dataDir,
    userFile,
    port,
    admin,
    adminToken,
    users,
    isWin,
    serverName,
    internalUrl,
    externalUrl,
    discoveryPort,
    version,
    saveUsers() {
      writeJsonAtomic(userFile, users);
    },
  };
}

module.exports = { loadConfig, readJson, writeJsonAtomic, readVersion, defaultDataDir };
