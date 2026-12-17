#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""FIG 云盘 V6A 桌面客户端构建脚本。"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from figcloud.version import APP_VERSION

BASE = Path(__file__).parent
DIST = BASE / "dist"


def pause() -> None:
    try:
        if sys.stdin and sys.stdin.isatty():
            input("\n按回车退出...")
    except EOFError:
        pass


def require(path: Path, description: str) -> None:
    if not path.exists():
        print(f"[错误] 缺少{description}：{path}")
        pause()
        sys.exit(1)


def main() -> None:
    print("=" * 52)
    print(f"  FIG 云盘 V6A - 客户端构建  v{APP_VERSION}")
    print("=" * 52)
    print()

    require(BASE / "client_gui.py", "客户端入口")
    require(BASE / "assets" / "figcloud.ico", "程序图标")
    require(BASE / "assets" / "version_info_client.txt", "客户端版本信息")
    info_path = BASE / "assets" / "version_info_client.txt"
    if APP_VERSION not in info_path.read_text(encoding="utf-8"):
        print(f"[错误] {info_path.name} 中的版本号与 VERSION（{APP_VERSION}）不一致")
        pause()
        sys.exit(1)

    code = subprocess.run(
        [sys.executable, "-m", "pip", "install", "-q", "pyinstaller", "requests", "pillow"],
        cwd=BASE,
    )
    if code.returncode != 0:
        print("[错误] 依赖安装失败")
        pause()
        sys.exit(1)

    separator = ";" if os.name == "nt" else ":"
    data_args: list[str] = []
    for source, destination in (("VERSION", "."), ("assets", "assets")):
        if (BASE / source).exists():
            data_args.extend(["--add-data", f"{source}{separator}{destination}"])

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--windowed",
        "--name",
        "FIG云盘客户端",
        "--icon",
        "assets/figcloud.ico",
        "--version-file",
        "assets/version_info_client.txt",
        "--hidden-import",
        "requests",
        "--hidden-import",
        "PIL.Image",
        "--hidden-import",
        "PIL.ImageTk",
        "--hidden-import",
        "PIL._tkinter_finder",
        *data_args,
        "client_gui.py",
    ]
    print("$ " + " ".join(str(part) for part in cmd))
    result = subprocess.run(cmd, cwd=BASE)
    if result.returncode != 0:
        print(f"\n[错误] 客户端打包失败，退出码 {result.returncode}")
        pause()
        sys.exit(1)

    exe = DIST / "FIG云盘客户端.exe"
    if not exe.exists():
        print("[错误] 未生成客户端程序")
        pause()
        sys.exit(1)

    print("=" * 52)
    print("  构建成功")
    print(f"  客户端: {exe}")
    print(f"  大小:   {exe.stat().st_size / 1024 / 1024:.1f} MB")
    print("=" * 52)
    print()
    print("  将 FIG云盘客户端.exe 复制到局域网内任意 Windows 电脑即可使用。")
    print("  首次打开后填写服务器地址，例如 192.168.1.10:8080。")
    print()
    pause()


if __name__ == "__main__":
    main()
