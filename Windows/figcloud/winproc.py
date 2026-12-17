"""Windows 进程查找与结束（安装/卸载共用）。"""

from __future__ import annotations

import os
from pathlib import Path

import psutil


def find_related_processes(install_dirs: list[Path | str], exe_names: list[str] | None = None) -> list[psutil.Process]:
    dirs = []
    for item in install_dirs:
        if not item:
            continue
        try:
            dirs.append(str(Path(item).resolve()).lower())
        except OSError:
            dirs.append(str(item).lower())
    names = {"fig云盘v6a.exe"}
    if exe_names:
        names.update(name.lower() for name in exe_names)

    ignore = {os.getpid()}
    try:
        parent = psutil.Process(os.getpid()).parent()
        if parent is not None:
            ignore.add(parent.pid)
    except (psutil.Error, OSError):
        pass

    result: list[psutil.Process] = []
    for process in psutil.process_iter(["pid", "name", "exe", "cmdline"]):
        if process.pid in ignore:
            continue
        try:
            info = process.info
            name = (info.get("name") or "").lower()
            exe = (info.get("exe") or "").lower()
            cmdline = " ".join(info.get("cmdline") or []).lower()
            if name in names:
                result.append(process)
                continue
            if any(exe.startswith(directory) for directory in dirs):
                result.append(process)
                continue
            if "server.js" in cmdline and any(directory in cmdline for directory in dirs):
                result.append(process)
        except (psutil.Error, OSError):
            continue
    return result


def terminate_processes(processes: list[psutil.Process]) -> tuple[bool, str]:
    for process in processes:
        try:
            process.terminate()
            process.wait(timeout=5)
        except psutil.TimeoutExpired:
            try:
                process.kill()
                process.wait(timeout=3)
            except (psutil.Error, OSError):
                return False, f"无法结束进程 {process.pid}"
        except psutil.NoSuchProcess:
            continue
        except (psutil.Error, OSError) as error:
            return False, f"无法结束进程 {process.pid}：{error}"
    return True, ""
