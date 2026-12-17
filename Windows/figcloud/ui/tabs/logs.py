from __future__ import annotations

import tkinter as tk
from tkinter import scrolledtext, ttk

from ..theme import (
    ACCENT,
    BG,
    BG_DEEP,
    CARD,
    DANGER,
    INFO,
    TEXT_2,
    TEXT_3,
    mono_font,
    ui_font,
)
from ..widgets import Card, RoundedButton, section_title


class LogsTab(tk.Frame):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, bg=BG)
        self.app = app
        self._seq = 0
        self._max_lines = 4000
        self._build()

    def _build(self) -> None:
        outer = tk.Frame(self, bg=BG)
        outer.pack(fill=tk.BOTH, expand=True, padx=22, pady=18)

        card = Card(outer, padding=0)
        card.pack(fill=tk.BOTH, expand=True)

        header = tk.Frame(card.inner, bg=CARD)
        header.pack(fill=tk.X, padx=14, pady=(12, 8))
        section_title(header, "实时日志", ACCENT).pack(side=tk.LEFT)
        RoundedButton(
            header,
            "清空",
            self.clear,
            "ghost",
            width=68,
            height=30,
            background=CARD,
        ).pack(side=tk.RIGHT)
        RoundedButton(
            header,
            "复制全部",
            self._copy_all,
            "ghost",
            width=90,
            height=30,
            background=CARD,
        ).pack(side=tk.RIGHT, padx=(0, 6))
        self.auto_scroll = tk.BooleanVar(value=True)
        ttk.Checkbutton(
            header,
            text="自动滚动",
            variable=self.auto_scroll,
            style="Card.TCheckbutton",
        ).pack(side=tk.RIGHT, padx=(0, 12))

        self.text = scrolledtext.ScrolledText(
            card.inner,
            bg=BG_DEEP,
            fg=TEXT_2,
            insertbackground=ACCENT,
            font=mono_font(9),
            wrap=tk.WORD,
            relief=tk.FLAT,
            bd=0,
            padx=14,
            pady=12,
            state=tk.NORMAL,
        )
        self.text.pack(fill=tk.BOTH, expand=True, padx=1, pady=(0, 1))
        self.text.tag_config("green", foreground=ACCENT)
        self.text.tag_config("red", foreground=DANGER)
        self.text.tag_config("cyan", foreground=INFO)
        self.text.tag_config("dim", foreground=TEXT_3)
        self.text.configure(state=tk.DISABLED)

        tk.Label(
            card.inner,
            text="提示：日志仅保存在内存中，关闭管理端后清空。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
        ).pack(fill=tk.X, padx=14, pady=(6, 10))

    def pump(self) -> None:
        seq, lines = self.app.logs.since(self._seq)
        if seq == self._seq or not lines:
            self._seq = seq
            return
        self._seq = seq

        at_bottom = True
        try:
            at_bottom = self.text.yview()[1] >= 0.98
        except tk.TclError:
            pass

        self.text.configure(state=tk.NORMAL)
        for line in lines:
            self.text.insert(tk.END, line + "\n", self._tag_for(line))
        self._trim()
        self.text.configure(state=tk.DISABLED)
        if self.auto_scroll.get() and at_bottom:
            self.text.see(tk.END)

    @staticmethod
    def _tag_for(line: str) -> str:
        lowered = line.lower()
        if "[错误]" in line or "error" in lowered or "失败" in line:
            return "red"
        if "[系统]" in line or "已启动" in line or "已停止" in line:
            return "green"
        if "端口" in line or "http" in lowered or "版本" in line:
            return "cyan"
        return "dim"

    def _trim(self) -> None:
        line_count = int(self.text.index("end-1c").split(".")[0])
        if line_count <= self._max_lines:
            return
        remove = line_count - self._max_lines
        self.text.delete("1.0", f"{remove + 1}.0")

    def _copy_all(self) -> None:
        content = self.text.get("1.0", "end-1c")
        self.clipboard_clear()
        self.clipboard_append(content)
        self.app.toast.show("日志已复制", "success")

    def clear(self) -> None:
        self.app.logs.clear()
        self._seq = 0
        self.text.configure(state=tk.NORMAL)
        self.text.delete("1.0", tk.END)
        self.text.configure(state=tk.DISABLED)
