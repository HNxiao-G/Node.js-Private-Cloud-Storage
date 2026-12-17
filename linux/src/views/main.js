// 视图层：目录页（主页面）模板
const fs = require('fs');
const path = require('path');
const { ADMIN, ROOT, WEBROOT } = require('../config');
const { USERS } = require('../state');
const { F, dirSize, rootFor, esc } = require('../util');

// 前端资源：从独立文件读取（不再内嵌字符串，消除转义地狱）
const CSS = fs.readFileSync(path.join(__dirname, 'style.css'), 'utf8');
const APP_JS = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const PREVIEW_JS = fs.readFileSync(path.join(__dirname, 'preview.js'), 'utf8');

function mainPage(uname, rel, files, sort, order, page, limit, total, hasMore, hasPrev, users) {
  let isAdmin = uname === ADMIN, ulist = users || [], ufree = '-', uused = '-', uperc = 0, utotals = '-';
  try {
    let s = fs.statfsSync(ROOT), t = s.bsize * s.blocks;
    ufree = F(s.bsize * s.bfree); uused = F(t - s.bsize * s.bfree); utotals = F(t); uperc = Math.round((1 - s.bfree / s.blocks) * 100);
  } catch (e) {}

  let uhtml = ulist.map(function (u) {
    let sz = '-'; try { sz = F(dirSize(rootFor(u))); } catch (e) {}
    return '<div class="us-item' + (u === uname ? ' cur' : '') + '" onclick="nav(\'/' + u + '\')"><span>▸</span><span>' + u + '</span>' + (u === ADMIN ? '<span class="adm">管</span>' : '') + '<span style="margin-left:auto;font-size:10px;color:var(--text3)">' + sz + '</span></div>';
  }).join('');

  let t = rel === '/' ? '根目录' : path.basename(rel);
  let b = rel.split('/').filter(Boolean);
  let bcHtml = '<a href="' + WEBROOT + '/">📂 根目录</a>';
  for (let i = 0; i < b.length; i++) {
    let fp = '/' + b.slice(0, i + 1).join('/');
    bcHtml += '<span class="sep">/</span><a href="' + WEBROOT + '/?path=' + encodeURIComponent(fp) + '">' + b[i] + '</a>';
  }
  bcHtml += '<span class="cur">' + (rel === '/' ? '根目录' : path.basename(rel)) + '</span>';

  let rows = '';
  files.forEach(f => {
    let fp = rel === '/' ? '/' + f.name : rel + '/' + f.name;
    let lk = f.isDir ? WEBROOT + '/?path=' + encodeURIComponent(fp) : WEBROOT + '/dl?path=' + encodeURIComponent(fp);
    let fn = esc(f.name), efp = encodeURIComponent(fp);
    let pv = !f.isDir ? ' onclick="event.stopPropagation();previewFile(\'' + efp + '\',\'' + fn + '\')"' : '';
    let rowClick = f.isDir ? "location.href='" + lk + "'" : "previewFile('" + efp + "','" + fn + "')";
    let actBtns = '<button onclick="event.stopPropagation();rn(\'' + fn + '\')" title="重命名">✎</button><button class="btn-del" onclick="event.stopPropagation();dl(\'' + fn + '\',' + f.isDir + ')" title="删除">✕</button>';
    if (f.isDir) actBtns = '<button onclick="event.stopPropagation();dlzip(\'' + fn + '\')" title="打包下载">⬇</button>' + actBtns;
    rows += '<tr class="row" data-n="' + fn + '" onclick="' + rowClick + '"><td onclick="event.stopPropagation()"><input type="checkbox" class="cb" onchange="ts(\'' + fn + '\',this)"></td><td><span class="fi">' + f.ico + '</span><a href="' + lk + '"' + pv + ' class="lk" data-t="' + (f.isDir ? 'dir' : 'file') + '" data-p="' + efp + '" onclick="event.stopPropagation()">' + fn + '</a></td><td class="sz">' + f.size + '</td><td class="tm">' + (f.mtime || '') + '</td><td class="ac">' + actBtns + '</td></tr>';
  });
  if (!rows) rows = '<tr><td colspan="5" class="no"><div style="font-size:48px;opacity:.12;margin-bottom:12px">⬡</div><div style="font-size:14px;color:var(--text3)">暂无文件</div><div style="font-size:11px;color:var(--text3);margin-top:6px;opacity:.6">拖拽文件到上方区域上传</div></td></tr>';

  let pgHtml = '';
  if (hasPrev || hasMore) {
    let pages = Math.ceil(total / limit);
    pgHtml = '<div class="pg"><span style="font-size:11px;color:var(--text3);margin-right:10px">共 ' + total + ' 项 / ' + pages + ' 页</span>';
    if (hasPrev) pgHtml += '<button onclick="gp(' + (page - 1) + ')">◂ 上一页</button>'; else pgHtml += '<button disabled>◂</button>';
    pgHtml += '<span class="pgi">第 ' + page + ' 页</span>';
    if (hasMore) pgHtml += '<button onclick="gp(' + (page + 1) + ')">下一页 ▸</button>'; else pgHtml += '<button disabled>▸</button>';
    pgHtml += '</div>';
  }
  let sa = k => { if (sort !== k) return '↕'; return order === 'asc' ? '↑' : '↓'; };
  let sc1 = sort === 'name' ? ' ac' : '', sc2 = sort === 'size' ? ' ac' : '', sc3 = sort === 'time' ? ' ac' : '';

  let adminPanel = '';
  if (isAdmin) {
    let uListHtml = Object.keys(USERS).map(function (u) {
      return '<div class="ad-user"><span>▸ ' + u + '</span>' + (u === ADMIN ? '<span class="adm">管</span>' : '') + '<div style="margin-left:auto;display:flex;gap:3px"><button onclick="adEdit(\'' + u + '\')" title="改密" style="font-size:11px;padding:3px 6px;background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;color:var(--text2);cursor:pointer">🔑</button>' + (u !== ADMIN ? '<button onclick="adDel(\'' + u + '\')" title="删除用户" style="font-size:11px;padding:3px 6px;background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;color:var(--text2);cursor:pointer">✕</button>' : '') + '</div></div>';
    }).join('');
    adminPanel = '<div class="rbar"><div class="sbar-t">⚙ 管理面板</div><div class="rbar-list">' + uListHtml + '</div><div class="ad-add"><input id="adNewUser" placeholder="新用户名"><input id="adNewPass" type="text" placeholder="密码"><button onclick="adAdd()" class="ripple">+ 添加用户</button></div><div class="proc-panel"><div class="proc-title">⚡ 进程监控</div><div class="proc-stats" id="procStats"><div class="proc-stat"><span class="ps-label">PID</span><span class="ps-val" id="psPid">-</span></div><div class="proc-stat"><span class="ps-label">运行时间</span><span class="ps-val" id="psUp">-</span></div><div class="proc-stat"><span class="ps-label">内存占用</span><span class="ps-val" id="psMem">-</span></div><div class="proc-bar"><div class="proc-fill mem" id="psMemBar" style="width:0%"></div></div><div class="proc-stat"><span class="ps-label">活跃连接</span><span class="ps-val" id="psConn">-</span></div><div class="proc-stat"><span class="ps-label">CPU</span><span class="ps-val" id="psCpu">-</span></div><div class="proc-refresh" id="psRefresh">⏳ 刷新中...</div></div><button class="proc-btn" id="procBtn" onclick="procRestart()">🔄 重启服务</button><button class="pslist-toggle" id="pslistToggle" onclick="psToggle()">📡 活跃传输 ▾</button><div class="pslist" id="pslist"><div style="padding:12px;text-align:center;color:var(--text3);font-size:10px">加载中...</div></div></div></div>';
  }

  // 前端 JS 初始状态通过 window.CD 注入，app.js 保持纯静态（零转义）
  let initScript = '<script>window.CD=' + JSON.stringify({ path: rel, sort: sort, order: order, page: page || 1, limit: limit || 50 }) + ';</script>';

  return '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + t + ' · FIG云盘</title><style>' + CSS + '</style></head><body>' +
    '<div class="hd"><div class="hd-logo"><div class="hd-icon">⬡</div><h1>FIG 云盘</h1></div><span class="hd-ver">V6A</span>' +
    '<span class="hd-user">▸ ' + uname + '</span>' + (isAdmin ? '<span class="hd-admin">⚡管理</span>' : '') +
    '<div class="hd-sp"></div><a href="/FIG%20cloud%20drive/logout" class="hd-out">退出</a></div>' +
    '<div class="wrap"><div class="sbar"><div class="sbar-t">▸ 用户列表</div>' + uhtml +
    '<div class="us-item" style="cursor:pointer" onclick="nav(\'/\u516c\u5171\u6587\u4ef6\u5939\')"><span>▸</span><span>公共文件夹</span></div>' +
    '<div class="sbar-st"><div class="st-h">▸ 存储空间</div><div class="st-info"><div>已用 ' + uused + ' / 总计 ' + utotals + '</div>' +
    '<div class="st-bar"><div class="st-fill" style="width:' + uperc + '%"></div></div>' +
    '<span style="font-size:9px">' + uperc + '% 已用 · 可用 ' + ufree + '</span></div></div></div>' +
    '<div class="mn" id="app" data-p="' + rel + '" data-s="' + sort + '" data-o="' + order + '" data-pg="' + page + '" data-lm="' + limit + '">' +
    '<div class="sr" id="sr"><input placeholder="搜索文件..." oninput="fs(this.value)" autocomplete="off"><button style="background:rgba(255,255,255,.03);border:1px solid var(--bdr);border-radius:2px;padding:5px 12px;font-size:11px;color:var(--text2);cursor:pointer" onclick="cs()">取消</button></div>' +
    '<div class="tb"><div class="bc" id="bc">' + bcHtml + '</div><button onclick="os()" style="background:none;border:none;font-size:16px;cursor:pointer;color:var(--text2);padding:3px 6px;border-radius:2px" title="搜索 /">⌕</button></div>' +
    '<div class="bar" id="bar"><span>已选 <span id="bcnt">0</span> 项</span><div class="sp"></div><button onclick="clr()">取消</button><button onclick="bdl()">批量删除</button><button onclick="bzip()">打包下载</button></div>' +
    '<div class="up" id="uz"><div class="ur">' +
    '<input type="file" id="upfile" multiple onchange="qf(this.files)" style="display:none">' +
    '<button onclick="document.getElementById(\'upfile\').click()" class="up-btn uf ripple">⬆ 上传文件</button>' +
    '<span style="color:var(--text3);font-size:10px;margin:0 3px">|</span>' +
    '<input type="file" id="upfolder" style="display:none" webkitdirectory onchange="qf(this.files)">' +
    '<button onclick="document.getElementById(\'upfolder\').click()" class="up-btn ud">📁 上传文件夹</button>' +
    '<span style="flex:1"></span>' +
    '<span style="color:var(--text3);font-size:11px">拖拽文件到此处上传</span></div>' +
    '<div class="qa" id="qa"><span class="qa-info" id="qai"></span><span style="flex:1"></span><button class="qa-up ripple" onclick="qup()">⬆ 开始上传</button><button class="qa-cl" onclick="qclr()">清空</button></div>' +
    '<div class="pb" id="pb"><div class="pw"><div class="pbi" id="pbr"></div></div><div class="ps-row"><div class="ps" id="pbs"></div><button class="pb-cancel" onclick="cancelUpload()">取消上传</button></div></div></div>' +
    '<div class="fp"><input placeholder="新建文件夹名称" onkeydown="if(event.key===\'Enter\')mkd(this)"><button class="fp-btn ripple" onclick="mkd(this.parentElement.querySelector(\'input\'))">📁 创建</button></div>' +
    '<div class="tbl"><table><thead><tr><th style="width:30px"><input type="checkbox" onchange="sa(this.checked)"></th>' +
    '<th class="sb" onclick="so(\'name\')">名称 <span class="ar' + sc1 + '">' + sa('name') + '</span></th>' +
    '<th class="sb" onclick="so(\'size\')">大小 <span class="ar' + sc2 + '">' + sa('size') + '</span></th>' +
    '<th class="sb" onclick="so(\'time\')">日期 <span class="ar' + sc3 + '">' + sa('time') + '</span></th>' +
    '<th style="width:110px">操作</th></tr></thead>' + rows + '</table></div>' + pgHtml + '</div>' +
    adminPanel + '</div>' +
    '<div class="mk" id="mk"><div class="mc" id="mkc"></div></div>' +
    '<div class="pv-overlay" id="pv" onclick="closePreview()">' +
    '<div class="pv-hd" onclick="event.stopPropagation()">' +
    '<span class="pv-icon">📄</span>' +
    '<span class="pv-title"></span>' +
    '<span class="pv-meta"></span>' +
    '<div class="pv-sp"></div>' +
    '<a class="pv-btn" id="pv-dl" download>⬇ 下载</a>' +
    '<button class="pv-close" onclick="closePreview()">×</button>' +
    '</div>' +
    '<div class="pv-body" id="pv-body" onclick="event.stopPropagation()"></div>' +
    '</div>' +
    '<div class="toast" id="toast"></div>' + initScript + '<script>' + APP_JS + '</script><script>' + PREVIEW_JS + '</script></body></html>';
}

module.exports = { mainPage };
