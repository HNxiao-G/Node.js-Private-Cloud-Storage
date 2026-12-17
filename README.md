# FIG 云盘 · Node.js Private Cloud Storage

一个轻量级私有云盘项目，支持 **Windows** 和 **Linux** 两个平台，核心服务端基于纯 Node.js 实现，零第三方依赖。

当前版本：

- **Windows 版：6.3.1**（管理端 / 服务端 / 安装向导 / 桌面客户端）
- **Linux 版：0.6.x**

## 平台版本

| 平台 | 说明 | 文档 |
|------|------|------|
| Windows | Node.js 服务端 + Python/tkinter 管理端、安装向导、桌面客户端 | [Windows/README.md](Windows/README.md) |
| Linux | 零依赖 Node.js 服务端 + Web 管理端 + systemd 部署脚本 | [linux/README.md](linux/README.md) |

## 功能特性

- 多用户文件管理，普通用户目录隔离，支持公共文件夹
- 文件 / 文件夹上传、下载、ZIP 打包、重命名、批量删除
- 图片、文本、音频内置预览；MP4 等视频调用系统播放器播放（含声音）
- WebDAV 支持，可映射为网络驱动器
- Windows 桌面客户端，无需打开浏览器；支持自动搜索局域网服务器
- 服务端支持内网 / 外网双地址，客户端先内网后外网自动回退
- 管理端支持服务状态、CPU/内存/磁盘监控、用户管理、实时日志
- 安装向导支持覆盖升级、保留数据与账户、静默安装、卸载
- 密码使用 PBKDF2-HMAC-SHA256 存储，兼容旧版明文并自动升级
- 路径穿越防护、上传限制、登录限流、CSP 与安全响应头

## 仓库结构

```text
.
├─ README.md                 # 项目总览
├─ LICENSE
├─ Windows/                  # Windows 版（6.3.1）
│  ├─ server/                # 零依赖 Node.js 服务端
│  ├─ figcloud/              # 管理端、客户端、安装器、卸载程序
│  ├─ assets/                # 图标与 EXE 版本信息
│  ├─ build*.py              # 构建脚本
│  └─ README.md
└─ linux/                    # Linux 版（0.6.x）
   ├─ src/                   # 模块化服务端
   ├─ deploy.sh              # 一键部署
   └─ README.md
```

## 快速开始

### Windows

```powershell
cd Windows
pip install -r requirements.txt
python gui.py          # 管理端 / 服务端
python client_gui.py   # 桌面客户端
```

构建：

```powershell
cd Windows
python build.py
python build_client.py
python build_installer.py
```

### Linux

```bash
cd linux
chmod +x deploy.sh
./deploy.sh
```

或手动：

```bash
CLOUD_ROOT=/path/to/data CLOUD_PORT=8080 node server.js
```

## 下载

构建产物不提交到 Git，推荐从 GitHub Releases 下载；如 Releases 暂未更新，可按下方源码自行构建：

- `FIG.Win6.3.1_Manager.exe` — Windows 管理端 / 服务端
- `FIG.Win6.3.1_Client.exe` — Windows 桌面客户端（绿色单文件）
- `FIG.Win6.3.1_Setup.exe` — Windows 管理端安装包

> 本地构建输出仍使用中文文件名（如 `FIG云盘客户端.exe`）；Releases 附件为兼容 GitHub 上传使用 ASCII 文件名。

发布页：https://github.com/HNxiao-G/Node.js-Private-Cloud-Storage/releases

如自行构建，可参考 `Windows/README.md` 的构建章节。

## 接口协议

- Windows 版：[Windows/接口协议.md](Windows/接口协议.md)
- Linux 版：[linux/接口协议.md](linux/接口协议.md)

## 许可证

[MIT](LICENSE)
