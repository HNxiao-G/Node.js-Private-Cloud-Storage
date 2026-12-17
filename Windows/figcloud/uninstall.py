"""卸载程序：由安装后的主程序以 --uninstall 参数启动。"""

from __future__ import annotations

import ctypes
import os
import subprocess
import sys
import tempfile
import time
import tkinter as tk
from pathlib import Path

import psutil

from .config import AppConfig
from .paths import (
    app_dir,
    desktop_dir,
    install_manifest_path,
    shortcut_name,
    start_menu_dir,
    startup_dir,
    uninstall_registry_key,
)
from .version import APP_EXE_NAME, APP_NAME, APP_VERSION
from .winproc import find_related_processes, terminate_processes

try:
    import winreg
except ImportError:  # pragma: no cover - 非 Windows
    winreg = None  # type: ignore[assignment]


def _read_json(path: Path) -> dict:
    try:
        import json

        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _shortcut_paths() -> list[Path]:
    name = shortcut_name()
    return [
        desktop_dir() / name,
        start_menu_dir() / name,
        startup_dir() / name,
    ]


def _remove_shortcuts() -> list[str]:
    removed = []
    for path in _shortcut_paths():
        try:
            if path.exists():
                path.unlink()
                removed.append(str(path))
        except OSError:
            pass
    return removed


def _remove_registry() -> None:
    if winreg is None:
        return
    for hive, prefix in ((winreg.HKEY_CURRENT_USER, "HKCU"), (winreg.HKEY_LOCAL_MACHINE, "HKLM")):
        try:
            winreg.DeleteKey(hive, uninstall_registry_key())
        except OSError:
            pass


def _related_processes(install_dir: Path) -> list[psutil.Process]:
    return find_related_processes([install_dir], [APP_EXE_NAME])


def _terminate_processes(processes: list[psutil.Process]) -> tuple[bool, str]:
    return terminate_processes(processes)


def _powershell_quote(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def _schedule_cleanup(targets: list[Path]) -> None:
    script_path = Path(tempfile.gettempdir()) / f"figcloud_uninstall_{os.getpid()}.ps1"
    wait_pids = [os.getpid()]
    try:
        parent = os.getppid()
        if parent and parent not in wait_pids:
            wait_pids.append(parent)
    except OSError:
        pass
    lines = [
        "$waitPids = @(" + ", ".join(str(pid) for pid in wait_pids) + ")",
        "foreach ($waitPid in $waitPids) { while (Get-Process -Id $waitPid -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 200 } }",
        "Start-Sleep -Milliseconds 500",
    ]
    for target in targets:
        lines.append(f"Remove-Item -LiteralPath {_powershell_quote(str(target))} -Recurse -Force -ErrorAction SilentlyContinue")
    lines.append(f"Remove-Item -LiteralPath {_powershell_quote(str(script_path))} -Force -ErrorAction SilentlyContinue")
    script_path.write_text("\n".join(lines), encoding="utf-8-sig")

    flags = 0
    if sys.platform == "win32":
        flags = (
            getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200)
            | getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        )
    command = [
        "powershell.exe",
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-File",
        str(script_path),
    ]
    breakaway = getattr(subprocess, "CREATE_BREAKAWAY_FROM_JOB", 0x01000000)
    try:
        subprocess.Popen(command, creationflags=flags | breakaway, close_fds=True)
    except OSError:
        subprocess.Popen(command, creationflags=flags, close_fds=True)
    time.sleep(0.8)


def _ui(install_dir: Path, data_dir: Path, version: str) -> None:
    from .ui import theme
    from .ui.theme import (
        ACCENT,
        BG,
        BORDER,
        CARD,
        DANGER,
        TEXT,
        TEXT_2,
        TEXT_3,
        center_window,
        enable_dark_titlebar,
        mono_font,
        ui_font,
    )
    from .ui.widgets import RoundedButton, ask_confirm

    root = tk.Tk()
    root.title(f"卸载 {APP_NAME}")
    root.configure(bg=BG)
    root.resizable(False, False)
    center_window(root, 580, 400)
    theme.apply_theme(root)
    theme.apply_window_icon(root)
    enable_dark_titlebar(root)

    frame = tk.Frame(root, bg=BG)
    frame.pack(fill=tk.BOTH, expand=True, padx=28, pady=24)
    tk.Label(frame, text="卸载 FIG 云盘", font=ui_font(16, "bold"), fg=DANGER, bg=BG, anchor="w").pack(fill=tk.X)
    tk.Label(
        frame,
        text=f"将从本机移除 FIG 云盘 v{version}。",
        font=ui_font(9),
        fg=TEXT_2,
        bg=BG,
        anchor="w",
    ).pack(fill=tk.X, pady=(6, 16))

    info = tk.Frame(frame, bg=CARD, highlightbackground=BORDER, highlightthickness=1)
    info.pack(fill=tk.X, pady=(0, 14))
    tk.Label(
        info,
        text=f"程序目录    {install_dir}\n数据目录    {data_dir}",
        font=mono_font(9),
        fg=TEXT_3,
        bg=CARD,
        justify="left",
        anchor="w",
        padx=14,
        pady=12,
    ).pack(fill=tk.X)

    delete_data = tk.BooleanVar(value=False)
    tk.Checkbutton(
        frame,
        text="同时删除数据目录（用户文件将无法恢复）",
        variable=delete_data,
        font=ui_font(9),
        fg=TEXT_2,
        bg=BG,
        activebackground=BG,
        activeforeground=DANGER,
        selectcolor=theme.SURFACE_2,
        anchor="w",
    ).pack(fill=tk.X, pady=(0, 12))

    note_text = "卸载过程中会结束正在运行的 FIG 云盘服务。快捷方式、开机启动项和注册表卸载信息会一并清理。"
    try:
        if data_dir.resolve().is_relative_to(install_dir.resolve()):
            note_text += "\n注意：数据目录位于程序目录内部，卸载程序目录时数据也会被删除。"
    except (OSError, AttributeError):
        pass
    note = tk.Label(
        frame,
        text=note_text,
        font=ui_font(8),
        fg=TEXT_3,
        bg=BG,
        justify="left",
        anchor="w",
        wraplength=520,
    )
    note.pack(fill=tk.X)

    buttons = tk.Frame(frame, bg=BG)
    buttons.pack(fill=tk.X, pady=(18, 0))

    state = {"busy": False}

    def do_uninstall() -> None:
        if state["busy"]:
            return
        state["busy"] = True
        processes = _related_processes(install_dir)
        if processes:
            names_set = set()
            for process in processes:
                try:
                    names_set.add(process.name())
                except psutil.Error:
                    names_set.add(f"PID {process.pid}")
            names = "、".join(sorted(names_set))
            if not ask_confirm(
                root,
                "结束运行中的程序",
                f"检测到以下程序正在运行：\n\n{names}\n\n是否结束这些进程并继续卸载？",
                confirm_text="结束并卸载",
                danger=True,
            ):
                state["busy"] = False
                return
            ok, message = _terminate_processes(processes)
            if not ok:
                from tkinter import messagebox

                messagebox.showerror("卸载失败", message, parent=root)
                state["busy"] = False
                return

        _remove_shortcuts()
        _remove_registry()

        targets = [install_dir]
        if delete_data.get():
            try:
                if data_dir.resolve() != install_dir.resolve():
                    targets.append(data_dir)
            except OSError:
                targets.append(data_dir)

        try:
            _schedule_cleanup(targets)
        except OSError as error:
            from tkinter import messagebox

            messagebox.showerror("卸载失败", f"无法创建清理任务：{error}", parent=root)
            state["busy"] = False
            return

        root.destroy()

    def cancel() -> None:
        root.destroy()

    RoundedButton(buttons, "取消", cancel, "secondary", width=96, height=38, background=BG).pack(side=tk.RIGHT)
    RoundedButton(buttons, "开始卸载", do_uninstall, "danger", width=116, height=38, background=BG).pack(
        side=tk.RIGHT, padx=(0, 10)
    )
    root.protocol("WM_DELETE_WINDOW", cancel)
    root.mainloop()


def main() -> int:
    if sys.platform == "win32":
        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except Exception:
            pass

    install_dir = app_dir()
    manifest = _read_json(install_manifest_path(install_dir))
    try:
        config = AppConfig.load(create=False)
    except Exception:
        config = None

    data_dir = Path(manifest.get("data_dir") or (config.data_dir if config else install_dir / "data"))
    version = str(manifest.get("version") or APP_VERSION)

    try:
        _ui(install_dir, data_dir, version)
    except Exception as error:  # noqa: BLE001
        try:
            ctypes.windll.user32.MessageBoxW(None, f"卸载程序启动失败：\n{error}", APP_NAME, 0x10)
        except Exception:
            print(error)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
