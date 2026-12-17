"""管理端入口：DPI、单实例、日志、异常兜底。"""

from __future__ import annotations

import ctypes
import logging
import os
import sys
import tempfile
import tkinter as tk
import traceback
from logging.handlers import RotatingFileHandler
from pathlib import Path

from .config import AppConfig
from .logbus import LogBus
from .version import APP_NAME, APP_VERSION

_mutex_handle = None


def enable_dpi_awareness() -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
        return
    except Exception:
        pass
    try:
        ctypes.windll.user32.SetProcessDPIAware()
    except Exception:
        pass


def _message_box(text: str, title: str = APP_NAME, flags: int = 0x40) -> None:
    try:
        ctypes.windll.user32.MessageBoxW(None, text, title, flags)
    except Exception:
        print(text)


def acquire_single_instance() -> bool:
    global _mutex_handle
    if sys.platform != "win32":
        return True
    try:
        kernel32 = ctypes.windll.kernel32
        _mutex_handle = kernel32.CreateMutexW(None, False, "Local\\FIGCloudV6A.GUI")
        if not _mutex_handle:
            return True
        if kernel32.GetLastError() == 183:
            return False
        return True
    except Exception:
        return True


def _log_directory() -> Path:
    base = Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir())) / "FIGCloud" / "logs"
    try:
        base.mkdir(parents=True, exist_ok=True)
        return base
    except OSError:
        fallback = Path(tempfile.gettempdir()) / "FIGCloudLogs"
        try:
            fallback.mkdir(parents=True, exist_ok=True)
        except OSError:
            pass
        return fallback


def setup_logging() -> Path:
    path = _log_directory() / "manager.log"
    handler = RotatingFileHandler(path, maxBytes=1024 * 1024, backupCount=3, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.addHandler(handler)
    logging.info("启动 %s v%s", APP_NAME, APP_VERSION)
    return path


def _set_app_id() -> None:
    if sys.platform != "win32":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("FIG.Cloud.V6A")
    except Exception:
        pass


def main() -> int:
    args = set(sys.argv[1:])
    enable_dpi_awareness()

    if "--version" in args or "-v" in args:
        print(f"{APP_NAME} v{APP_VERSION}")
        return 0

    if "--uninstall" in args:
        from .uninstall import main as uninstall_main

        return uninstall_main()

    if not acquire_single_instance():
        _message_box("FIG 云盘管理端已经在运行。\n\n请在任务栏中切换到已打开的窗口。")
        return 0

    _set_app_id()
    log_path = setup_logging()

    def excepthook(exc_type, exc_value, exc_tb):
        logging.error(
            "未捕获异常\n%s",
            "".join(traceback.format_exception(exc_type, exc_value, exc_tb)),
        )
        _message_box(
            f"程序发生异常：\n{exc_value}\n\n详细信息已写入日志：\n{log_path}",
            APP_NAME,
            0x10,
        )

    sys.excepthook = excepthook

    try:
        config = AppConfig.load()
    except Exception as error:  # noqa: BLE001
        logging.exception("加载配置失败")
        _message_box(f"加载配置文件失败：\n{error}", APP_NAME, 0x10)
        return 1

    logs = LogBus()
    logs.add(f"[系统] 日志文件：{log_path}")

    root = tk.Tk()
    root.withdraw()
    from .ui import theme as ui_theme

    ui_theme.apply_window_icon(root)
    try:
        from .ui.main_window import CloudDriveApp

        app = CloudDriveApp(root, config, logs)
    except Exception as error:  # noqa: BLE001
        logging.exception("初始化界面失败")
        _message_box(f"初始化界面失败：\n{error}", APP_NAME, 0x10)
        try:
            root.destroy()
        except tk.TclError:
            pass
        return 1

    def report_callback_exception(exc_type, exc_value, exc_tb):
        logging.error(
            "界面回调异常\n%s",
            "".join(traceback.format_exception(exc_type, exc_value, exc_tb)),
        )
        try:
            app.toast.show("界面出现异常，详情已写入日志", "error")
        except Exception:
            pass

    root.report_callback_exception = report_callback_exception
    root.deiconify()
    try:
        root.mainloop()
    except KeyboardInterrupt:
        pass
    finally:
        logging.info("管理端退出")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
