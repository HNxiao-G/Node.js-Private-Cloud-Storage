"""运行时路径解析：兼容源码运行与 PyInstaller 打包运行。"""

from __future__ import annotations

import os
import sys
from pathlib import Path

from .version import APP_NAME


def is_frozen() -> bool:
    return bool(getattr(sys, "frozen", False))


def project_root() -> Path:
    return Path(__file__).resolve().parent.parent


def app_dir() -> Path:
    """可执行文件所在目录；源码运行时为项目根目录。"""
    if is_frozen():
        return Path(sys.executable).resolve().parent
    return project_root()


def bundle_dir() -> Path:
    """打包后 PyInstaller 解压出的临时资源目录。"""
    if is_frozen() and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return project_root()


def config_path() -> Path:
    return app_dir() / "config.json"


def install_manifest_path(base: Path | None = None) -> Path:
    return (base or app_dir()) / "install.json"


def resource_path(*parts: str) -> Path:
    """优先使用安装目录中的外部资源（便于热更新），其次使用打包内置资源。"""
    relative = Path(*parts)
    for base in (app_dir(), bundle_dir()):
        candidate = base / relative
        if candidate.exists():
            return candidate
    return app_dir() / relative


def icon_path() -> Path | None:
    for base in (app_dir(), bundle_dir(), project_root()):
        candidate = base / "assets" / "figcloud.ico"
        if candidate.is_file():
            return candidate
    return None


def server_root() -> Path:
    """返回同时包含 server.js 与 server/index.js 的目录。"""
    for base in (app_dir(), bundle_dir(), project_root()):
        if (base / "server.js").is_file() and (base / "server" / "index.js").is_file():
            return base
    return app_dir()


def server_entry() -> Path:
    return server_root() / "server.js"


def default_data_dir() -> Path:
    """默认数据目录：优先兼容旧版已存在的数据，避免升级后“数据消失”。"""
    legacy_candidates = [
        Path(os.environ.get("USERPROFILE", str(Path.home()))) / "clouddrive-data",
        project_root() / "data",
    ]
    for candidate in legacy_candidates:
        if (candidate / ".users.json").is_file():
            return candidate
    home = Path(os.environ.get("USERPROFILE", str(Path.home())))
    return home / "FIGCloudData"


def user_profile() -> Path:
    return Path(os.environ.get("USERPROFILE", str(Path.home())))


def _known_folder(csidl: int) -> Path | None:
    if sys.platform != "win32":
        return None
    try:
        import ctypes

        buffer = ctypes.create_unicode_buffer(1024)
        result = ctypes.windll.shell32.SHGetFolderPathW(None, csidl, None, 0, buffer)
        if result == 0 and buffer.value:
            return Path(buffer.value)
    except Exception:
        pass
    return None


def desktop_dir() -> Path:
    return _known_folder(0x0010) or user_profile() / "Desktop"


def start_menu_dir() -> Path:
    folder = _known_folder(0x0002)
    if folder:
        return folder
    appdata = Path(os.environ.get("APPDATA", str(user_profile() / "AppData" / "Roaming")))
    return appdata / "Microsoft" / "Windows" / "Start Menu" / "Programs"


def startup_dir() -> Path:
    folder = _known_folder(0x0007)
    if folder:
        return folder
    appdata = Path(os.environ.get("APPDATA", str(user_profile() / "AppData" / "Roaming")))
    return appdata / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"


def shortcut_name() -> str:
    return f"{APP_NAME}.lnk"


def uninstall_registry_key() -> str:
    return rf"Software\Microsoft\Windows\CurrentVersion\Uninstall\{APP_NAME}"


def local_appdata_programs() -> Path:
    local = Path(os.environ.get("LOCALAPPDATA", str(user_profile() / "AppData" / "Local")))
    return local / "Programs"


def default_install_dir() -> Path:
    """默认安装到用户目录，避免非管理员运行安装器时写入 Program Files 失败。"""
    return local_appdata_programs() / APP_NAME


def legacy_install_dir() -> Path:
    program_files = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
    return program_files / "FIG云盘"
