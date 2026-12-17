"""客户端本地配置（服务器地址、用户名、可选会话令牌）。"""

from __future__ import annotations

import json
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path


def client_dir() -> Path:
    base = Path(os.environ.get("APPDATA", tempfile.gettempdir())) / "FIGCloudClient"
    try:
        base.mkdir(parents=True, exist_ok=True)
        return base
    except OSError:
        fallback = Path(tempfile.gettempdir()) / "FIGCloudClient"
        fallback.mkdir(parents=True, exist_ok=True)
        return fallback


def client_config_path() -> Path:
    return client_dir() / "client.json"


@dataclass
class ClientConfig:
    server: str = ""
    internal_server: str = ""
    external_server: str = ""
    connection_mode: str = "auto"
    username: str = ""
    session_token: str = ""
    keep_login: bool = False
    last_path: str = "/"
    sort: str = "name"
    order: str = "asc"
    path: Path = None  # type: ignore[assignment]

    def __post_init__(self) -> None:
        if self.path is None:
            self.path = client_config_path()

    @classmethod
    def load(cls) -> "ClientConfig":
        path = client_config_path()
        try:
            data = json.loads(path.read_text(encoding="utf-8-sig"))
            if not isinstance(data, dict):
                data = {}
        except (OSError, ValueError):
            data = {}
        internal = str(data.get("internal_server") or data.get("server") or "").strip()
        external = str(data.get("external_server") or "").strip()
        mode = str(data.get("connection_mode") or "auto").strip().lower()
        if mode not in {"auto", "internal", "external"}:
            mode = "auto"
        return cls(
            server=str(data.get("server") or internal or "").strip(),
            internal_server=internal,
            external_server=external,
            connection_mode=mode,
            username=str(data.get("username") or "").strip(),
            session_token=str(data.get("session_token") or "").strip(),
            keep_login=bool(data.get("keep_login", False)),
            last_path=str(data.get("last_path") or "/"),
            sort=str(data.get("sort") or "name"),
            order=str(data.get("order") or "asc"),
            path=path,
        )

    def save(self) -> None:
        path = self.path
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=str(path.parent))
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
                json.dump(
                    {
                        "server": self.server,
                        "internal_server": self.internal_server,
                        "external_server": self.external_server,
                        "connection_mode": self.connection_mode,
                        "username": self.username,
                        "session_token": self.session_token if self.keep_login else "",
                        "keep_login": bool(self.keep_login),
                        "last_path": self.last_path,
                        "sort": self.sort,
                        "order": self.order,
                    },
                    handle,
                    ensure_ascii=False,
                    indent=2,
                )
                handle.write("\n")
            os.replace(tmp_name, path)
        except Exception:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
            raise

    def clear_session(self) -> None:
        self.session_token = ""
        self.keep_login = False
        try:
            self.save()
        except OSError:
            pass
