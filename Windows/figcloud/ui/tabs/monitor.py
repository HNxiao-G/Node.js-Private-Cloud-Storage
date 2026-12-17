from __future__ import annotations

import tkinter as tk

from ...utils import format_size
from ..theme import (
    ACCENT,
    BG,
    CARD,
    INFO,
    PURPLE,
    TEXT_2,
    TEXT_3,
    WARN,
    mono_font,
    ui_font,
)
from ..widgets import Card, ThinProgress, section_title


class MonitorTab(tk.Frame):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, bg=BG)
        self.app = app
        self._build()

    def _build(self) -> None:
        outer = tk.Frame(self, bg=BG)
        outer.pack(fill=tk.BOTH, expand=True, padx=22, pady=18)

        info_card = Card(outer, padding=16)
        info_card.pack(fill=tk.X, pady=(0, 12))
        section_title(info_card.inner, "系统信息", ACCENT).pack(anchor="w")
        self.info_label = tk.Label(
            info_card.inner,
            text="正在读取系统信息…",
            font=mono_font(10),
            fg=TEXT_2,
            bg=CARD,
            justify="left",
            anchor="w",
        )
        self.info_label.pack(fill=tk.X, pady=(8, 0))

        self.cpu_bar = self._metric(outer, "CPU 使用率", ACCENT)
        self.mem_bar = self._metric(outer, "系统内存使用率", INFO)
        self.disk_bar = self._metric(outer, "云盘存储使用率", PURPLE)

        note = tk.Label(
            outer,
            text="数据每 2 秒自动刷新，磁盘统计针对当前数据目录所在分区。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=BG,
            anchor="w",
        )
        note.pack(fill=tk.X, pady=(4, 0))

    def _metric(self, parent: tk.Misc, title: str, color: str) -> ThinProgress:
        card = Card(parent, padding=14)
        card.pack(fill=tk.X, pady=(0, 10))
        header = tk.Frame(card.inner, bg=CARD)
        header.pack(fill=tk.X)
        section_title(header, title, TEXT_3).pack(side=tk.LEFT)
        value = tk.Label(header, text="0%", font=mono_font(10, "bold"), fg=color, bg=CARD)
        value.pack(side=tk.RIGHT)
        bar = ThinProgress(card.inner, height=8, background=CARD, color=color)
        bar.pack(fill=tk.X, pady=(8, 0))
        bar.value_label = value  # type: ignore[attr-defined]
        return bar

    def update_info(self, info: dict | None) -> None:
        if not info:
            self.info_label.configure(text="无法获取系统信息")
            return
        mem_text = (
            f"系统内存    {format_size(info['mem_used'])} / {format_size(info['mem_total'])}"
            f"    ({info['mem_pct']:.1f}%)"
        )
        disk_text = (
            f"数据分区    {format_size(info['disk_used'])} / {format_size(info['disk_total'])}"
            f"    ({info['disk_pct']:.1f}%)"
        )
        server_text = f"服务进程    PID {info.get('node_pid') or '-'}    版本 {info.get('version') or '-'}"
        self.info_label.configure(text="\n".join([mem_text, disk_text, server_text]))

        self._set_metric(self.cpu_bar, info["cpu"], "CPU ", ACCENT)
        self._set_metric(self.mem_bar, info["mem_pct"], "内存 ", INFO)
        self._set_metric(self.disk_bar, info["disk_pct"], "磁盘 ", PURPLE)

    @staticmethod
    def _set_metric(bar: ThinProgress, value: float, prefix: str, color: str) -> None:
        value = max(0.0, min(100.0, float(value)))
        bar.set(value, color if value < 80 else WARN)
        label = getattr(bar, "value_label", None)
        if label is not None:
            label.configure(text=f"{prefix}{value:.1f}%")
