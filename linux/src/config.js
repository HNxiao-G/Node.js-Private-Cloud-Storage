// 配置层：所有环境变量与路径常量集中在这里，改配置只动这一个文件
const path = require('path');

const PORT = process.env.CLOUD_PORT || 8080;
const ROOT = process.env.CLOUD_ROOT || '/media/hn/64dcc80a-24ff-4c2a-9c8a-a4168130a266/clouddrive';
const ADMIN = process.env.CLOUD_ADMIN || 'zh208522';
// 桌面客户端管理端（ServerManager）用的管理令牌，走 X-Admin-Token 请求头
const ADMIN_TOKEN = process.env.CLOUD_ADMIN_TOKEN || '';
const VERSION = process.env.CLOUD_VERSION || '6.2.0';
const USERFILE = path.join(ROOT, '.users.json');
const WEBROOT = '/FIG%20cloud%20drive';
const TMPDIR = process.env.TMPDIR || '/tmp';
// 分片上传临时目录
const CHUNKDIR = path.join(TMPDIR, 'cloudchunks');

module.exports = { PORT, ROOT, ADMIN, ADMIN_TOKEN, VERSION, USERFILE, WEBROOT, TMPDIR, CHUNKDIR };
