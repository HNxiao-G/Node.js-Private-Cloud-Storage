"""通用小工具。"""

from __future__ import annotations


def format_size(size: int | float) -> str:
    value = float(size or 0)
    if value <= 0:
        return "0 B"
    units = ["B", "KB", "MB", "GB", "TB", "PB"]
    index = 0
    while value >= 1024 and index < len(units) - 1:
        value /= 1024
        index += 1
    if index == 0:
        return f"{int(value)} B"
    return f"{value:.1f} {units[index]}"


def parse_size(text: str) -> float:
    raw = str(text or "").strip().upper().replace(" ", "")
    if not raw or raw in {"-", "…"}:
        return -1.0
    units = {"B": 1, "KB": 1024, "MB": 1024 ** 2, "GB": 1024 ** 3, "TB": 1024 ** 4, "PB": 1024 ** 5}
    for unit, factor in sorted(units.items(), key=lambda item: len(item[0]), reverse=True):
        if raw.endswith(unit):
            try:
                return float(raw[: -len(unit)]) * factor
            except ValueError:
                return -1.0
    try:
        return float(raw)
    except ValueError:
        return -1.0


RESERVED_USER_NAMES = {
    "公共文件夹", ".users.json", ".", "..",
    "con", "prn", "aux", "nul",
    "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
    "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
}


def valid_username(name: str) -> bool:
    value = (name or "").strip()
    if not value or value != name or len(value) > 64:
        return False
    if value.lower() in RESERVED_USER_NAMES:
        return False
    if any(ch in value for ch in '\\/:*?"<>|'):
        return False
    if value.endswith(".") or value.endswith(" "):
        return False
    return True


def valid_filename(name: str) -> bool:
    value = (name or "").strip()
    if not value or value != name or len(value) > 200:
        return False
    if value in {".", ".."}:
        return False
    if any(ch in value for ch in '<>:"|?*'):
        return False
    if value.endswith(".") or value.endswith(" "):
        return False
    return True
