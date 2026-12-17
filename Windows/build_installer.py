#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""FIG云盘V6A 安装程序构建脚本"""

import os, sys, subprocess
from pathlib import Path

BASE = Path(__file__).parent

def run(cmd, desc=""):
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
    print("=" * 40)
    print("  FIG 云盘 V6A - 安装程序构建")
    print("=" * 40)
    print()

    # 1. 检查主程序 EXE
    main_exe = BASE / "dist" / "FIG云盘V6A.exe"
    if not main_exe.exists():
        print("[错误] 未找到 FIG云盘V6A.exe")
        print(f"  请先运行 build.py 构建主程序")
        print(f"  期望位置: {main_exe}")
        input("\n按回车退出...")
        sys.exit(1)

    # 2. 检查 server.js
    server_js = BASE / "server.js"
    if not server_js.exists():
        print(f"[错误] 未找到 server.js")
        input("\n按回车退出...")
        sys.exit(1)

    print(f"[1/3] 主程序 EXE: {main_exe} ({main_exe.stat().st_size / 1024 / 1024:.1f} MB)")
    print(f"      server.js:  {server_js} ({server_js.stat().st_size / 1024:.1f} KB)")
    print()

    # 3. 安装依赖
    print("[2/3] 检查构建依赖...")
    for pip in ("pip", "pip3"):
        r = subprocess.run(f"{pip} install pyinstaller -q", shell=True)
        if r.returncode == 0:
            break
    print("[OK]\n")

    # 4. 构建安装程序
    print("[3/3] 打包安装程序...")
    dist_dir = BASE / "dist"

    cmd = (
        'pyinstaller --noconfirm --onefile --windowed '
        '--name "FIG云盘_Setup" '
        f'--add-data "server.js;." '
        f'--add-data "{main_exe};." '
        '--hidden-import tkinter '
        '--hidden-import win32com.client '
        '--clean '
        'installer_gui.py'
    )
    run(cmd, "打包")

    # 5. 输出信息
    setup_exe = dist_dir / "FIG云盘_Setup.exe"
    if setup_exe.exists():
        size_mb = setup_exe.stat().st_size / 1024 / 1024
        print("=" * 40)
        print("  构建成功！")
        print(f"  安装程序: {setup_exe}")
        print(f"  大小: {size_mb:.1f} MB")
        print("=" * 40)
        print()
        print("  使用方式：")
        print("    将 FIG云盘_Setup.exe 发给用户")
        print("    双击运行 -> 按向导完成安装 -> 启动云盘")
        print()
    else:
        print("[错误] 安装程序构建失败")

    input("按回车退出...")

if __name__ == "__main__":
    main()
