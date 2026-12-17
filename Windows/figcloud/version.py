"""版本信息的唯一来源。

升级规则：
- 修订号（PATCH）：缺陷修复，安装包可直接覆盖旧版本。
- 次版本号（MINOR）：功能更新，安装包可直接覆盖旧版本，保留用户数据。
- 主版本号（MAJOR）：数据结构或安装布局变更，升级时由安装器执行迁移。
"""

from pathlib import Path


def _read_version() -> str:
    try:
        return (Path(__file__).resolve().parent.parent / "VERSION").read_text(encoding="utf-8-sig").strip() or "6.1.0"
    except OSError:
        return "6.1.0"


APP_NAME = "FIG 云盘 V6A"
APP_SHORT = "FIG 云盘"
APP_CODENAME = "V6A"
APP_VERSION = _read_version()
APP_PUBLISHER = "FIG"
PRODUCT_ID = "FIGCloud"
COPYRIGHT = "© 2026 FIG"
APP_EXE_NAME = "FIG云盘V6A.exe"
SETUP_EXE_NAME = "FIG云盘_Setup.exe"


def version_tuple(value: str = APP_VERSION) -> tuple[int, ...]:
    """把 "6.1.0" 转换为可比较的元组。"""
    parts: list[int] = []
    for item in str(value).split("."):
        try:
            parts.append(int(item))
        except ValueError:
            parts.append(0)
    return tuple(parts)


def version_display() -> str:
    return f"{APP_CODENAME} · v{APP_VERSION}"
