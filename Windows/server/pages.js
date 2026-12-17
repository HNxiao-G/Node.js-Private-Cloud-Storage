'use strict';

const { escapeHtml } = require('./utils');

function asset(name, version) {
  return `/assets/${name}?v=${encodeURIComponent(version || '1')}`;
}

function documentHead(title, version) {
  return `<!DOCTYPE html><html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#070a10">
<meta name="color-scheme" content="dark">
<title>${escapeHtml(title)}</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${asset('theme.css', version)}">
</head>`;
}

function loginPage(error, version) {
  return `${documentHead('FIG 云盘 · 登录', version)}
<body class="lp-body">
<div class="lp-grid"></div><div class="lp-scan"></div>
<main class="lp-card">
  <div class="lp-logo">
    <div class="lp-icon">⬡</div>
    <h1>FIG 云盘</h1>
    <div class="lp-sub">CLOUD STORAGE · V6A</div>
  </div>
  <form method="post" action="/login" autocomplete="on">
    <div class="lp-fg"><label for="user">用户名</label><input id="user" name="user" placeholder="请输入用户名" autocomplete="username" required autofocus></div>
    <div class="lp-fg"><label for="password">密码</label><input id="password" type="password" name="password" placeholder="请输入密码" autocomplete="current-password" required></div>
    <button type="submit" class="lp-btn">登 录 系 统</button>
    <div class="lp-err">${error ? escapeHtml(error) : ''}</div>
  </form>
  <div class="lp-foot">FIG Cloud · v${escapeHtml(version)}</div>
</main>
</body></html>`;
}

function renderRow(file, rel) {
  const full = rel === '/' ? '/' + file.name : rel + '/' + file.name;
  const isDir = Boolean(file.isDir);
  const href = isDir
    ? '/?path=' + encodeURIComponent(full)
    : '/dl?path=' + encodeURIComponent(full);
  const name = escapeHtml(file.name);
  const actions = [];
  if (isDir) {
    actions.push('<button type="button" data-act="zip" title="打包下载" aria-label="打包下载">⬇</button>');
  } else {
    actions.push('<button type="button" data-act="download" title="下载" aria-label="下载">⬇</button>');
  }
  actions.push('<button type="button" data-act="rename" title="重命名" aria-label="重命名">✎</button>');
  actions.push('<button type="button" data-act="delete" class="btn-del" title="删除" aria-label="删除">✕</button>');

  return `<tr class="row" data-name="${name}" data-path="${escapeHtml(full)}" data-dir="${isDir ? '1' : '0'}">
<td class="c-sel"><input type="checkbox" class="cb" aria-label="选择 ${name}"></td>
<td><span class="fi">${escapeHtml(file.ico)}</span><a class="lk" href="${escapeHtml(href)}" data-path="${escapeHtml(full)}" ${isDir ? 'data-nav="1"' : 'data-preview="1"'}>${name}</a></td>
<td class="c-size sz">${escapeHtml(file.size)}</td>
<td class="c-time tm">${escapeHtml(file.mtime || '')}</td>
<td class="c-act ac">${actions.join('')}</td>
</tr>`;
}

function breadcrumb(rel) {
  const parts = String(rel || '/').split('/').filter(Boolean);
  if (!parts.length) return '<span class="cur">根目录</span>';
  let html = '<a href="/" data-nav="/">根目录</a>';
  for (let index = 0; index < parts.length; index += 1) {
    const target = '/' + parts.slice(0, index + 1).join('/');
    const label = index === parts.length - 1
      ? `<span class="cur">${escapeHtml(parts[index])}</span>`
      : `<a href="/?path=${encodeURIComponent(target)}" data-nav="${escapeHtml(target)}">${escapeHtml(parts[index])}</a>`;
    html += '<span class="sep">/</span>' + label;
  }
  return html;
}

function pagination(page, total, limit, hasPrev, hasMore) {
  if (!hasPrev && !hasMore) return '';
  const pages = Math.max(1, Math.ceil(total / limit));
  let html = '<div class="pg">';
  html += `<span class="pgt">共 ${total} 项 / ${pages} 页</span>`;
  html += hasPrev
    ? `<button type="button" data-page="${page - 1}">◂ 上一页</button>`
    : '<button type="button" disabled>◂ 上一页</button>';
  html += `<span class="pgi">第 ${page} 页</span>`;
  html += hasMore
    ? `<button type="button" data-page="${page + 1}">下一页 ▸</button>`
    : '<button type="button" disabled>下一页 ▸</button>';
  html += '</div>';
  return html;
}

function sidebarUsers(ctx) {
  if (!ctx.isAdmin) {
    const inPublic = ctx.rel === '/公共文件夹' || ctx.rel.startsWith('/公共文件夹/');
    return `<div class="us-item${inPublic ? '' : ' cur'}" data-nav="/"><span>▸</span><span>我的文件</span></div>`;
  }
  const root = `<div class="us-item${ctx.rel === '/' ? ' cur' : ''}" data-nav="/"><span>▸</span><span>📁 根目录</span></div>`;
  return root + (ctx.users || []).map((user) => {
    const active = ctx.rel === '/' + user || ctx.rel.startsWith('/' + user + '/');
    const size = ctx.sizes && ctx.sizes[user] != null ? ctx.sizes[user] : '…';
    return `<div class="us-item${active ? ' cur' : ''}" data-nav="/${escapeHtml(user)}">
<span>▸</span><span>${escapeHtml(user)}</span>${user === ctx.admin ? '<span class="adm">管</span>' : ''}
<span class="us-size" data-user="${escapeHtml(user)}">${escapeHtml(size)}</span></div>`;
  }).join('');
}

function adminPanel(ctx) {
  if (!ctx.isAdmin) return '';
  const rows = (ctx.users || []).map((user) => {
    const size = ctx.sizes && ctx.sizes[user] != null ? ctx.sizes[user] : '…';
    return `<div class="ad-user" data-user="${escapeHtml(user)}">
<span>▸ ${escapeHtml(user)}</span>${user === ctx.admin ? '<span class="adm">管</span>' : ''}
<span class="us-size" data-user="${escapeHtml(user)}">${escapeHtml(size)}</span>
<div class="ad-actions">
<button type="button" data-act="chpass" data-user="${escapeHtml(user)}" title="修改密码">🔑</button>
${user === ctx.admin ? '' : `<button type="button" class="danger" data-act="deluser" data-user="${escapeHtml(user)}" title="删除用户">✕</button>`}
</div></div>`;
  }).join('');

  return `<aside class="rbar">
<div class="sbar-t">⚙ 管理面板</div>
<div class="rbar-list">${rows}</div>
<div class="ad-add">
<input data-role="new-user" placeholder="新用户名" autocomplete="off">
<input data-role="new-pass" type="password" placeholder="初始密码" autocomplete="new-password">
<button type="button" data-act="adduser">+ 添加用户</button>
</div>
</aside>`;
}

function mainPage(ctx) {
  const rows = (ctx.files || []).map((file) => renderRow(file, ctx.rel)).join('');
  const empty = rows ? '' : `<tr><td colspan="5" class="no"><div class="no-ico">⬡</div><div class="no-t">此文件夹为空</div><div class="no-s">可拖拽文件到上方区域上传，或点击「新建文件夹」</div></td></tr>`;
  const state = JSON.stringify({
    path: ctx.rel,
    sort: ctx.sort,
    order: ctx.order,
    page: ctx.page,
    limit: ctx.limit,
    user: ctx.uname,
    isAdmin: Boolean(ctx.isAdmin),
    admin: ctx.admin,
    version: ctx.version,
  }).replace(/</g, '\\u003c');

  const disk = ctx.disk || { pct: 0, usedStr: '-', totalStr: '-' };
  const publicActive = ctx.rel === '/公共文件夹' || ctx.rel.startsWith('/公共文件夹/');

  return `${documentHead('FIG 云盘 · V6A', ctx.version)}
<body>
<header class="hd">
  <div class="hd-logo"><div class="hd-icon">⬡</div><h1>FIG 云盘</h1></div>
  <span class="hd-ver">V6A · v${escapeHtml(ctx.version)}</span>
  <div class="hd-sp"></div>
  <span class="hd-user">👤 ${escapeHtml(ctx.uname)}${ctx.isAdmin ? ' <span class="hd-admin">管理员</span>' : ''}</span>
  <a href="/logout" class="hd-out">退出</a>
</header>
<div class="wrap">
  <aside class="sbar">
    <div class="sbar-t">📂 目录</div>
    <div class="us-item${publicActive ? ' cur' : ''}" data-nav="/公共文件夹"><span>▸</span><span>🌐 公共文件夹</span></div>
    ${sidebarUsers(ctx)}
    <div class="sbar-st">
      <div class="st-h">💾 存储空间</div>
      <div class="st-bar"><div class="st-fill" style="width:${Number(disk.pct) || 0}%"></div></div>
      <div class="st-info">已用 ${escapeHtml(disk.usedStr)} / ${escapeHtml(disk.totalStr)}<br>剩余 ${escapeHtml(disk.freeStr)}</div>
    </div>
  </aside>
  <main class="mn">
    <div class="tb">
      <div class="bc" id="bc">${breadcrumb(ctx.rel)}</div>
      <button type="button" class="tb-btn" data-act="toggle-search">🔍 搜索</button>
    </div>
    <div class="sr" id="sr">
      <input id="searchInput" placeholder="在当前目录中搜索文件名…" autocomplete="off">
      <button type="button" data-act="close-search" aria-label="关闭搜索">✕</button>
    </div>
    <div class="bar" id="bar">
      <span>已选 <b id="bcnt">0</b> 项</span><div class="sp"></div>
      <button type="button" class="danger" data-act="batch-delete">🗑 删除</button>
      <button type="button" data-act="batch-zip">📦 打包下载</button>
      <button type="button" data-act="clear-selection">取消选择</button>
    </div>
    <div class="up" id="drop">
      <div class="ur">
        <label class="up-btn uf">📤 上传文件<input id="upfile" type="file" multiple hidden></label>
        <label class="up-btn ud">📂 上传文件夹<input id="upfolder" type="file" webkitdirectory multiple hidden></label>
        <span class="up-hint">支持拖拽文件到此处上传</span>
      </div>
      <div class="qa" id="qa"><span class="qa-info" id="qai"></span><button type="button" class="qa-up" data-act="upload-now">开始上传</button><button type="button" class="qa-cl" data-act="upload-clear">取消</button></div>
      <div class="pb" id="pb"><div class="pw"><div class="pbi" id="pbr"></div></div><div class="ps" id="pbs"></div></div>
    </div>
    <div class="fp">
      <input id="newFolder" placeholder="新建文件夹名称…" autocomplete="off">
      <button type="button" class="fp-btn" data-act="mkdir">+ 创建</button>
    </div>
    <div class="tbl"><table>
      <thead><tr>
        <th class="c-sel"><input id="selAll" type="checkbox" class="cb" aria-label="全选"></th>
        <th class="sb" data-sort="name">名称 <span class="ar" data-ar="name">↕</span></th>
        <th class="sb c-size" data-sort="size">大小 <span class="ar" data-ar="size">↕</span></th>
        <th class="sb c-time" data-sort="time">日期 <span class="ar" data-ar="time">↕</span></th>
        <th class="c-act">操作</th>
      </tr></thead>
      <tbody id="tbody">${rows}${empty}</tbody>
    </table></div>
    <div id="pgHost">${pagination(ctx.page, ctx.total, ctx.limit, ctx.hasPrev, ctx.hasMore)}</div>
  </main>
  ${adminPanel(ctx)}
</div>
<div class="mk" id="mk"><div class="mc" id="mkc" role="dialog" aria-modal="true"></div></div>
<div class="lb" id="lb"><button type="button" class="lc" data-act="close-preview" aria-label="关闭预览">✕</button><div class="lb-inner" id="lbInner"></div></div>
<div class="toast" id="toast" aria-live="polite"></div>
<script type="application/json" id="appState">${state}</script>
<script src="${asset('app.js', ctx.version)}" defer></script>
<noscript><div style="padding:20px;color:#f1556c">请启用 JavaScript 以使用文件管理功能。</div></noscript>
</body></html>`;
}

module.exports = { loginPage, mainPage };
