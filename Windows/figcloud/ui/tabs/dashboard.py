from __future__ import annotations

import os
import subprocess
import sys
import tkinter as tk
import webbrowser

from ...netutil import get_local_ip
from ...utils import format_size
from .. import theme
from ..theme import (
    ACCENT,
    ACCENT_2,
    BG,
    BORDER,
    CARD,
    DANGER,
    INFO,
    INFO_DIM,
    PURPLE,
    SURFACE_2,
    TEXT,
    TEXT_2,
    TEXT_3,
    WARN,
    mono_font,
    ui_font,
)
from ..widgets import Card, RoundedButton, StatCard, ThinProgress, section_title


class DashboardTab(tk.Frame):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, bg=BG)
        self.app = app
        self._storage_signature = None
        self._build()

    def _build(self) -> None:
        outer = tk.Frame(self, bg=BG)
        outer.pack(fill=tk.BOTH, expand=True, padx=22, pady=18)

        cards = tk.Frame(outer, bg=BG)
        cards.pack(fill=tk.X)
        for column in range(4):
            cards.grid_columnconfigure(column, weight=1, uniform="card")

        self.status_card = StatCard(cards, "服务状态", "未运行", DANGER)
        self.status_card.grid(row=0, column=0, sticky="nsew", padx=(0, 6))
        self.pid_card = StatCard(cards, "进程 PID", "-", INFO)
        self.pid_card.grid(row=0, column=1, sticky="nsew", padx=6)
        self.uptime_card = StatCard(cards, "运行时间", "-", TEXT_2)
        self.uptime_card.grid(row=0, column=2, sticky="nsew", padx=6)
        self.mem_card = StatCard(cards, "内存占用", "-", PURPLE)
        self.mem_card.grid(row=0, column=3, sticky="nsew", padx=(6, 0))

        row2 = tk.Frame(outer, bg=BG)
        row2.pack(fill=tk.X, pady=(12, 12))
        row2.grid_columnconfigure(0, weight=1)
        row2.grid_columnconfigure(1, weight=2)

        conn_card = Card(row2, padding=14)
        conn_card.grid(row=0, column=0, sticky="nsew", padx=(0, 6))
        section_title(conn_card.inner, "活跃连接", TEXT_3).pack(anchor="w")
        self.conn_value = tk.Label(
            conn_card.inner,
            text="0",
            font=mono_font(22, "bold"),
            fg=PURPLE,
            bg=CARD,
            anchor="w",
        )
        self.conn_value.pack(anchor="w", pady=(2, 0))

        addr_card = Card(row2, padding=14)
        addr_card.grid(row=0, column=1, sticky="nsew", padx=(6, 0))
        section_title(addr_card.inner, "局域网访问地址", TEXT_3).pack(anchor="w")
        address_row = tk.Frame(addr_card.inner, bg=CARD)
        address_row.pack(fill=tk.X, pady=(4, 0))
        self.address_label = tk.Label(
            address_row,
            text="",
            font=mono_font(13, "bold"),
            fg=ACCENT,
            bg=CARD,
            anchor="w",
            cursor="hand2",
        )
        self.address_label.pack(side=tk.LEFT, fill=tk.X, expand=True)
        self.address_label.bind("<Button-1>", lambda _e: self._open_browser())
        self.external_label = tk.Label(
            addr_card.inner,
            text="",
            font=mono_font(8),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
            justify="left",
            wraplength=460,
        )
        self.external_label.pack(fill=tk.X, pady=(4, 0))
        button_row = tk.Frame(addr_card.inner, bg=CARD)
        button_row.pack(fill=tk.X, pady=(10, 0))
        RoundedButton(
            button_row, "打开浏览器", self._open_browser, "secondary", width=104, height=32, background=CARD
        ).pack(side=tk.LEFT)
        RoundedButton(
            button_row, "复制地址", self._copy_address, "ghost", width=90, height=32, background=CARD
        ).pack(side=tk.LEFT, padx=(8, 0))
        RoundedButton(
            button_row, "打开数据目录", self._open_data_dir, "ghost", width=112, height=32, background=CARD
        ).pack(side=tk.LEFT, padx=(8, 0))

        memory_card = Card(outer, padding=14)
        memory_card.pack(fill=tk.X, pady=(0, 12))
        header = tk.Frame(memory_card.inner, bg=CARD)
        header.pack(fill=tk.X)
        section_title(header, "服务内存占用", TEXT_3).pack(side=tk.LEFT)
        self.memory_text = tk.Label(header, text="-", font=mono_font(9), fg=TEXT_3, bg=CARD)
        self.memory_text.pack(side=tk.RIGHT)
        self.memory_bar = ThinProgress(memory_card.inner, height=8, background=CARD, color=ACCENT)
        self.memory_bar.pack(fill=tk.X, pady=(8, 0))

        usage_card = Card(outer, padding=14)
        usage_card.pack(fill=tk.BOTH, expand=True)
        usage_header = tk.Frame(usage_card.inner, bg=CARD)
        usage_header.pack(fill=tk.X)
        section_title(usage_header, "用户存储概览", ACCENT).pack(side=tk.LEFT)
        self.usage_total = tk.Label(usage_header, text="", font=mono_font(9), fg=TEXT_3, bg=CARD)
        self.usage_total.pack(side=tk.RIGHT)
        self.usage_body = tk.Frame(usage_card.inner, bg=CARD)
        self.usage_body.pack(fill=tk.BOTH, expand=True, pady=(10, 0))

        self._render_storage([])
        self.set_address(get_local_ip())

    def set_address(self, ip: str) -> None:
        self._address = f"http://{ip}:{self.app.config.port}"
        self.address_label.configure(text=self._address)
        external = (self.app.config.external_url or "").strip()
        self.external_label.configure(text=f"外网地址：{external}" if external else "")

    def _open_browser(self) -> None:
        webbrowser.open(self._address)

    def _copy_address(self) -> None:
        self.clipboard_clear()
        self.clipboard_append(self._address)
        self.app.toast.show("访问地址已复制", "success")

    def _open_data_dir(self) -> None:
        path = str(self.app.config.data_dir)
        try:
            if sys.platform == "win32":
                os.startfile(path)  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["xdg-open", path])
        except OSError as error:
            self.app.toast.show(f"无法打开目录：{error}", "error")

    def update_stats(self, stats: dict) -> None:
        status = stats.get("status", "stopped")
        if status in {"running", "starting"}:
            self.status_card.set_value("运行中" if status == "running" else "启动中", ACCENT)
        else:
            self.status_card.set_value("未运行", DANGER)
        self.pid_card.set_value(str(stats.get("pid") or "-"))
        self.uptime_card.set_value(str(stats.get("uptime") or "-"))
        self.mem_card.set_value(str(stats.get("mem") or "-"))
        self.conn_value.configure(text=str(stats.get("conns") or 0))
        try:
            percent = float(stats.get("mem_pct") or 0)
        except (TypeError, ValueError):
            percent = 0
        self.memory_bar.set(percent)
        self.memory_text.configure(text=f"系统占比 {percent:.1f}%")

    def update_storage(self, items: list[dict]) -> None:
        signature = tuple((item["name"], item.get("size_text", "")) for item in items)
        if signature == self._storage_signature:
            return
        self._storage_signature = signature
        self._render_storage(items)

    def _render_storage(self, items: list[dict]) -> None:
        for child in self.usage_body.winfo_children():
            child.destroy()

        if not items:
            tk.Label(
                self.usage_body,
                text="暂无用户数据",
                font=ui_font(9),
                fg=TEXT_3,
                bg=CARD,
            ).pack(anchor="w", pady=8)
            self.usage_total.configure(text="")
            return

        total = sum(max(0, int(item.get("size", 0))) for item in items)
        self.usage_total.configure(text=f"合计 {format_size(total)}")

        for item in items[:8]:
            row = tk.Frame(self.usage_body, bg=CARD)
            row.pack(fill=tk.X, pady=4)
            name = item["name"] + ("（管理员）" if item.get("is_admin") else "")
            tk.Label(
                row,
                text=name,
                font=ui_font(9),
                fg=TEXT,
                bg=CARD,
                anchor="w",
                width=18,
            ).pack(side=tk.LEFT)
            tk.Label(
                row,
                text=item.get("size_text", "0 B"),
                font=mono_font(9),
                fg=TEXT_3,
                bg=CARD,
                anchor="e",
                width=12,
            ).pack(side=tk.RIGHT)
            bar_host = tk.Frame(row, bg=CARD)
            bar_host.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=10)
            bar = ThinProgress(bar_host, height=7, background=CARD, color=ACCENT if not item.get("is_admin") else WARN)
            bar.pack(fill=tk.X)
            share = (item.get("size", 0) / total * 100) if total > 0 else 0
            bar.set(share)
