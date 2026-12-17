"""配置与用户数据读写。

配置文件位于程序目录（安装目录）下的 config.json。
服务端与本地管理端读取同一份配置，从根上避免“端口/管理员/数据目录不一致”的问题。
"""

from __future__ import annotations

import json
import os
import secrets
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from .paths import config_path, default_data_dir
from .version import APP_VERSION


def _read_json(path: Path) -> dict:
    try:
        raw = path.read_text(encoding="utf-8-sig")
        data = json.loads(raw)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_json(path: Path, data: dict) -> None:
    """原子写入，避免断电或并发写入造成配置文件损坏。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(data, fh, ensure_ascii=False, indent=2)
            fh.write("\n")
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _resolve_dir(value: str, base: Path) -> Path:
    raw = Path(os.path.expandvars(str(value))).expanduser()
    if not raw.is_absolute():
        raw = base / raw
    return raw.resolve()


@dataclass
class AppConfig:
    port: int = 8080
    data_dir: Path = field(default_factory=default_data_dir)
    node_path: str = "node"
    admin_user: str = "admin"
    admin_token: str = ""
    auto_start: bool = True
    server_name: str = "FIG 云盘 V6A"
    internal_url: str = ""
    external_url: str = ""
    discovery_port: int = 8098
    path: Path = field(default_factory=config_path)

    @classmethod
    def load(cls, path: Path | None = None, create: bool = True) -> "AppConfig":
        cfg_path = Path(path) if path else config_path()
        raw = _read_json(cfg_path)
        base = cfg_path.parent

        try:
            port = int(str(raw.get("port", 8080)).strip())
        except (TypeError, ValueError):
            port = 8080
        if not 1 <= port <= 65535:
            port = 8080

        data_value = raw.get("data_dir") or str(default_data_dir())
        data_dir = _resolve_dir(str(data_value), base)

        changed = not cfg_path.exists()
        if not data_dir.exists() and not (data_dir / ".users.json").exists():
            fallback = default_data_dir()
            if (fallback / ".users.json").exists():
                data_dir = fallback
                changed = True

        admin_user = str(raw.get("admin_user") or raw.get("admin") or "").strip()
        admin_token = str(raw.get("admin_token") or "").strip()
        node_path = str(raw.get("node_path") or "node").strip() or "node"
        auto_start = bool(raw.get("auto_start", True))
        server_name = str(raw.get("server_name") or "FIG 云盘 V6A").strip() or "FIG 云盘 V6A"
        internal_url = str(raw.get("internal_url") or "").strip()
        external_url = str(raw.get("external_url") or "").strip()
        try:
            discovery_port = int(str(raw.get("discovery_port") or 8098))
        except (TypeError, ValueError):
            discovery_port = 8098
        if not 1 <= discovery_port <= 65535:
            discovery_port = 8098

        cfg = cls(
            port=port,
            data_dir=data_dir,
            node_path=node_path,
            admin_user=admin_user,
            admin_token=admin_token,
            auto_start=auto_start,
            server_name=server_name,
            internal_url=internal_url,
            external_url=external_url,
            discovery_port=discovery_port,
            path=cfg_path,
        )

        if not cfg.admin_token:
            cfg.admin_token = secrets.token_hex(24)
            changed = True
        users = load_users(cfg)
        if users and (not cfg.admin_user or cfg.admin_user not in users):
            cfg.admin_user = next(iter(users))
            changed = True
        if not cfg.admin_user:
            cfg.admin_user = "admin"
            changed = True
        if create and changed:
            cfg.save()
        return cfg

    def save(self) -> None:
        _write_json(
            self.path,
            {
                "version": APP_VERSION,
                "port": str(self.port),
                "data_dir": str(self.data_dir),
                "node_path": self.node_path,
                "admin_user": self.admin_user,
                "admin_token": self.admin_token,
                "auto_start": self.auto_start,
                "server_name": self.server_name,
                "internal_url": self.internal_url,
                "external_url": self.external_url,
                "discovery_port": self.discovery_port,
            },
        )

    def users_file(self) -> Path:
        return self.data_dir / ".users.json"

    def reload_users(self) -> None:
        users = load_users(self)
        if self.admin_user not in users and users:
            self.admin_user = next(iter(users))


def _users_path(cfg: AppConfig | Path) -> Path:
    if isinstance(cfg, AppConfig):
        return cfg.users_file()
    path = Path(cfg)
    if path.suffix.lower() == ".json":
        return path
    return path / ".users.json"


def load_users(cfg: AppConfig | Path) -> dict[str, str]:
    data = _read_json(_users_path(cfg))
    return {str(k): str(v) for k, v in data.items() if str(k)}


def save_users(cfg: AppConfig | Path, users: dict[str, str]) -> None:
    _write_json(_users_path(cfg), {str(k): str(v) for k, v in users.items()})
