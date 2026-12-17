#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""FIG云盘V6A 构建脚本"""

import os
import sys
import subprocess
from pathlib import Path

BASE = Path(__file__).parent

def run(cmd, desc=""):
    """运行命令，失败则退出"""
    if desc:
        print(f"[{desc}] ", end="", flush=True)
    print(f"$ {cmd}")
    result = subprocess.run(cmd, shell=True, cwd=BASE)
    if result.returncode != 0:
        print(f"\n[错误] 命令失败，退出码 {result.returncode}")
        input("\n按回车退出...")
        sys.exit(1)
    print("[OK]\n")

def main():
    print("=" * 30)
    print("  FIG 云盘 V6A - 构建脚本")
    print("=" * 30)
    print()

    # 1. 检查 Python
    run("python --version", "检测")
    print(f"Python: {sys.version}")
    print()

    # 2. 安装依赖
    for pip in ("pip", "pip3"):
        r = subprocess.run(f"{pip} install pyinstaller psutil requests -q", shell=True)
        if r.returncode == 0:
            break
    else:
        print("[错误] 依赖安装失败")
        input("\n按回车退出...")
        sys.exit(1)
    print("[1/4] 依赖安装 [OK]\n")

    # 3. 检查 server.js
    server_js = BASE / "server.js"
    if not server_js.exists():
        print(f"[错误] 未找到 server.js ({server_js})")
        input("\n按回车退出...")
        sys.exit(1)

    # 4. 构建
    run(
        'pyinstaller --noconfirm --onefile --windowed '
        '--name "FIG云盘V6A" '
        '--add-data "server.js;." '
        '--hidden-import psutil '
        '--hidden-import requests '
        '--clean gui.py',
        "2/4 打包"
    )

    # 5. 复制资源
    print("[3/4] 复制资源文件...")
    dist_dir = BASE / "dist"
    dest = dist_dir / "server.js"
    import shutil
    shutil.copy2(server_js, dest)
    print(f"  server.js -> {dest}")
    print("[OK]\n")

    # 6. 完成
    print("=" * 30)
    print("  构建成功！")
    print(f"  输出: {dist_dir / 'FIG云盘V6A.exe'}")
    print("=" * 30)
    print()

    input("按回车退出...")

if __name__ == "__main__":
    main()
