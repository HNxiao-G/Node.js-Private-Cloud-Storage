"""用户存储占用统计（服务未运行时的本地回退）。"""

from __future__ import annotations

import os
from pathlib import Path

from .config import AppConfig, load_users
from .utils import format_size, parse_size


def folder_size(folder: Path) -> int:
    total = 0
    try:
        with os.scandir(folder) as entries:
            for entry in entries:
                if entry.name == ".users.json":
                    continue
                try:
                    if entry.is_dir(follow_symlinks=False):
                        total += folder_size(Path(entry.path))
                    elif entry.is_file(follow_symlinks=False):
                        total += entry.stat(follow_symlinks=False).st_size
                except OSError:
                    continue
    except OSError:
        return 0
    return total


def local_storage(config: AppConfig) -> list[dict]:
    users = load_users(config)
    result = []
    for name in users:
        size = folder_size(config.data_dir / name)
        result.append(
            {
                "name": name,
                "size": size,
                "size_text": format_size(size),
                "is_admin": name == config.admin_user,
            }
        )
    result.sort(key=lambda item: item["size"], reverse=True)
    return result


def server_storage(config: AppConfig, sizes: dict[str, str]) -> list[dict]:
    users = load_users(config)
    result = []
    for name in users:
        text = sizes.get(name)
        if text is None:
            size = -1
            text = "统计中…"
        else:
            size = int(parse_size(text))
        result.append(
            {
                "name": name,
                "size": max(0, size),
                "size_text": text,
                "is_admin": name == config.admin_user,
            }
        )
    result.sort(key=lambda item: (item["size"] if item["size"] >= 0 else -1, item["name"]), reverse=True)
    return result
