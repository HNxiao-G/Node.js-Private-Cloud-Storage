"""安装 / 升级引擎：保留数据、合并账户、注册卸载信息。"""

from __future__ import annotations

import base64
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Callable

from ..config import load_users
from ..nodeutil import find_node
from ..paths import (
    app_dir,
    bundle_dir,
    default_data_dir,
    default_install_dir,
    desktop_dir,
    install_manifest_path,
    legacy_install_dir,
    local_appdata_programs,
    project_root,
    shortcut_name,
    start_menu_dir,
    startup_dir,
    uninstall_registry_key,
    user_profile,
)
from ..security import hash_password
from ..utils import valid_username
from ..version import APP_EXE_NAME, APP_NAME, APP_PUBLISHER, APP_VERSION, PRODUCT_ID
from ..winproc import find_related_processes, terminate_processes

NO_WINDOW = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0

try:
    import winreg
except ImportError:  # pragma: no cover
    winreg = None  # type: ignore[assignment]


@dataclass
class PreviousInstall:
    version: str
    install_dir: Path
    data_dir: Path
    admin_user: str
    port: int
    auto_start: bool
    source: str
    users_exist: bool

    @property
    def users_file(self) -> Path:
        return self.data_dir / ".users.json"


@dataclass
class InstallOptions:
    install_dir: Path
    data_dir: Path
    port: int
    admin_user: str
    admin_password: str
    create_desktop: bool = True
    create_startmenu: bool = True
    auto_start: bool = False
    startup_shortcut: bool = False
    preserve_accounts: bool = True
    reset_admin_password: bool = False
    stop_running: bool = False
    node_path: str = ""
    previous: PreviousInstall | None = None
    skip_registry: bool = False


class InstallError(Exception):
    def __init__(self, stage: str, error: BaseException | str) -> None:
        self.stage = stage
        self.error = error
        super().__init__(f"{stage}：{error}")


def _read_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_json(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def can_write_dir(path: Path) -> bool:
    probe = Path(path)
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent
    if not probe.is_dir():
        return False
    try:
        handle, name = tempfile.mkstemp(prefix=".figcloud_write_", dir=str(probe))
        os.close(handle)
        os.unlink(name)
        return True
    except OSError:
        return False


def _parse_uninstall_exe(value: str) -> Path | None:
    text = (value or "").strip()
    match = re.match(r'^"([^"]+)"', text)
    if match:
        return Path(match.group(1))
    if text.lower().endswith("--uninstall"):
        text = text[: -len("--uninstall")].strip().strip('"')
        return Path(text) if text else None
    return None


class InstallEngine:
    STAGES = [
        ("check", "校验安装参数"),
        ("stop", "结束运行中的程序"),
        ("dirs", "创建安装与数据目录"),
        ("files", "复制程序文件"),
        ("config", "写入运行配置"),
        ("users", "配置管理员账户"),
        ("shortcuts", "创建快捷方式"),
        ("registry", "注册卸载信息"),
    ]

    def __init__(
        self,
        source_root: Path | None = None,
        source_exe: Path | None = None,
        version: str = APP_VERSION,
    ) -> None:
        frozen = bool(getattr(sys, "frozen", False))
        self.source_root = source_root or (bundle_dir() if frozen else project_root())
        if source_exe is not None:
            self.source_exe = Path(source_exe)
        elif frozen:
            self.source_exe = bundle_dir() / APP_EXE_NAME
        else:
            self.source_exe = project_root() / "dist" / APP_EXE_NAME
        self.version = version
        self.logs: list[str] = []
        self.warnings: list[str] = []
        self._progress: Callable[[int, int, str, str, int], None] = lambda *a: None
        self._log: Callable[[str], None] = lambda s: None
        self._current_stage = self.STAGES[0][1]

    # ── 环境 ──
    def check_sources(self) -> list[str]:
        problems = []
        if not self.source_exe.is_file():
            problems.append(f"缺少主程序文件：{self.source_exe}（请先运行 build.py）")
        elif self.source_exe.stat().st_size < 100_000:
            problems.append("主程序文件不完整，请重新构建")
        if not (self.source_root / "server.js").is_file():
            problems.append("缺少服务端入口文件 server.js")
        server_dir = self.source_root / "server"
        for relative in ("index.js", "routes/index.js", "public/theme.css", "public/app.js"):
            if not (server_dir / relative).is_file():
                problems.append(f"缺少服务端模块：server/{relative}")
        if not (self.source_root / "VERSION").is_file():
            problems.append("缺少版本文件 VERSION")
        return problems

    def detect_previous(self) -> PreviousInstall | None:
        candidates: list[tuple[Path, str | None, str]] = []

        if winreg is not None:
            for hive, hive_name in ((winreg.HKEY_CURRENT_USER, "HKCU"), (winreg.HKEY_LOCAL_MACHINE, "HKLM")):
                try:
                    with winreg.OpenKey(hive, uninstall_registry_key()) as key:
                        def value(name: str) -> str:
                            try:
                                return str(winreg.QueryValueEx(key, name)[0])
                            except OSError:
                                return ""
                        location = value("InstallLocation")
                        uninstall = value("UninstallString")
                        version = value("DisplayVersion")
                        base = Path(location) if location else None
                        if base is None:
                            exe = _parse_uninstall_exe(uninstall)
                            base = exe.parent if exe else None
                        if base is not None:
                            candidates.append((base, version or None, f"registry:{hive_name}"))
                except OSError:
                    continue

        program_files = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
        for base in (
            default_install_dir(),
            legacy_install_dir(),
            program_files / APP_NAME,
            local_appdata_programs() / APP_NAME,
        ):
            candidates.append((base, None, "directory"))

        seen: set[str] = set()
        for base, version, source in candidates:
            try:
                key = str(base.resolve()).lower()
            except OSError:
                key = str(base).lower()
            if key in seen:
                continue
            seen.add(key)
            previous = self._previous_from_dir(base, version, source)
            if previous:
                return previous
        return None

    def _previous_from_dir(self, base: Path, version: str | None, source: str) -> PreviousInstall | None:
        base = Path(base)
        manifest = _read_json(install_manifest_path(base))
        config = _read_json(base / "config.json")
        exe = base / APP_EXE_NAME
        if not manifest and not config and not exe.is_file():
            return None

        detected_version = (
            version
            or str(manifest.get("version") or "")
            or str(config.get("version") or "")
            or "旧版本"
        )

        configured_data = config.get("data_dir") or manifest.get("data_dir")
        data_dir: Path
        if configured_data:
            data_dir = Path(os.path.expandvars(str(configured_data))).expanduser()
            if not data_dir.is_absolute():
                data_dir = base / data_dir
            if not data_dir.exists() and not (data_dir / ".users.json").exists():
                fallback = default_data_dir()
                if (fallback / ".users.json").exists():
                    data_dir = fallback
        else:
            data_dir = default_data_dir()

        users = load_users(data_dir) if data_dir else {}
        admin = str(config.get("admin_user") or manifest.get("admin_user") or "").strip()
        if not admin or admin not in users:
            admin = next(iter(users), admin or "admin")

        try:
            port = int(str(config.get("port") or manifest.get("port") or 8080))
        except (TypeError, ValueError):
            port = 8080

        return PreviousInstall(
            version=detected_version,
            install_dir=base,
            data_dir=data_dir,
            admin_user=admin,
            port=port,
            auto_start=bool(config.get("auto_start", False)),
            source=source,
            users_exist=(data_dir / ".users.json").is_file(),
        )

    def previous_users(self, previous: PreviousInstall | None) -> dict[str, str]:
        if not previous:
            return {}
        if previous.users_file.is_file():
            return load_users(previous.data_dir)
        return {}

    # ── 安装 ──
    def install(
        self,
        options: InstallOptions,
        progress: Callable[[int, int, str, str, int], None] | None = None,
        log: Callable[[str], None] | None = None,
    ) -> None:
        self._progress = progress or (lambda *args: None)
        self._log = log or (lambda line: None)
        self.logs = []
        self.warnings = []

        total = len(self.STAGES)
        for index, (key, label) in enumerate(self.STAGES):
            self._current_stage = label
            self._emit(index, total, "running", label)
            try:
                self._run_stage(key, options)
            except InstallError as error:
                self._emit(index, total, "error", f"{label}失败")
                raise error
            except Exception as error:  # noqa: BLE001
                self._emit(index, total, "error", f"{label}失败")
                raise InstallError(label, error) from error
            self._emit(index, total, "done", label)

        self._emit(total, total, "done", "安装完成")

    def _emit(self, index: int, total: int, status: str, message: str) -> None:
        if index >= total:
            percent = 100
        else:
            fraction = index + (1.0 if status == "done" else 0.5 if status == "running" else 0.5)
            percent = min(99, int(fraction / total * 100))
        self._progress(index, total, status, message, percent)

    def _info(self, message: str) -> None:
        self.logs.append(message)
        self._log(message)

    def _warn(self, message: str) -> None:
        self.warnings.append(message)
        self._info("[警告] " + message)

    def _run_stage(self, key: str, options: InstallOptions) -> None:
        if key == "check":
            self._stage_check(options)
        elif key == "stop":
            self._stage_stop(options)
        elif key == "dirs":
            self._stage_dirs(options)
        elif key == "files":
            self._stage_files(options)
        elif key == "config":
            self._stage_config(options)
        elif key == "users":
            self._stage_users(options)
        elif key == "shortcuts":
            self._stage_shortcuts(options)
        elif key == "registry":
            self._stage_registry(options)

    def _stage_check(self, options: InstallOptions) -> None:
        problems = self.check_sources()
        if problems:
            raise InstallError("校验安装参数", "；".join(problems))
        if not isinstance(options.port, int) or not 1 <= options.port <= 65535:
            raise InstallError("校验安装参数", "端口必须是 1-65535 的整数")
        if not options.install_dir or not options.data_dir:
            raise InstallError("校验安装参数", "安装目录与数据目录不能为空")
        try:
            if options.install_dir.resolve() == options.data_dir.resolve():
                raise InstallError("校验安装参数", "安装目录与数据目录不能相同")
        except OSError:
            pass
        if not valid_username(options.admin_user):
            raise InstallError("校验安装参数", "管理员用户名无效")
        if not can_write_dir(options.install_dir):
            raise InstallError("校验安装参数", f"没有写入安装目录的权限：{options.install_dir}")
        if not can_write_dir(options.data_dir):
            raise InstallError("校验安装参数", f"没有写入数据目录的权限：{options.data_dir}")
        self._info(f"主程序：{self.source_exe}")
        self._info(f"安装目录：{options.install_dir}")
        self._info(f"数据目录：{options.data_dir}")
        self._info(f"目标版本：v{self.version}")

    def _stage_stop(self, options: InstallOptions) -> None:
        directories = [options.install_dir]
        if options.previous:
            directories.append(options.previous.install_dir)
        processes = find_related_processes(directories, [APP_EXE_NAME])
        if not processes:
            self._info("没有检测到正在运行的 FIG 云盘进程")
            return
        names = []
        for process in processes:
            try:
                names.append(f"{process.name()}({process.pid})")
            except Exception:  # noqa: BLE001
                names.append(f"PID {process.pid}")
        if not options.stop_running:
            raise InstallError("结束运行中的程序", "请先关闭正在运行的 FIG 云盘：" + "、".join(names))
        self._info("结束进程：" + "、".join(names))
        ok, message = terminate_processes(processes)
        if not ok:
            raise InstallError("结束运行中的程序", message)
        time.sleep(0.6)

    def _stage_dirs(self, options: InstallOptions) -> None:
        options.install_dir.mkdir(parents=True, exist_ok=True)
        options.data_dir.mkdir(parents=True, exist_ok=True)
        self._info("目录准备完成")

    def _copy_with_retry(self, source: Path, destination: Path, attempts: int = 4) -> None:
        last_error: OSError | None = None
        for _ in range(attempts):
            try:
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, destination)
                return
            except OSError as error:
                last_error = error
                time.sleep(0.5)
        assert last_error is not None
        raise last_error

    def _stage_files(self, options: InstallOptions) -> None:
        install_dir = options.install_dir
        destination_exe = install_dir / APP_EXE_NAME
        same_file = False
        try:
            same_file = destination_exe.exists() and os.path.samefile(self.source_exe, destination_exe)
        except OSError:
            same_file = False
        if not same_file:
            self._copy_with_retry(self.source_exe, destination_exe)
            self._info(f"已复制主程序：{destination_exe.name}")

        source_entry = self.source_root / "server.js"
        destination_entry = install_dir / "server.js"
        try:
            same_entry = destination_entry.exists() and os.path.samefile(source_entry, destination_entry)
        except OSError:
            same_entry = False
        if not same_entry:
            self._copy_with_retry(source_entry, destination_entry)
            self._info("已复制服务端入口 server.js")

        source_server = self.source_root / "server"
        destination_server = install_dir / "server"
        try:
            same_server = source_server.resolve() == destination_server.resolve()
        except OSError:
            same_server = False
        if not same_server:
            if destination_server.exists():
                shutil.rmtree(destination_server)
            shutil.copytree(source_server, destination_server)
            self._info("已复制服务端模块 server/")
        else:
            self._info("服务端模块已位于安装目录，跳过复制")

        for name in ("VERSION", "README.md", "CHANGELOG.md"):
            source = self.source_root / name
            if source.is_file():
                self._copy_with_retry(source, install_dir / name)
        self._info("程序文件复制完成")

    def _stage_config(self, options: InstallOptions) -> None:
        old = _read_json(options.install_dir / "config.json")
        if not old and options.previous:
            old = _read_json(options.previous.install_dir / "config.json")

        node_path = options.node_path or str(old.get("node_path") or "")
        if not node_path:
            info = find_node()
            node_path = info.path if info else "node"

        config = {
            "version": self.version,
            "port": str(options.port),
            "data_dir": str(options.data_dir),
            "node_path": node_path,
            "admin_user": options.admin_user,
            "admin_token": str(old.get("admin_token") or secrets.token_hex(24)),
            "auto_start": bool(options.auto_start),
            "server_name": str(old.get("server_name") or APP_NAME),
            "internal_url": str(old.get("internal_url") or ""),
            "external_url": str(old.get("external_url") or ""),
            "discovery_port": int(old.get("discovery_port") or 8098),
        }
        _write_json(options.install_dir / "config.json", config)
        self._info("已写入运行配置 config.json")

        manifest = {
            "product": PRODUCT_ID,
            "app_name": APP_NAME,
            "version": self.version,
            "publisher": APP_PUBLISHER,
            "install_dir": str(options.install_dir),
            "data_dir": str(options.data_dir),
            "admin_user": options.admin_user,
            "port": options.port,
            "auto_start": bool(options.auto_start),
            "installed_at": datetime.now().isoformat(timespec="seconds"),
            "exe": str(options.install_dir / APP_EXE_NAME),
            "platform": sys.platform,
        }
        _write_json(install_manifest_path(options.install_dir), manifest)
        self._info("已写入安装清单 install.json")

    def _stage_users(self, options: InstallOptions) -> None:
        user_file = options.data_dir / ".users.json"
        existing: dict[str, str] = {}
        if options.preserve_accounts:
            if user_file.is_file():
                existing = load_users(options.data_dir)
            elif options.previous and options.previous.users_file.is_file():
                existing = load_users(options.previous.data_dir)
                self._info("已从旧数据目录迁移账户列表")

        users = dict(existing) if options.preserve_accounts else {}
        admin = options.admin_user
        password = options.admin_password

        if admin not in users:
            if not password:
                raise InstallError("配置管理员账户", "管理员账户不存在，请设置初始密码")
            users[admin] = hash_password(password)
            self._info(f"已创建管理员账户 {admin}")
        elif options.reset_admin_password or not options.preserve_accounts:
            if not password:
                raise InstallError("配置管理员账户", "请设置管理员密码")
            users[admin] = hash_password(password)
            self._info(f"已重置管理员密码：{admin}")
        else:
            self._info(f"保留现有管理员账户：{admin}")

        if not users:
            raise InstallError("配置管理员账户", "没有可用的用户账户")

        _write_json(user_file, users)
        for name in users:
            if valid_username(name):
                (options.data_dir / name).mkdir(parents=True, exist_ok=True)
        self._info(f"账户配置完成，共 {len(users)} 个账户")

    def _create_shortcut(self, link: Path, target: Path, workdir: Path, description: str) -> bool:
        link.parent.mkdir(parents=True, exist_ok=True)

        def quote(value: str) -> str:
            return "'" + str(value).replace("'", "''") + "'"

        script = (
            f"$s=(New-Object -ComObject WScript.Shell).CreateShortcut({quote(str(link))});"
            f"$s.TargetPath={quote(str(target))};"
            f"$s.WorkingDirectory={quote(str(workdir))};"
            f"$s.Description={quote(description)};"
            "$s.Save()"
        )
        encoded = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
        try:
            result = subprocess.run(
                ["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded],
                capture_output=True,
                timeout=20,
                creationflags=NO_WINDOW,
            )
            if result.returncode != 0 or not link.exists():
                detail = (result.stderr or b"").decode("utf-8", errors="replace").strip()
                detail = detail.replace("\r", " ").replace("\n", " ")[-180:]
                self._warn(f"快捷方式创建失败：{link.name}" + (f"（{detail}）" if detail else ""))
                return False
        except (OSError, subprocess.SubprocessError) as error:
            self._warn(f"快捷方式创建失败：{error}")
            return False
        return True

    def _remove_shortcut(self, link: Path) -> None:
        try:
            if link.exists():
                link.unlink()
                self._info(f"已移除旧快捷方式：{link}")
        except OSError:
            pass

    def _stage_shortcuts(self, options: InstallOptions) -> None:
        target = options.install_dir / APP_EXE_NAME
        descriptor = f"{APP_NAME} 管理端"
        if options.create_desktop:
            self._create_shortcut(desktop_dir() / shortcut_name(), target, options.install_dir, descriptor)
        else:
            self._remove_shortcut(desktop_dir() / shortcut_name())
        if options.create_startmenu:
            self._create_shortcut(start_menu_dir() / shortcut_name(), target, options.install_dir, descriptor)
        else:
            self._remove_shortcut(start_menu_dir() / shortcut_name())
        if options.startup_shortcut:
            self._create_shortcut(startup_dir() / shortcut_name(), target, options.install_dir, descriptor)
        else:
            self._remove_shortcut(startup_dir() / shortcut_name())
        self._info("快捷方式配置完成")

    def _stage_registry(self, options: InstallOptions) -> None:
        if options.skip_registry:
            self._info("已跳过注册表卸载信息（静默安装参数）")
            return
        if winreg is None:
            self._warn("当前环境不支持注册表，跳过卸载信息注册")
            return
        target = options.install_dir / APP_EXE_NAME
        key_path = uninstall_registry_key()
        try:
            with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, key_path, 0, winreg.KEY_WRITE) as key:
                values = {
                    "DisplayName": f"{APP_NAME}",
                    "DisplayVersion": self.version,
                    "Publisher": APP_PUBLISHER,
                    "InstallLocation": str(options.install_dir),
                    "DisplayIcon": f"{target},0",
                    "UninstallString": f'"{target}" --uninstall',
                    "QuietUninstallString": f'"{target}" --uninstall',
                    "InstallDate": datetime.now().strftime("%Y%m%d"),
                    "NoModify": 1,
                    "NoRepair": 1,
                    "EstimatedSize": max(1, self._estimated_size_kb(options.install_dir)),
                }
                for name, value in values.items():
                    if isinstance(value, int):
                        winreg.SetValueEx(key, name, 0, winreg.REG_DWORD, value)
                    else:
                        winreg.SetValueEx(key, name, 0, winreg.REG_SZ, value)
            self._info("已注册卸载信息")
        except OSError as error:
            self._warn(f"注册卸载信息失败：{error}")

    @staticmethod
    def _estimated_size_kb(folder: Path) -> int:
        total = 0
        try:
            for root, _dirs, files in os.walk(folder):
                for name in files:
                    try:
                        total += (Path(root) / name).stat().st_size
                    except OSError:
                        continue
        except OSError:
            pass
        return total // 1024

    # ── 启动 / 辅助 ──
    def launch(self, install_dir: Path) -> None:
        exe = Path(install_dir) / APP_EXE_NAME
        if not exe.is_file():
            raise FileNotFoundError(f"找不到程序：{exe}")
        subprocess.Popen([str(exe)], cwd=str(install_dir), close_fds=True)

    def estimated_size_kb(self, install_dir: Path) -> int:
        return self._estimated_size_kb(install_dir)
