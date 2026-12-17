# ☁️ FIG 云盘 V6A — Windows 版

## 📂 文件说明

| 文件 | 作用 |
|------|------|
| `server.js` | 云盘服务端（Node.js，跨平台） |
| `gui.py` | Windows 本地管理端（Python tkinter GUI） |
| `build.py` | 一键打包 .exe 脚本 |
| `config.json` | 运行时配置（可选，自动生成） |

## 🚀 快速开始

### 方式一：直接运行（开发模式）

```cmd
pip install psutil requests
python gui.py
```

GUI 启动后会自动检测并启动 server.js。

### 方式二：打包成独立 .exe

```cmd
python build.py
```

输出文件：`dist/FIG云盘V6A.exe`

将 `dist/server.js` 和 `dist/FIG云盘V6A.exe` 放在同一目录即可。

## 🖥️ 功能

GUI 管理端提供 6 个标签页：

| 标签 | 功能 |
|------|------|
| **仪表盘** | 服务器状态、PID、内存、连接数、用户存储概览 |
| **系统监控** | CPU/内存/磁盘使用率实时图表 |
| **用户管理** | 添加/删除用户、修改密码 |
| **连接管理** | 查看活跃 HTTP 连接 |
| **实时日志** | 服务器 stdout 实时输出 |
| **设置** | 端口/数据目录/Node.js 路径配置 |

## 🌐 访问

GUI 启动服务器后，局域网内其他设备通过浏览器访问：

```
http://<本机IP>:8080
```

管理端自动显示当前 IP 地址，点击可打开浏览器。

## 📝 与 Linux 版的区别

1. **server.js** — 跨平台适配：
   - 磁盘信息：Windows 用 PowerShell `Get-CimInstance Win32_LogicalDisk`
   - ZIP 打包：Windows 用 PowerShell `Compress-Archive`
   - 临时目录：使用 `os.tmpdir()`
2. **管理端** — 从 Web 面板（9090 端口）改为本地 GUI
3. **部署** — systemd → 双击 .exe / 开机自启

## ⚙️ 系统要求

- Windows 10/11
- Node.js 16+（https://nodejs.org）
- 打包需要 Python 3.8+

## 🔧 开机自启

将 `FIG云盘V6A.exe` 快捷方式放入：
```
%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup
```
