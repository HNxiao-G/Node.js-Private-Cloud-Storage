from __future__ import annotations

import tkinter as tk
from tkinter import ttk

from ..theme import BG, CARD, TEXT_3, mono_font, ui_font
from ..widgets import Card, RoundedButton, section_title


class ConnectionsTab(tk.Frame):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, bg=BG)
        self.app = app
        self._signature = None
        self._build()

    def _build(self) -> None:
        outer = tk.Frame(self, bg=BG)
        outer.pack(fill=tk.BOTH, expand=True, padx=22, pady=18)

        card = Card(outer, padding=0)
        card.pack(fill=tk.BOTH, expand=True)

        header = tk.Frame(card.inner, bg=CARD)
        header.pack(fill=tk.X, padx=16, pady=(14, 10))
        section_title(header, "活跃连接", TEXT_3).pack(side=tk.LEFT)
        self.count_label = tk.Label(header, text="", font=mono_font(9), fg=TEXT_3, bg=CARD)
        self.count_label.pack(side=tk.LEFT, padx=(10, 0))
        RoundedButton(
            header,
            "刷新",
            self.refresh,
            "ghost",
            width=76,
            height=32,
            background=CARD,
        ).pack(side=tk.RIGHT)

        host = tk.Frame(card.inner, bg=CARD)
        host.pack(fill=tk.BOTH, expand=True, padx=1)
        self.tree = ttk.Treeview(
            host,
            columns=("client", "duration"),
            show="headings",
            style="Cyber.Treeview",
        )
        self.tree.heading("client", text="来源地址")
        self.tree.heading("duration", text="在线时长")
        self.tree.column("client", width=420, anchor="w")
        self.tree.column("duration", width=180, anchor="center")
        scroll = ttk.Scrollbar(host, orient=tk.VERTICAL, command=self.tree.yview, style="Cyber.Vertical.TScrollbar")
        self.tree.configure(yscrollcommand=scroll.set)
        self.tree.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        scroll.pack(side=tk.RIGHT, fill=tk.Y)

        tk.Label(
            card.inner,
            text="连接数据来自服务端，仅显示当前保持打开的 HTTP 连接。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
        ).pack(fill=tk.X, padx=16, pady=(8, 12))

    def update_connections(self, connections: list[dict]) -> None:
        signature = tuple((item.get("client", ""), item.get("duration", "")) for item in connections)
        if signature == self._signature:
            return
        self._signature = signature
        self.tree.delete(*self.tree.get_children())
        if not connections:
            self.tree.insert("", tk.END, values=("暂无活跃连接", ""))
        else:
            for item in connections:
                self.tree.insert("", tk.END, values=(item.get("client", ""), item.get("duration", "")))
        self.count_label.configure(text=f"（{len(connections)}）")

    def refresh(self) -> None:
        if not getattr(self.app, "server_running", False):
            self.update_connections([])
            self.app.toast.show("服务未运行", "warn")
            return

        def work():
            return self.app.manager.get_connections()

        self.app.run_async(work, self.update_connections)
