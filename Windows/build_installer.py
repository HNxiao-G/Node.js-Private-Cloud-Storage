#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""FIG 云盘 V6A 安装包构建脚本。"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

from figcloud.version import APP_EXE_NAME, APP_VERSION, SETUP_EXE_NAME

BASE = Path(__file__).parent
DIST = BASE / "dist"


def run(cmd: list[str], desc: str = "") -> None:
    if desc:
        print(f"[{desc}]")
    print("$ " + " ".join(str(part) for part in cmd))
    result = subprocess.run(cmd, cwd=BASE)
    if result.returncode != 0:
        print(f"\n[错误] 命令失败，退出码 {result.returncode}")
        pause()
        sys.exit(1)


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
    print(f"  FIG 云盘 V6A - 安装包构建  v{APP_VERSION}")
    print("=" * 52)
    print()

    main_exe = DIST / APP_EXE_NAME
    require(main_exe, "主程序（请先运行 build.py）")
    require(BASE / "server.js", "服务端入口")
    require(BASE / "server" / "index.js", "服务端模块")
    require(BASE / "assets" / "figcloud.ico", "程序图标")
    for info_name in ("assets/version_info.txt", "assets/version_info_setup.txt"):
        info_path = BASE / info_name
        if info_path.is_file() and APP_VERSION not in info_path.read_text(encoding="utf-8"):
            print(f"[错误] {info_name} 中的版本号与 VERSION（{APP_VERSION}）不一致")
            pause()
            sys.exit(1)
    require(BASE / "assets" / "version_info_setup.txt", "安装包版本信息")

    print(f"主程序: {main_exe} ({main_exe.stat().st_size / 1024 / 1024:.1f} MB)")
    print()

    run(
        [sys.executable, "-m", "pip", "install", "-q", "pyinstaller", "psutil"],
        "1/3 检查依赖",
    )

    separator = ";" if os.name == "nt" else ":"
    data_args: list[str] = []
    for source, destination in (
        ("server.js", "."),
        ("server", "server"),
        (str(main_exe), "."),
        ("VERSION", "."),
        ("assets", "assets"),
        ("README.md", "."),
        ("CHANGELOG.md", "."),
    ):
        source_path = Path(source)
        if not source_path.is_absolute():
            source_path = BASE / source
        if source_path.exists():
            data_args.extend(["--add-data", f"{source_path}{separator}{destination}"])

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--windowed",
        "--name",
        "FIG云盘_Setup",
        "--icon",
        "assets/figcloud.ico",
        "--version-file",
        "assets/version_info_setup.txt",
        "--hidden-import",
        "psutil",
        *data_args,
        "installer_gui.py",
    ]
    run(cmd, "2/3 打包安装程序")

    setup_exe = DIST / SETUP_EXE_NAME
    if not setup_exe.exists():
        print("[错误] 安装程序构建失败")
        pause()
        sys.exit(1)

    print("=" * 52)
    print("  构建成功")
    print(f"  安装程序: {setup_exe}")
    print(f"  大小:     {setup_exe.stat().st_size / 1024 / 1024:.1f} MB")
    print("=" * 52)
    print()
    print("  使用方式：")
    print("    将 FIG云盘_Setup.exe 发给用户")
    print("    双击运行 -> 按向导完成安装 -> 启动云盘")
    print()
    print("  升级方式：")
    print("    直接运行新版本安装包覆盖安装，数据与账户会保留")
    print()
    pause()


if __name__ == "__main__":
    main()
