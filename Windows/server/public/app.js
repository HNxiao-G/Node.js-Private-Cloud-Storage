(function () {
  'use strict';

  const bootstrap = (function () {
    try {
      return JSON.parse(document.getElementById('appState').textContent || '{}');
    } catch (error) {
      return {};
    }
  })();

  const state = {
    path: bootstrap.path || '/',
    sort: bootstrap.sort || 'name',
    order: bootstrap.order || 'asc',
    page: bootstrap.page || 1,
    limit: bootstrap.limit || 50,
    isAdmin: Boolean(bootstrap.isAdmin),
    sel: new Set(),
    q: '',
    uploading: false,
  };

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const tbody = $('#tbody');
  const pgHost = $('#pgHost');
  const bc = $('#bc');
  const bar = $('#bar');
  const selAll = $('#selAll');
  const searchBox = $('#sr');
  const searchInput = $('#searchInput');
  const modal = $('#mk');
  const modalBody = $('#mkc');
  const lightbox = $('#lb');
  const lightboxInner = $('#lbInner');

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type) {
    const host = $('#toast');
    const item = document.createElement('div');
    item.className = 't' + (type ? ' ' + type : '');
    item.textContent = message;
    host.appendChild(item);
    setTimeout(function () {
      item.classList.add('out');
      setTimeout(function () { item.remove(); }, 220);
    }, 2600);
  }

  async function request(url, options) {
    const response = await fetch(url, options || {});
    if (response.status === 401) {
      location.href = '/login';
      throw new Error('登录已失效');
    }
    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch (error) {
      throw new Error('服务器响应格式错误');
    }
    return data;
  }

  function post(url, payload) {
    return request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  function joinPath(name) {
    return (state.path === '/' ? '' : state.path) + '/' + name;
  }

  function encode(value) {
    return encodeURIComponent(value);
  }

  /* ── 渲染 ── */
  function makeButton(action, text, title, extraClass) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.act = action;
    button.title = title;
    button.textContent = text;
    button.setAttribute('aria-label', title);
    if (extraClass) button.className = extraClass;
    return button;
  }

  function buildRow(file) {
    const full = joinPath(file.name);
    const isDir = Boolean(file.isDir);
    const tr = document.createElement('tr');
    tr.className = 'row';
    tr.dataset.name = file.name;
    tr.dataset.path = full;
    tr.dataset.dir = isDir ? '1' : '0';

    const cellSelect = document.createElement('td');
    cellSelect.className = 'c-sel';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'cb';
    checkbox.checked = state.sel.has(file.name);
    checkbox.setAttribute('aria-label', '选择 ' + file.name);
    cellSelect.appendChild(checkbox);

    const cellName = document.createElement('td');
    const icon = document.createElement('span');
    icon.className = 'fi';
    icon.textContent = file.ico || '📄';
    const link = document.createElement('a');
    link.className = 'lk';
    link.textContent = file.name;
    if (isDir) {
      link.href = '/?path=' + encode(full);
      link.dataset.nav = '1';
    } else {
      link.href = '/dl?path=' + encode(full);
      link.dataset.preview = '1';
      link.dataset.path = full;
    }
    cellName.appendChild(icon);
    cellName.appendChild(link);

    const cellSize = document.createElement('td');
    cellSize.className = 'c-size sz';
    cellSize.textContent = file.size || '';

    const cellTime = document.createElement('td');
    cellTime.className = 'c-time tm';
    cellTime.textContent = file.mtime || '';

    const cellActions = document.createElement('td');
    cellActions.className = 'c-act ac';
    cellActions.appendChild(
      isDir
        ? makeButton('zip', '⬇', '打包下载')
        : makeButton('download', '⬇', '下载')
    );
    cellActions.appendChild(makeButton('rename', '✎', '重命名'));
    cellActions.appendChild(makeButton('delete', '✕', '删除', 'btn-del'));

    tr.appendChild(cellSelect);
    tr.appendChild(cellName);
    tr.appendChild(cellSize);
    tr.appendChild(cellTime);
    tr.appendChild(cellActions);
    return tr;
  }

  function emptyRow() {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.className = 'no';
    td.innerHTML = '<div class="no-ico">⬡</div><div class="no-t">此文件夹为空</div><div class="no-s">可拖拽文件到上方区域上传，或点击「新建文件夹」</div>';
    tr.appendChild(td);
    return tr;
  }

  function renderTable(files) {
    tbody.textContent = '';
    if (!files || !files.length) {
      tbody.appendChild(emptyRow());
    } else {
      const fragment = document.createDocumentFragment();
      files.forEach(function (file) { fragment.appendChild(buildRow(file)); });
      tbody.appendChild(fragment);
    }
    syncSelectAll();
  }

  function renderPagination(data) {
    pgHost.textContent = '';
    if (!data.hasPrev && !data.hasMore) return;
    const pages = Math.max(1, Math.ceil(data.total / data.limit));
    const host = document.createElement('div');
    host.className = 'pg';
    const total = document.createElement('span');
    total.className = 'pgt';
    total.textContent = '共 ' + data.total + ' 项 / ' + pages + ' 页';
    host.appendChild(total);

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.textContent = '◂ 上一页';
    prev.disabled = !data.hasPrev;
    if (data.hasPrev) prev.dataset.page = String(data.page - 1);
    host.appendChild(prev);

    const current = document.createElement('span');
    current.className = 'pgi';
    current.textContent = '第 ' + data.page + ' 页';
    host.appendChild(current);

    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = '下一页 ▸';
    next.disabled = !data.hasMore;
    if (data.hasMore) next.dataset.page = String(data.page + 1);
    host.appendChild(next);
    pgHost.appendChild(host);
  }

  function renderBreadcrumb(rel) {
    bc.textContent = '';
    const parts = String(rel || '/').split('/').filter(Boolean);
    if (!parts.length) {
      const span = document.createElement('span');
      span.className = 'cur';
      span.textContent = '根目录';
      bc.appendChild(span);
      return;
    }
    const root = document.createElement('a');
    root.href = '/';
    root.dataset.nav = '/';
    root.textContent = '根目录';
    bc.appendChild(root);

    parts.forEach(function (part, index) {
      const sep = document.createElement('span');
      sep.className = 'sep';
      sep.textContent = '/';
      bc.appendChild(sep);
      const target = '/' + parts.slice(0, index + 1).join('/');
      if (index === parts.length - 1) {
        const span = document.createElement('span');
        span.className = 'cur';
        span.textContent = part;
        bc.appendChild(span);
      } else {
        const link = document.createElement('a');
        link.href = '/?path=' + encode(target);
        link.dataset.nav = target;
        link.textContent = part;
        bc.appendChild(link);
      }
    });
  }

  function syncSort() {
    $$('th[data-sort]').forEach(function (th) {
      const key = th.dataset.sort;
      const arrow = $('[data-ar="' + key + '"]', th);
      if (!arrow) return;
      arrow.classList.toggle('ac', key === state.sort);
      arrow.textContent = key === state.sort ? (state.order === 'asc' ? '↑' : '↓') : '↕';
    });
  }

  function syncSelectAll() {
    const rows = $$('#tbody tr.row').filter(function (row) { return row.style.display !== 'none'; });
    const selected = rows.filter(function (row) { return state.sel.has(row.dataset.name); });
    selAll.checked = rows.length > 0 && selected.length === rows.length;
    selAll.indeterminate = selected.length > 0 && selected.length < rows.length;
  }

  function updateBar() {
    $('#bcnt').textContent = String(state.sel.size);
    bar.classList.toggle('show', state.sel.size > 0);
    syncSelectAll();
  }

  function applySearch(query) {
    state.q = query || '';
    const needle = state.q.trim().toLowerCase();
    $$('#tbody tr.row').forEach(function (row) {
      const name = (row.dataset.name || '').toLowerCase();
      row.style.display = !needle || name.indexOf(needle) >= 0 ? '' : 'none';
    });
    syncSelectAll();
  }

  async function load() {
    try {
      const query = '/api/ls?path=' + encode(state.path)
        + '&sort=' + encode(state.sort)
        + '&order=' + encode(state.order)
        + '&page=' + state.page
        + '&limit=' + state.limit;
      const data = await request(query, { headers: { Accept: 'application/json' } });
      if (!data.ok) {
        toast(data.err || '加载失败', 'err');
        return;
      }
      state.path = data.path;
      state.page = data.page;
      state.limit = data.limit;
      state.sel.clear();
      renderTable(data.files);
      renderPagination(data);
      renderBreadcrumb(data.path);
      syncSort();
      applySearch(state.q);
      updateBar();
      if (state.isAdmin) refreshSizes();
    } catch (error) {
      if (error.message !== '登录已失效') toast('加载失败：' + (error.message || '网络错误'), 'err');
    }
  }

  function nav(target) {
    state.path = target || '/';
    state.page = 1;
    state.q = '';
    closeSearch();
    load();
  }

  function setPage(page) {
    const value = parseInt(page, 10);
    if (!value || value < 1) return;
    state.page = value;
    load();
  }

  function sortBy(key) {
    if (state.sort === key) state.order = state.order === 'asc' ? 'desc' : 'asc';
    else { state.sort = key; state.order = 'asc'; }
    state.page = 1;
    load();
  }

  /* ── 弹窗 ── */
  function openModal(build) {
    modalBody.textContent = '';
    build(modalBody);
    modal.classList.add('show');
    const input = $('input', modalBody);
    if (input) setTimeout(function () { input.focus(); input.select(); }, 30);
  }

  function closeModal() {
    modal.classList.remove('show');
    modalBody.textContent = '';
  }

  function confirmDialog(options) {
    openModal(function (host) {
      const title = document.createElement('h2');
      title.textContent = options.title;
      host.appendChild(title);
      if (options.body) {
        const p = document.createElement('p');
        p.textContent = options.body;
        host.appendChild(p);
      }
      const footer = document.createElement('div');
      footer.className = 'mb';
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'bt2';
      cancel.textContent = '取消';
      cancel.addEventListener('click', closeModal);
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = options.danger ? 'bt3' : 'bt1';
      ok.textContent = options.confirmText || '确定';
      ok.addEventListener('click', function () { closeModal(); options.onConfirm(); });
      footer.appendChild(cancel);
      footer.appendChild(ok);
      host.appendChild(footer);
      setTimeout(function () { ok.focus(); }, 30);
    });
  }

  function promptDialog(options) {
    openModal(function (host) {
      const title = document.createElement('h2');
      title.textContent = options.title;
      host.appendChild(title);
      if (options.label) {
        const label = document.createElement('label');
        label.textContent = options.label;
        host.appendChild(label);
      }
      const input = document.createElement('input');
      input.type = options.type || 'text';
      input.value = options.value || '';
      input.autocomplete = options.type === 'password' ? 'new-password' : 'off';
      host.appendChild(input);
      const error = document.createElement('div');
      error.className = 'mk-err';
      host.appendChild(error);

      const footer = document.createElement('div');
      footer.className = 'mb';
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'bt2';
      cancel.textContent = '取消';
      cancel.addEventListener('click', closeModal);
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'bt1';
      ok.textContent = options.confirmText || '确定';
      ok.addEventListener('click', submit);
      footer.appendChild(cancel);
      footer.appendChild(ok);
      host.appendChild(footer);

      function submit() {
        const value = input.value.trim();
        if (!value) {
          error.textContent = '请输入内容';
          input.focus();
          return;
        }
        if (options.validate) {
          const message = options.validate(value);
          if (message) {
            error.textContent = message;
            input.focus();
            return;
          }
        }
        closeModal();
        options.onConfirm(value);
      }

      input.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') { event.preventDefault(); submit(); }
      });
    });
  }

  /* ── 行操作 ── */
  function renameItem(name) {
    promptDialog({
      title: '重命名',
      label: '新名称',
      value: name,
      confirmText: '保存',
      validate: function (value) {
        if (/[\\/<>:"|?*]/.test(value)) return '名称不能包含 \\ / < > : " | ? *';
        if (value === name) return '名称未变化';
        return '';
      },
      onConfirm: async function (value) {
        try {
          const data = await post('/api/rename', { path: state.path, old: name, new: value });
          if (data.ok) { toast('已重命名'); load(); }
          else toast(data.err || '重命名失败', 'err');
        } catch (error) {
          if (error.message !== '登录已失效') toast('重命名失败', 'err');
        }
      },
    });
  }

  function deleteItem(name, isDir) {
    confirmDialog({
      title: '确认删除',
      body: '将删除' + (isDir ? '文件夹' : '文件') + '「' + name + '」，此操作不可恢复。',
      confirmText: '删除',
      danger: true,
      onConfirm: async function () {
        try {
          const data = await post('/api/del', { path: joinPath(name) });
          if (data.ok) { toast('已删除'); load(); }
          else toast(data.err || '删除失败', 'err');
        } catch (error) {
          if (error.message !== '登录已失效') toast('删除失败', 'err');
        }
      },
    });
  }

  function zipNames(names) {
    if (!names.length) return;
    location.href = '/api/zip?path=' + encode(state.path) + '&names=' + encode(names.join('\n'));
  }

  function handleRowAction(button, row) {
    const action = button.dataset.act;
    const name = row.dataset.name;
    const isDir = row.dataset.dir === '1';
    if (action === 'rename') renameItem(name);
    else if (action === 'delete') deleteItem(name, isDir);
    else if (action === 'zip') zipNames([name]);
    else if (action === 'download') {
      location.href = '/dl?path=' + encode(joinPath(name));
    }
  }

  /* ── 预览 ── */
  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text != null) element.textContent = text;
    return element;
  }

  function preview(filePath, name) {
    const inner = lightboxInner;
    inner.textContent = '';
    const ext = String(name || '').split('.').pop().toLowerCase();
    const url = '/preview?path=' + encode(filePath);
    let content = null;

    if (/^(jpg|jpeg|png|gif|webp|svg|bmp|ico)$/.test(ext)) {
      content = document.createElement('img');
      content.src = url;
      content.alt = name;
    } else if (/^(mp4|webm|ogg)$/.test(ext)) {
      content = document.createElement('video');
      content.src = url;
      content.controls = true;
      content.autoplay = true;
    } else if (/^(mp3|wav|aac|flac)$/.test(ext)) {
      content = makeElement('div', 'lb-audio');
      content.appendChild(makeElement('div', '', '🎵 ' + name));
      const audio = document.createElement('audio');
      audio.src = url;
      audio.controls = true;
      audio.autoplay = true;
      content.appendChild(audio);
    } else if (ext === 'pdf') {
      content = document.createElement('iframe');
      content.src = url;
      content.style.width = '88vw';
      content.style.height = '84vh';
      content.style.border = 'none';
      content.style.background = '#fff';
      content.style.borderRadius = '4px';
    } else if (/^(txt|md|json|js|css|html|xml|py|log|csv|yaml|yml|ini|cfg|conf|sh|bat|c|cpp|h|java|go|rs|ts|jsx|tsx)$/.test(ext)) {
      content = makeElement('pre', '', '加载中…');
      fetch(url, { headers: { Accept: 'text/plain' } })
        .then(function (response) {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          return response.text();
        })
        .then(function (text) { content.textContent = text.slice(0, 200000); })
        .catch(function () { content.textContent = '加载失败'; });
    } else {
      content = makeElement('div', 'lb-unsupported');
      content.appendChild(makeElement('div', '', '📄 ' + name));
      content.appendChild(makeElement('div', '', '此类型暂不支持在线预览'));
      const link = document.createElement('a');
      link.href = '/dl?path=' + encode(filePath);
      link.textContent = '⬇ 下载文件';
      content.appendChild(link);
    }

    if (content) inner.appendChild(content);
    lightbox.classList.add('show');
  }

  function closePreview() {
    lightbox.classList.remove('show');
    lightboxInner.textContent = '';
  }

  /* ── 上传 ── */
  const queue = [];

  function renderQueue() {
    const host = $('#qa');
    if (!queue.length) {
      host.classList.remove('show');
      return;
    }
    let size = 0;
    queue.forEach(function (file) { size += file.size; });
    $('#qai').textContent = '已选择 ' + queue.length + ' 个文件（' + (size / 1048576).toFixed(1) + ' MB）';
    host.classList.add('show');
  }

  function addFiles(list) {
    Array.prototype.forEach.call(list || [], function (file) { queue.push(file); });
    renderQueue();
  }

  function clearQueue() {
    queue.length = 0;
    renderQueue();
  }

  function uploadNow() {
    if (!queue.length || state.uploading) return;
    state.uploading = true;
    const form = new FormData();
    queue.forEach(function (file) {
      form.append('files', file, file.webkitRelativePath || file.name);
    });
    const progress = $('#pb');
    const fill = $('#pbr');
    const status = $('#pbs');
    progress.classList.add('show');
    fill.style.width = '0%';
    status.textContent = '准备上传…';

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/upload?path=' + encode(state.path));
    xhr.upload.onprogress = function (event) {
      if (!event.lengthComputable) return;
      const percent = Math.round((event.loaded / event.total) * 100);
      fill.style.width = percent + '%';
      status.textContent = '上传中… ' + (event.loaded / 1048576).toFixed(1)
        + ' / ' + (event.total / 1048576).toFixed(1) + ' MB（' + percent + '%）';
    };
    xhr.onload = function () {
      state.uploading = false;
      progress.classList.remove('show');
      if (xhr.status === 401) { location.href = '/login'; return; }
      try {
        const data = JSON.parse(xhr.responseText || '{}');
        if (data.ok) {
          toast('上传完成，共 ' + data.count + ' 个文件');
          clearQueue();
          load();
        } else {
          toast(data.err || '上传失败', 'err');
        }
      } catch (error) {
        toast('上传失败：响应异常', 'err');
      }
    };
    xhr.onerror = function () {
      state.uploading = false;
      progress.classList.remove('show');
      toast('上传失败：网络错误', 'err');
    };
    xhr.send(form);
  }

  function bindDropZone() {
    const zone = $('#drop');
    if (!zone) return;
    ['dragenter', 'dragover'].forEach(function (name) {
      zone.addEventListener(name, function (event) {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.add('drag');
      });
    });
    ['dragleave', 'dragend'].forEach(function (name) {
      zone.addEventListener(name, function (event) {
        event.preventDefault();
        zone.classList.remove('drag');
      });
    });
    zone.addEventListener('drop', function (event) {
      event.preventDefault();
      event.stopPropagation();
      zone.classList.remove('drag');
      const files = event.dataTransfer && event.dataTransfer.files;
      if (files && files.length) addFiles(files);
    });
  }

  function createFolder() {
    const input = $('#newFolder');
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    if (/[\\/<>:"|?*]/.test(name)) {
      toast('文件夹名称不能包含 \\ / < > : " | ? *', 'err');
      return;
    }
    post('/api/mkdir', { path: state.path, name: name }).then(function (data) {
      if (data.ok) { input.value = ''; toast('已创建文件夹'); load(); }
      else toast(data.err || '创建失败', 'err');
    }).catch(function (error) {
      if (error.message !== '登录已失效') toast('创建失败', 'err');
    });
  }

  /* ── 搜索 ── */
  function openSearch() {
    searchBox.classList.add('show');
    searchInput.focus();
    searchInput.select();
  }

  function closeSearch() {
    searchBox.classList.remove('show');
    searchInput.value = '';
    state.q = '';
    applySearch('');
  }

  /* ── 管理员 ── */
  function refreshSizes() {
    if (!state.isAdmin) return;
    request('/api/sizes', { headers: { Accept: 'application/json' } }).then(function (data) {
      if (!data.ok || !data.sizes) return;
      $$('.us-size').forEach(function (element) {
        const user = element.dataset.user;
        if (user && data.sizes[user] != null) element.textContent = data.sizes[user];
      });
    }).catch(function () {});
  }

  function addUser() {
    const panel = $('.ad-add');
    if (!panel) return;
    const userInput = $('[data-role="new-user"]', panel);
    const passInput = $('[data-role="new-pass"]', panel);
    const user = userInput.value.trim();
    const pass = passInput.value;
    if (!user || !pass) { toast('请填写用户名和密码', 'warn'); return; }
    if (/[\\/<>:"|?*]/.test(user)) { toast('用户名包含非法字符', 'err'); return; }
    post('/api/admin/adduser', { user: user, pass: pass }).then(function (data) {
      if (data.ok) {
        toast('已添加用户 ' + user);
        userInput.value = '';
        passInput.value = '';
        setTimeout(function () { location.reload(); }, 500);
      } else {
        toast(data.err || '添加失败', 'err');
      }
    }).catch(function (error) {
      if (error.message !== '登录已失效') toast('添加失败', 'err');
    });
  }

  function changePassword(user) {
    promptDialog({
      title: '修改密码',
      label: '用户「' + user + '」的新密码',
      type: 'password',
      confirmText: '保存',
      onConfirm: function (value) {
        post('/api/admin/chpass', { user: user, pass: value }).then(function (data) {
          if (data.ok) toast('密码已修改');
          else toast(data.err || '修改失败', 'err');
        }).catch(function (error) {
          if (error.message !== '登录已失效') toast('修改失败', 'err');
        });
      },
    });
  }

  function deleteUser(user) {
    confirmDialog({
      title: '删除用户',
      body: '确定删除用户「' + user + '」？用户的文件目录会保留在磁盘上。',
      confirmText: '删除',
      danger: true,
      onConfirm: function () {
        post('/api/admin/deluser', { user: user }).then(function (data) {
          if (data.ok) {
            toast('用户已删除');
            setTimeout(function () { location.reload(); }, 500);
          } else {
            toast(data.err || '删除失败', 'err');
          }
        }).catch(function (error) {
          if (error.message !== '登录已失效') toast('删除失败', 'err');
        });
      },
    });
  }

  /* ── 事件绑定 ── */
  function bindEvents() {
    document.addEventListener('click', function (event) {
      const side = event.target.closest('.us-item[data-nav]');
      if (side) {
        nav(side.dataset.nav);
        return;
      }
      if (event.target.closest('[data-act="close-preview"]')) {
        closePreview();
        return;
      }
      if (event.target === modal) closeModal();
      if (event.target === lightbox) closePreview();
    });

    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      if (lightbox.classList.contains('show')) closePreview();
      else if (modal.classList.contains('show')) closeModal();
    });

    bc.addEventListener('click', function (event) {
      const link = event.target.closest('a[data-nav]');
      if (link) { event.preventDefault(); nav(link.dataset.nav); }
    });

    tbody.addEventListener('click', function (event) {
      const button = event.target.closest('button[data-act]');
      if (button) {
        event.stopPropagation();
        handleRowAction(button, button.closest('tr.row'));
        return;
      }
      const link = event.target.closest('a');
      if (link) {
        if (link.dataset.preview) {
          event.preventDefault();
          preview(link.dataset.path, link.textContent);
        } else if (link.dataset.nav) {
          event.preventDefault();
          event.stopPropagation();
          nav(link.dataset.path);
        }
        return;
      }
      if (event.target.closest('input')) return;
      if (event.target.closest('td.c-act')) return;
      const row = event.target.closest('tr.row');
      if (!row) return;
      if (row.dataset.dir === '1') nav(row.dataset.path);
      else preview(row.dataset.path, row.dataset.name);
    });

    tbody.addEventListener('change', function (event) {
      const checkbox = event.target;
      if (!checkbox.classList || !checkbox.classList.contains('cb')) return;
      const row = checkbox.closest('tr.row');
      if (!row) return;
      if (checkbox.checked) state.sel.add(row.dataset.name);
      else state.sel.delete(row.dataset.name);
      updateBar();
    });

    selAll.addEventListener('change', function () {
      const rows = $$('#tbody tr.row').filter(function (row) { return row.style.display !== 'none'; });
      rows.forEach(function (row) {
        if (selAll.checked) state.sel.add(row.dataset.name);
        else state.sel.delete(row.dataset.name);
        const checkbox = $('.cb', row);
        if (checkbox) checkbox.checked = selAll.checked;
      });
      updateBar();
    });

    pgHost.addEventListener('click', function (event) {
      const button = event.target.closest('button[data-page]');
      if (button) setPage(button.dataset.page);
    });

    $$('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () { sortBy(th.dataset.sort); });
    });

    $('#drop').addEventListener('click', function (event) {
      const action = event.target.closest('[data-act]');
      if (!action) return;
      if (action.dataset.act === 'upload-now') uploadNow();
      else if (action.dataset.act === 'upload-clear') clearQueue();
    });

    $('#upfile').addEventListener('change', function () {
      addFiles(this.files);
      this.value = '';
    });
    $('#upfolder').addEventListener('change', function () {
      addFiles(this.files);
      this.value = '';
    });

    $('#newFolder').addEventListener('keydown', function (event) {
      if (event.key === 'Enter') { event.preventDefault(); createFolder(); }
    });

    $('.fp').addEventListener('click', function (event) {
      if (event.target.closest('[data-act="mkdir"]')) createFolder();
    });

    bar.addEventListener('click', function (event) {
      const action = event.target.closest('[data-act]');
      if (!action) return;
      const act = action.dataset.act;
      if (act === 'clear-selection') {
        state.sel.clear();
        $$('#tbody .cb').forEach(function (checkbox) { checkbox.checked = false; });
        updateBar();
      } else if (act === 'batch-zip') {
        zipNames(Array.from(state.sel));
      } else if (act === 'batch-delete') {
        const names = Array.from(state.sel);
        if (!names.length) return;
        confirmDialog({
          title: '确认批量删除',
          body: '将删除选中的 ' + names.length + ' 项，此操作不可恢复。',
          confirmText: '删除',
          danger: true,
          onConfirm: function () {
            post('/api/bdel', { path: state.path, names: names }).then(function (data) {
              if (data.ok) { toast('已删除 ' + data.count + ' 项'); load(); }
              else toast(data.err || '删除失败', 'err');
            }).catch(function (error) {
              if (error.message !== '登录已失效') toast('删除失败', 'err');
            });
          },
        });
      }
    });

    const toggleSearch = $('[data-act="toggle-search"]');
    if (toggleSearch) toggleSearch.addEventListener('click', openSearch);
    $('[data-act="close-search"]').addEventListener('click', closeSearch);
    searchInput.addEventListener('input', function () { applySearch(this.value); });

    const admin = $('.rbar');
    if (admin) {
      admin.addEventListener('click', function (event) {
        const button = event.target.closest('button[data-act]');
        if (!button) return;
        const act = button.dataset.act;
        if (act === 'adduser') addUser();
        else if (act === 'chpass') changePassword(button.dataset.user);
        else if (act === 'deluser') deleteUser(button.dataset.user);
      });
    }

    bindDropZone();
  }

  function init() {
    bindEvents();
    syncSort();
    updateBar();
    if (state.isAdmin) {
      setTimeout(refreshSizes, 700);
      setInterval(refreshSizes, 15000);
    }
  }

  init();
})();
