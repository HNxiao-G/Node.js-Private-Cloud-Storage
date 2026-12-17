"""线程安全的日志环形缓冲。

界面按序号增量读取，避免每 2 秒清空重绘整段日志造成的闪烁和卡顿。
"""

from __future__ import annotations

import threading
from collections import deque
from datetime import datetime


class LogBus:
    def __init__(self, max_lines: int = 4000) -> None:
        self._lock = threading.Lock()
        self._lines: deque[tuple[int, str]] = deque(maxlen=max_lines)
        self._seq = 0

    def add(self, message: str, stamp: bool = True) -> None:
        text = str(message).rstrip("\r\n")
        if not text:
            return
        if stamp:
            text = f"[{datetime.now():%H:%M:%S}] {text}"
        with self._lock:
            self._seq += 1
            self._lines.append((self._seq, text))

    def snapshot(self) -> list[str]:
        with self._lock:
            return [line for _, line in self._lines]

    def since(self, seq: int) -> tuple[int, list[str]]:
        with self._lock:
            new_lines = [line for number, line in self._lines if number > seq]
            return self._seq, new_lines

    def clear(self) -> None:
        with self._lock:
            self._lines.clear()
            self._seq = 0
