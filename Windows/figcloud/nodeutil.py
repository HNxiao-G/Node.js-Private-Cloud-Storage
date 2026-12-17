"""Node.js 运行时检测。"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
import webbrowser
from dataclasses import dataclass
from pathlib import Path

NO_WINDOW = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
MIN_NODE = (16, 0, 0)
DOWNLOAD_URL = "https://nodejs.org/zh-cn/download"

_cache: dict[str, tuple["NodeInfo | None", float]] = {}


@dataclass(frozen=True)
class NodeInfo:
    path: str
    version: str

    @property
    def version_tuple(self) -> tuple[int, ...]:
        raw = self.version.lstrip("vV").split(".")
        parts: list[int] = []
        for item in raw[:3]:
            try:
                parts.append(int(item))
            except ValueError:
                parts.append(0)
        return tuple(parts)

    @property
    def supported(self) -> bool:
        return self.version_tuple >= MIN_NODE


def _run_version(candidate: str) -> str | None:
    try:
        result = subprocess.run(
            [candidate, "--version"],
            capture_output=True,
            text=True,
            timeout=6,
            creationflags=NO_WINDOW,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    version = (result.stdout or "").strip()
    return version or None


def _candidates(preferred: str | None) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []

    def add(value: str | None) -> None:
        if not value:
            return
        key = value.lower()
        if key in seen:
            return
        seen.add(key)
        result.append(value)

    if preferred:
        add(preferred)
        if preferred.lower() in {"node", "node.exe"}:
            found = shutil.which("node")
            add(found)

    add(shutil.which("node"))

    exe = "node.exe" if sys.platform == "win32" else "node"
    for folder in os.environ.get("PATH", "").split(os.pathsep):
        if folder:
            add(str(Path(folder) / exe))

    if sys.platform == "win32":
        for folder in (
            r"C:\Program Files\nodejs",
            r"C:\Program Files (x86)\nodejs",
            os.path.expandvars(r"%LOCALAPPDATA%\Programs\nodejs"),
            os.path.expandvars(r"%APPDATA%\nvm"),
        ):
            add(str(Path(folder) / exe))

    add("node")
    return result


def find_node(preferred: str | None = None) -> NodeInfo | None:
    cache_key = (preferred or "node").lower()
    cached = _cache.get(cache_key)
    if cached is not None:
        info, stamp = cached
        max_age = 30.0 if info else 5.0
        if time.time() - stamp < max_age:
            return info

    for candidate in _candidates(preferred):
        if candidate not in {"node", "node.exe"} and not Path(candidate).is_file():
            continue
        version = _run_version(candidate)
        if version:
            info = NodeInfo(path=candidate, version=version)
            _cache[cache_key] = (info, time.time())
            return info

    _cache[cache_key] = (None, time.time())
    return None


def clear_cache() -> None:
    _cache.clear()


def open_download_page() -> None:
    webbrowser.open(DOWNLOAD_URL)
