# FIG 云盘 V6A · Windows 版

一个基于 Node.js + Python/tkinter 的局域网云盘。服务端零外部依赖，管理端与安装向导提供 Windows 图形界面。

当前版本：**6.3.1**（`VERSION` 为唯一版本来源，`figcloud/version.py` 会自动读取）。

## 目录结构

```
deepseek/
├─ server.js                 # 服务端入口（可单独替换）
├─ server/                   # 服务端模块
│  ├─ index.js               # 启动、端口与退出处理
│  ├─ config.js              # 配置与用户文件
│  ├─ security.js            # 会话、PBKDF2 密码、令牌
│  ├─ utils.js               # 路径安全、列表、磁盘、ZIP
│  ├─ multipart.js           # 流式上传解析
│  ├─ pages.js               # 登录页 / 文件管理页模板
│  ├─ routes/index.js        # HTTP 路由、WebDAV、管理 API
│  └─ public/                # theme.css / app.js / favicon
├─ figcloud/                 # Windows 管理端与安装器
│  ├─ app.py                 # 管理端入口（单实例、日志、异常兜底）
│  ├─ server_manager.py      # 服务进程与本地管理 API
│  ├─ config.py              # 配置 / 用户数据读写
│  ├─ security.py            # 与 Node 一致的密码哈希
│  ├─ storage.py             # 服务停止时的本地占用统计
│  ├─ ui/                    # 主题、控件、六个标签页、主窗口
│  ├─ client/                # 桌面客户端（API、配置、界面）
│  ├─ installer/             # 安装引擎与安装向导
│  └─ uninstall.py           # 卸载程序
├─ assets/                   # 程序图标与 EXE 版本信息
├─ client_gui.py             # 桌面客户端入口（PyInstaller 使用）
├─ gui.py                    # 管理端入口（PyInstaller 使用）
├─ installer_gui.py          # 安装向导入口（PyInstaller 使用）
├─ build.py                  # 构建管理端主程序
├─ build_client.py           # 构建桌面客户端
├─ build_installer.py        # 构建安装程序
├─ config.json               # 运行时配置（自动生成/迁移）
└─ VERSION                   # 当前版本号
```

## 快速开始（源码运行）

```powershell
pip install -r requirements.txt
python gui.py          # 管理端 / 服务端
python client_gui.py   # 桌面客户端
```

管理端会在需要时启动 `server.js`。局域网内通过 `http://<本机IP>:8080` 访问；客户端填写该地址即可连接。

## 构建

```powershell
python build.py
python build_client.py
python build_installer.py
```

输出：

- `dist/FIG云盘V6A.exe` — 管理端 / 服务端主程序
- `dist/FIG云盘客户端.exe` — 局域网桌面客户端（可独立分发）
- `dist/FIG云盘_Setup.exe` — 管理端安装包（内置主程序、服务端与安装向导）

主程序同时把 `server.js`、`server/`、`VERSION`、`assets/` 复制到 `dist/`，因此服务端可以在不重新打包主程序的情况下单独替换。

## 桌面客户端

`FIG云盘客户端.exe` 是独立的 Windows 桌面程序，不依赖浏览器：

1. 将客户端 exe 复制到局域网内任意 Windows 电脑。
2. 双击打开，客户端会自动搜索局域网服务器，也可以手动填写内网地址或外网地址。
3. 输入云盘账户和密码，客户端会优先尝试内网，失败后自动尝试外网。

功能：

- 文件 / 文件夹上传，支持拖拽式目录结构（按文件夹上传）。
- 单文件下载、多文件下载、ZIP 打包下载。
- 新建文件夹、重命名、批量删除。
- 图片、文本内置预览；音频内置播放（播放/暂停/停止/进度）；MP4 等视频自动下载后用 Windows 默认播放器播放（含声音）。
- 内网/外网双地址，自动回退；支持局域网 UDP 自动发现。
- 分页、排序、当前页搜索。
- 可选「保持登录状态（24 小时）」，下次打开自动进入。
- 服务器地址与用户名会记住，密码不会保存。
- 自动发现使用 UDP 8098；若 Windows 防火墙拦截，请允许 Node.js 的专用/公用网络访问，或手动填写地址。

构建客户端：

```powershell
python build_client.py
```

**注意：** 客户端只负责访问文件，不包含服务端管理、用户管理或服务控制功能；这些仍由管理端或网页管理员完成。

## 服务端访问地址与自动发现

在管理端「设置 → 访问地址」中可以配置：

- **服务器名称**：显示在客户端自动发现列表中。
- **内网地址**：局域网访问地址；留空时服务端自动检测本机 IPv4。
- **外网地址**：公网域名、公网 IP 或反向代理地址；需要在路由器做端口映射，或使用 HTTPS 反向代理。

客户端会先尝试内网地址，失败后自动尝试外网地址。服务端通过 UDP **8098** 响应局域网发现请求；如自动搜索不到，请检查防火墙是否允许 UDP 8098。

公开接口：

```text
GET /api/info
```

返回服务器名称、版本、端口、内网地址列表、外网地址和发现端口，不需要登录。

## 安装与升级

安装包采用“当前用户安装”，默认安装到：

```
%LOCALAPPDATA%\Programs\FIG 云盘 V6A
```

默认数据目录：

```
%USERPROFILE%\FIGCloudData
```

若检测到旧版 `%USERPROFILE%\clouddrive-data`，会自动沿用。

**升级规则**

- 新版本安装包可以直接覆盖安装旧版本，程序文件整体替换。
- 安装器会识别已安装版本，默认保留数据目录、账户列表和管理员密码。
- `config.json` 中的 `admin_token` 会保留，已启动的管理端无需重新配对。
- 安装前若旧程序正在运行，会提示自动结束进程。
- 卸载信息写入当前用户注册表，可在“设置 → 应用”中卸载，或运行：
  ```powershell
  "C:\Users\<用户>\AppData\Local\Programs\FIG 云盘 V6A\FIG云盘V6A.exe" --uninstall
  ```

版本号遵循语义化版本：

- `PATCH`：缺陷修复，可直接覆盖
- `MINOR`：功能更新，可直接覆盖并保留数据
- `MAJOR`：数据结构或安装布局变更，由安装器执行迁移

### 无人值守安装

安装包支持静默安装，适合批量部署：

```powershell
FIG云盘_Setup.exe --silent --dir="D:\Apps\FIGCloud" --data="D:\FIGCloudData" `
  --port=8080 --admin=admin --password="YourPassword"
```

可选参数：

- `--no-shortcuts`：不创建桌面/开始菜单/开机启动快捷方式
- `--no-registry`：不写入卸载注册表（便携/测试场景）
- `--no-stop`：不自动结束正在运行的旧程序（默认会自动结束）
- `--no-auto-start`：不设置「启动管理端时自动启动服务」
- `--startup`：创建随 Windows 开机启动的启动文件夹快捷方式
- `--no-preserve`：不保留旧账户（需要提供管理员密码）
- `--reset-password`：升级时重置管理员密码
- `--launch`：安装完成后启动管理端
- `--check`：检查安装包内置文件是否完整（返回码 0 表示正常）
- `--version`：输出版本号

静默安装默认会设置服务在管理端启动时自动运行，但不会默认随 Windows 开机启动。

静默安装日志写入 `%TEMP%\figcloud_install.log`。

## 功能

管理端包含六个标签页：

| 标签 | 功能 |
|------|------|
| 仪表盘 | 服务状态、PID、运行时间、内存、连接数、访问地址、用户存储概览 |
| 系统监控 | CPU / 内存 / 数据盘使用率，实时刷新 |
| 用户管理 | 添加 / 删除用户、修改密码、存储占用 |
| 连接管理 | 当前 HTTP 连接与在线时长 |
| 实时日志 | 服务端输出、错误高亮、自动滚动、复制/清空 |
| 设置 | 端口、数据目录、Node.js 路径、自动启动、配置文件 |

网页端支持文件/文件夹上传、拖拽上传、搜索、排序、分页、批量删除/打包下载、图片/视频/音频/PDF/文本预览、WebDAV、公共文件夹、管理员用户管理。

## 配置说明

`config.json` 位于程序目录，管理端与服务端读取同一份配置：

```json
{
  "version": "6.3.1",
  "port": "8080",
  "data_dir": "C:\\Users\\<用户>\\FIGCloudData",
  "node_path": "C:\\Program Files\\nodejs\\node.exe",
  "admin_user": "admin",
  "admin_token": "<本地管理令牌>",
  "auto_start": true
}
```

- `admin_token` 仅用于 `127.0.0.1` 的本地管理请求，不会下发给浏览器。
- 管理员身份由 `admin_user` 决定，安装向导选择的管理员会同步写入服务端。
- 密码使用 PBKDF2-HMAC-SHA256 存储；旧版明文密码仍可登录，登录成功后自动升级为哈希。

## 安全与稳定性

- 路径穿越防护、上传文件名过滤、请求体大小限制、登录失败限流。
- 网页端不包含内联脚本，启用 CSP、`X-Content-Type-Options`、`X-Frame-Options`。
- 管理密钥只接受回环地址；令牌比较使用常量时间。
- 端口冲突、Node.js 缺失、目录无权限等问题会在管理端给出明确提示。
- 管理端采用后台线程轮询，状态刷新不阻塞界面；可接管已在运行的服务。
- 单实例保护：重复启动管理端会提示已运行。

## 系统要求

- 管理端 / 服务端：Windows 10 / 11，Node.js 16 或更高版本（https://nodejs.org）
- 桌面客户端：Windows 10 / 11，无需安装 Node.js
- 源码运行需要 Python 3.10+；打包需要 PyInstaller

## 常见问题

**启动时提示未找到 Node.js**

安装 Node.js 16+ 后，在「设置」中点击「检测」，或重启管理端。安装器不会自动安装 Node.js。

**端口被占用**

在「设置」中修改端口并保存，然后重启服务。安装向导在检测到端口被其他程序占用时会阻止继续。

**忘记管理员密码**

停止服务后，用管理端「用户管理」选中管理员修改密码；管理端在服务停止时会直接写入哈希密码。

**升级后网页仍显示旧界面**

浏览器可能缓存了旧资源。新版资源带有版本查询参数，强制刷新（Ctrl+F5）即可。

**客户端无法连接服务器**

确认服务端已启动、客户端填写的 IP 和端口与管理端显示的访问地址一致，并允许 Windows 防火墙放行该端口。客户端不需要安装 Node.js。

**如何完全卸载**

运行主程序的 `--uninstall`，或在 Windows“设置 → 应用”中找到「FIG 云盘 V6A」。卸载默认保留数据目录，可勾选一并删除。

## 开发者说明

- 服务端入口保持 `server.js` 不变，实际逻辑在 `server/`，便于热替换。
- 修改版本时只需更新 `VERSION`，并同步 `assets/version_info.txt`、`assets/version_info_setup.txt` 中的版本号；构建脚本会校验两者是否一致。
- 本仓库的 `legacy/v6a-original/` 保存了重构前的原始文件，便于对照。
