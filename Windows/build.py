#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""FIG 云盘 V6A 主程序构建脚本。"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

from figcloud.version import APP_EXE_NAME, APP_VERSION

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


def copy_tree(source: Path, destination: Path) -> None:
    if destination.exists():
        shutil.rmtree(destination)
    shutil.copytree(source, destination)


def main() -> None:
    print("=" * 48)
    print(f"  FIG 云盘 V6A - 主程序构建  v{APP_VERSION}")
    print("=" * 48)
    print()

    require(BASE / "gui.py", "程序入口")
    require(BASE / "server.js", "服务端入口")
    require(BASE / "server" / "index.js", "服务端模块")
    require(BASE / "assets" / "figcloud.ico", "程序图标")
    for info_name in ("assets/version_info.txt", "assets/version_info_setup.txt"):
        info_path = BASE / info_name
        if info_path.is_file() and APP_VERSION not in info_path.read_text(encoding="utf-8"):
            print(f"[错误] {info_name} 中的版本号与 VERSION（{APP_VERSION}）不一致")
            pause()
            sys.exit(1)
    require(BASE / "assets" / "version_info.txt", "版本信息")

    run(
        [sys.executable, "-m", "pip", "install", "-q", "pyinstaller", "psutil", "requests"],
        "1/4 检查依赖",
    )

    separator = ";" if os.name == "nt" else ":"
    data_args: list[str] = []
    for source, destination in (
        ("server.js", "."),
        ("server", "server"),
        ("VERSION", "."),
        ("assets", "assets"),
        ("README.md", "."),
        ("CHANGELOG.md", "."),
    ):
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
        "FIG云盘V6A",
        "--icon",
        "assets/figcloud.ico",
        "--version-file",
        "assets/version_info.txt",
        "--hidden-import",
        "psutil",
        "--hidden-import",
        "requests",
        *data_args,
        "gui.py",
    ]
    run(cmd, "2/4 打包主程序")

    print("3/4 复制可替换资源到 dist/ ...")
    DIST.mkdir(parents=True, exist_ok=True)
    copy_tree(BASE / "server", DIST / "server")
    for name in ("server.js", "VERSION", "README.md", "CHANGELOG.md"):
        if (BASE / name).exists():
            shutil.copy2(BASE / name, DIST / name)
    if (BASE / "assets").exists():
        copy_tree(BASE / "assets", DIST / "assets")
    print("  资源复制完成\n")

    exe = DIST / APP_EXE_NAME
    if not exe.exists():
        print("[错误] 未生成主程序")
        pause()
        sys.exit(1)

    size = exe.stat().st_size / 1024 / 1024
    print("=" * 48)
    print("  构建成功")
    print(f"  主程序: {exe}")
    print(f"  大小:   {size:.1f} MB")
    print("=" * 48)
    print()
    print("  下一步：运行 python build_client.py 生成桌面客户端")
    print("        运行 python build_installer.py 生成管理端安装包")
    print()
    pause()


if __name__ == "__main__":
    main()
