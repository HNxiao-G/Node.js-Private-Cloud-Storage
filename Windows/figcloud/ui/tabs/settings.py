from __future__ import annotations

import os
import re
import subprocess
import sys
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, ttk

from ...config import load_users, save_users
from ...netutil import get_local_ip, port_available
from ...nodeutil import clear_cache, find_node, open_download_page
from ...version import APP_VERSION
from ..theme import (
    ACCENT,
    BG,
    CARD,
    DANGER,
    INFO,
    TEXT,
    TEXT_2,
    TEXT_3,
    WARN,
    mono_font,
    ui_font,
)
from ..widgets import (
    Card,
    RoundedButton,
    ask_confirm,
    make_entry,
    section_title,
)


class SettingsTab(tk.Frame):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, bg=BG)
        self.app = app
        self._build()
        self.refresh()

    def _build(self) -> None:
        outer = tk.Frame(self, bg=BG)
        outer.pack(fill=tk.BOTH, expand=True, padx=22, pady=18)

        service_card = Card(outer, padding=16)
        service_card.pack(fill=tk.X, pady=(0, 10))
        section_title(service_card.inner, "服务设置", ACCENT).pack(anchor="w", pady=(0, 10))

        port_row = tk.Frame(service_card.inner, bg=CARD)
        port_row.pack(fill=tk.X, pady=(0, 8))
        tk.Label(port_row, text="服务端口", font=ui_font(9), fg=TEXT_3, bg=CARD, width=10, anchor="w").pack(side=tk.LEFT)
        self.port_entry = make_entry(port_row, width=12)
        self.port_entry.pack(side=tk.LEFT, ipady=5)
        self.port_state = tk.Label(port_row, text="", font=ui_font(9), fg=TEXT_3, bg=CARD)
        self.port_state.pack(side=tk.LEFT, padx=(12, 0))

        data_row = tk.Frame(service_card.inner, bg=CARD)
        data_row.pack(fill=tk.X, pady=(0, 8))
        tk.Label(data_row, text="数据目录", font=ui_font(9), fg=TEXT_3, bg=CARD, width=10, anchor="w").pack(side=tk.LEFT)
        self.data_entry = make_entry(data_row, width=54)
        self.data_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=5)
        RoundedButton(
            data_row, "浏览", self._browse_data, "secondary", width=68, height=32, background=CARD
        ).pack(side=tk.LEFT, padx=(8, 0))

        node_row = tk.Frame(service_card.inner, bg=CARD)
        node_row.pack(fill=tk.X, pady=(0, 8))
        tk.Label(node_row, text="Node.js", font=ui_font(9), fg=TEXT_3, bg=CARD, width=10, anchor="w").pack(side=tk.LEFT)
        self.node_entry = make_entry(node_row, width=54)
        self.node_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=5)
        RoundedButton(
            node_row, "检测", self._detect_node, "secondary", width=68, height=32, background=CARD
        ).pack(side=tk.LEFT, padx=(8, 0))
        self.node_state = tk.Label(
            service_card.inner,
            text="",
            font=mono_font(8),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
        )
        self.node_state.pack(fill=tk.X, padx=(78, 0), pady=(0, 4))

        self.auto_start = tk.BooleanVar(value=True)
        ttk.Checkbutton(
            service_card.inner,
            text="启动管理端时自动启动服务",
            variable=self.auto_start,
            style="Card.TCheckbutton",
        ).pack(anchor="w", pady=(4, 0))

        action_row = tk.Frame(service_card.inner, bg=CARD)
        action_row.pack(fill=tk.X, pady=(12, 0))
        RoundedButton(
            action_row,
            "保存设置",
            self._save,
            "primary",
            width=104,
            height=36,
            background=CARD,
        ).pack(side=tk.LEFT)
        RoundedButton(
            action_row,
            "打开配置文件",
            self._open_config,
            "ghost",
            width=112,
            height=36,
            background=CARD,
        ).pack(side=tk.LEFT, padx=(8, 0))
        RoundedButton(
            action_row,
            "下载 Node.js",
            open_download_page,
            "ghost",
            width=104,
            height=36,
            background=CARD,
        ).pack(side=tk.LEFT, padx=(8, 0))

        access_card = Card(outer, padding=16)
        access_card.pack(fill=tk.X, pady=(0, 10))
        section_title(access_card.inner, "访问地址", ACCENT).pack(anchor="w", pady=(0, 8))

        name_row = tk.Frame(access_card.inner, bg=CARD)
        name_row.pack(fill=tk.X, pady=(0, 6))
        tk.Label(name_row, text="服务器名称", font=ui_font(9), fg=TEXT_3, bg=CARD, width=10, anchor="w").pack(side=tk.LEFT)
        self.name_entry = make_entry(name_row, width=36)
        self.name_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=5)

        internal_row = tk.Frame(access_card.inner, bg=CARD)
        internal_row.pack(fill=tk.X, pady=(0, 6))
        tk.Label(internal_row, text="内网地址", font=ui_font(9), fg=TEXT_3, bg=CARD, width=10, anchor="w").pack(side=tk.LEFT)
        self.internal_entry = make_entry(internal_row, width=42)
        self.internal_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=5)
        RoundedButton(
            internal_row, "自动检测", self._detect_internal, "secondary", width=86, height=32, background=CARD
        ).pack(side=tk.LEFT, padx=(8, 0))

        external_row = tk.Frame(access_card.inner, bg=CARD)
        external_row.pack(fill=tk.X, pady=(0, 4))
        tk.Label(external_row, text="外网地址", font=ui_font(9), fg=TEXT_3, bg=CARD, width=10, anchor="w").pack(side=tk.LEFT)
        self.external_entry = make_entry(external_row, width=42)
        self.external_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=5)
        tk.Label(
            access_card.inner,
            text="内网地址留空时由服务端自动检测；外网地址需在路由器做端口映射或使用反向代理。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
            justify="left",
            wraplength=620,
        ).pack(fill=tk.X, pady=(2, 0))

        about_card = Card(outer, padding=16)
        about_card.pack(fill=tk.X)
        section_title(about_card.inner, "关于", TEXT_3).pack(anchor="w", pady=(0, 8))
        self.about_label = tk.Label(
            about_card.inner,
            text="",
            font=mono_font(9),
            fg=TEXT_2,
            bg=CARD,
            justify="left",
            anchor="w",
        )
        self.about_label.pack(fill=tk.X)

        tk.Label(
            outer,
            text="修改端口或数据目录后需要重启服务才能生效；数据目录变更不会自动搬迁已有文件。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=BG,
            anchor="w",
        ).pack(fill=tk.X, pady=(10, 0))

    def refresh(self) -> None:
        config = self.app.config
        self.port_entry.delete(0, tk.END)
        self.port_entry.insert(0, str(config.port))
        self.data_entry.delete(0, tk.END)
        self.data_entry.insert(0, str(config.data_dir))
        self.node_entry.delete(0, tk.END)
        self.node_entry.insert(0, config.node_path)
        self.auto_start.set(bool(config.auto_start))
        self.name_entry.delete(0, tk.END)
        self.name_entry.insert(0, config.server_name)
        self.internal_entry.delete(0, tk.END)
        self.internal_entry.insert(0, config.internal_url)
        self.external_entry.delete(0, tk.END)
        self.external_entry.insert(0, config.external_url)
        self._check_port()
        self._show_node(getattr(self.app, "node_info", None))
        self.about_label.configure(
            text=(
                f"FIG 云盘 V6A    v{APP_VERSION}\n"
                f"程序目录    {self.app.app_dir}\n"
                f"配置文件    {config.path}\n"
                f"管理员      {config.admin_user}"
            )
        )

    def _browse_data(self) -> None:
        folder = filedialog.askdirectory(title="选择数据目录", initialdir=str(self.app.config.data_dir))
        if folder:
            self.data_entry.delete(0, tk.END)
            self.data_entry.insert(0, folder)

    def _open_config(self) -> None:
        path = str(self.app.config.path)
        try:
            if sys.platform == "win32":
                os.startfile(path)  # type: ignore[attr-defined]
            else:
                subprocess.Popen(["xdg-open", path])
        except OSError as error:
            self.app.toast.show(f"无法打开配置文件：{error}", "error")

    def _check_port(self) -> None:
        value = self.port_entry.get().strip() if hasattr(self, "port_entry") else ""
        try:
            port = int(value)
        except ValueError:
            self.port_state.configure(text="请输入 1-65535 的整数", fg=DANGER)
            return
        if not 1 <= port <= 65535:
            self.port_state.configure(text="端口范围应为 1-65535", fg=DANGER)
            return
        if port == self.app.config.port and getattr(self.app, "server_running", False):
            self.port_state.configure(text="当前正在使用", fg=INFO)
        elif port_available(port):
            self.port_state.configure(text="端口可用", fg=ACCENT)
        else:
            self.port_state.configure(text="端口已被占用", fg=DANGER)

    @staticmethod
    def _normalize_url(value: str) -> str:
        text = (value or "").strip()
        if not text:
            return ""
        if not re.match(r"^https?://", text, re.IGNORECASE):
            text = "http://" + text
        return text.rstrip("/")

    def _detect_internal(self) -> None:
        ip = get_local_ip()
        self.internal_entry.delete(0, tk.END)
        self.internal_entry.insert(0, f"http://{ip}:{self.app.config.port}")

    def _show_node(self, info) -> None:
        if info is None:
            self.node_state.configure(text="未检测到 Node.js，请安装 Node.js 16 或更高版本", fg=DANGER)
            return
        supported = info.supported
        self.node_state.configure(
            text=f"已检测到 {info.version}    {info.path}" + ("" if supported else "    （版本偏低）"),
            fg=ACCENT if supported else WARN,
        )

    def _detect_node(self) -> None:
        path = self.node_entry.get().strip() or "node"
        clear_cache()

        def work():
            return find_node(path)

        def done(info):
            self.app.node_info = info
            self._show_node(info)
            if info:
                self.node_entry.delete(0, tk.END)
                self.node_entry.insert(0, info.path)
                self.app.toast.show(f"Node.js {info.version}", "success")
            else:
                self.app.toast.show("未检测到 Node.js", "error")

        self.app.run_async(work, done)

    def _save(self) -> None:
        port_text = self.port_entry.get().strip()
        try:
            port = int(port_text)
            if not 1 <= port <= 65535:
                raise ValueError
        except ValueError:
            self.app.toast.show("端口必须是 1-65535 的整数", "error")
            return

        data_text = self.data_entry.get().strip()
        if not data_text:
            self.app.toast.show("数据目录不能为空", "error")
            return
        data_dir = Path(os.path.expandvars(data_text)).expanduser()
        if not data_dir.is_absolute():
            data_dir = (self.app.app_dir / data_dir).resolve()

        if port != self.app.config.port and not port_available(port):
            self.app.toast.show(f"端口 {port} 已被占用，请更换", "error")
            return

        node_path = self.node_entry.get().strip() or "node"
        try:
            data_dir.mkdir(parents=True, exist_ok=True)
        except OSError as error:
            self.app.toast.show(f"无法创建数据目录：{error}", "error")
            return

        old_port = self.app.config.port
        old_data = self.app.config.data_dir
        old_node = self.app.config.node_path
        old_name = self.app.config.server_name
        old_internal = self.app.config.internal_url
        old_external = self.app.config.external_url
        server_name = self.name_entry.get().strip() or "FIG 云盘 V6A"
        internal_url = self._normalize_url(self.internal_entry.get())
        external_url = self._normalize_url(self.external_entry.get())

        if data_dir != old_data:
            try:
                new_users = load_users(data_dir)
                old_users = load_users(self.app.config)
                if not new_users and old_users:
                    save_users(data_dir, old_users)
                    for name in old_users:
                        (data_dir / name).mkdir(parents=True, exist_ok=True)
                    self.app.toast.show(f"已将 {len(old_users)} 个账户复制到新数据目录（文件需手动迁移）", "info")
            except OSError as error:
                self.app.toast.show(f"复制账户失败：{error}", "error")
                return

        changed = (
            port != old_port
            or data_dir != old_data
            or node_path != old_node
            or server_name != old_name
            or internal_url != old_internal
            or external_url != old_external
        )
        self.app.config.port = port
        self.app.config.data_dir = data_dir
        self.app.config.node_path = node_path
        self.app.config.auto_start = bool(self.auto_start.get())
        self.app.config.server_name = server_name
        self.app.config.internal_url = internal_url
        self.app.config.external_url = external_url
        try:
            self.app.config.save()
        except OSError as error:
            self.app.toast.show(f"保存失败：{error}", "error")
            return

        self.app.on_config_changed()
        self.app.toast.show("设置已保存", "success")
        self._check_port()

        if changed and getattr(self.app, "server_running", False):
            if ask_confirm(
                self,
                "重启服务",
                "端口、数据目录、Node.js 路径或访问地址已修改，需要重启服务才能生效。\n\n是否立即重启服务？",
                confirm_text="立即重启",
            ):
                self.app.restart_server()
            else:
                self.app.config.port = old_port
                self.app.config.data_dir = old_data
                self.app.config.node_path = old_node
                self.app.config.server_name = old_name
                self.app.config.internal_url = old_internal
                self.app.config.external_url = old_external
                try:
                    self.app.config.save()
                except OSError:
                    pass
                self.refresh()
                self.app.on_config_changed()
                self.app.toast.show("已撤销需要重启的修改", "warn")
