"""FIG 云盘 Windows 桌面客户端。"""

from __future__ import annotations

import ctypes
import logging
import os
import queue
import re
import sys
import tempfile
import threading
import tkinter as tk
from io import BytesIO
from logging.handlers import RotatingFileHandler
from pathlib import Path
from tkinter import filedialog, scrolledtext, ttk

from ..paths import icon_path
from ..ui import theme
from ..ui.theme import (
    ACCENT,
    ACCENT_DARK,
    ACCENT_DIM,
    BG,
    BG_DEEP,
    BORDER,
    CARD,
    DANGER,
    INFO,
    SURFACE,
    SURFACE_2,
    TEXT,
    TEXT_2,
    TEXT_3,
    WARN,
    center_window,
    enable_dark_titlebar,
    mono_font,
    ui_font,
)
from ..ui.widgets import (
    Card,
    ModalDialog,
    RoundedButton,
    ThinProgress,
    ToastHost,
    ask_confirm,
    ask_text,
    make_entry,
    section_title,
    show_message,
)
from ..version import APP_CODENAME, APP_NAME, APP_VERSION
from .api import CloudClient, ClientError, SessionExpired, normalize_server, safe_filename
from .discovery import discover_servers
from .config import ClientConfig


def _configure_logging() -> Path:
    folder = Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir())) / "FIGCloudClient" / "logs"
    try:
        folder.mkdir(parents=True, exist_ok=True)
    except OSError:
        folder = Path(tempfile.gettempdir()) / "FIGCloudClientLogs"
        folder.mkdir(parents=True, exist_ok=True)
    path = folder / "client.log"
    handler = RotatingFileHandler(path, maxBytes=1024 * 1024, backupCount=3, encoding="utf-8")
    handler.setFormatter(logging.Formatter("%(asctime)s [%(levelname)s] %(message)s"))
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    root.addHandler(handler)
    logging.info("启动 %s 客户端 v%s", APP_NAME, APP_VERSION)
    return path


class ClientApp:
    def __init__(self, root: tk.Tk, config: ClientConfig) -> None:
        self.root = root
        self.config = config
        self.api: CloudClient | None = None
        self.toast = ToastHost(root)
        self._queue: queue.Queue = queue.Queue()
        self._after_id = None
        self._busy = False
        self._closing = False
        self._login_frame: tk.Frame | None = None
        self._main_frame: tk.Frame | None = None
        self._view_generation = 0
        self._load_request = 0
        self._page_loading = False

        self.path = config.last_path or "/"
        self.sort = config.sort or "name"
        self.order = config.order or "asc"
        self.page = 1
        self.limit = 50
        self.files: list[dict] = []
        self.row_files: dict[str, dict] = {}
        self.total = 0
        self.has_prev = False
        self.has_more = False
        self._toolbar_buttons: list[RoundedButton] = []

        theme.apply_theme(root)
        theme.apply_window_icon(root)
        enable_dark_titlebar(root)
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)
        self.root.bind("<Destroy>", self._on_destroy, add="+")

        self._show_login()
        self._after_id = self.root.after(60, self._drain)

        if config.keep_login and config.session_token and (config.server or config.internal_server or config.external_server):
            self.root.after(250, self._try_restore)
        elif not (config.internal_server or config.external_server or config.server):
            self.root.after(700, lambda: self._discover(auto=True))

    # ── 窗口 ──
    def _scale(self) -> float:
        return theme.ui_scale(self.root)

    def _set_window(self, base_w: int, base_h: int) -> None:
        screen_w = self.root.winfo_screenwidth()
        screen_h = self.root.winfo_screenheight()
        scale = self._scale()
        width = min(int(base_w * scale), max(640, screen_w - 60))
        height = min(int(base_h * scale), max(560, screen_h - 120))
        center_window(self.root, width, height)
        self.root.minsize(min(int(base_w * 0.82 * scale), width), min(int(base_h * 0.82 * scale), height))

    def _clear_views(self) -> None:
        for frame in (self._login_frame, self._main_frame):
            if frame is not None:
                frame.destroy()
        self._login_frame = None
        self._main_frame = None

    # ── 登录界面 ──
    def _show_login(self, message: str = "") -> None:
        self._view_generation += 1
        self._busy = False
        self._page_loading = False
        self._clear_views()
        self.api = None
        self.files = []
        self.row_files.clear()
        self.root.title(f"{APP_NAME} 客户端 · v{APP_VERSION}")
        self._set_window(560, 700)
        self._login_frame = tk.Frame(self.root, bg=BG)
        self._login_frame.pack(fill=tk.BOTH, expand=True)

        wrap = tk.Frame(self._login_frame, bg=BG)
        wrap.pack(expand=True, fill=tk.BOTH, padx=70, pady=40)

        card = tk.Frame(
            wrap,
            bg=CARD,
            highlightbackground=BORDER,
            highlightthickness=1,
            bd=0,
        )
        card.pack(fill=tk.X, pady=(10, 0))

        inner = tk.Frame(card, bg=CARD)
        inner.pack(fill=tk.BOTH, expand=True, padx=34, pady=30)

        tk.Label(inner, text="⬡", font=("Segoe UI", 36, "bold"), fg=ACCENT, bg=CARD).pack()
        tk.Label(inner, text="FIG 云盘客户端", font=ui_font(18, "bold"), fg=TEXT, bg=CARD).pack(pady=(4, 2))
        tk.Label(
            inner,
            text=f"{APP_CODENAME} · 局域网文件访问 · v{APP_VERSION}",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
        ).pack(pady=(0, 22))

        tk.Label(inner, text="内网地址", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X)
        internal_row = tk.Frame(inner, bg=CARD)
        internal_row.pack(fill=tk.X, pady=(4, 4))
        internal_default = self.config.internal_server or self.config.server
        self.internal_entry = make_entry(internal_row, internal_default, width=30)
        self.internal_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=7)
        self.discover_button = RoundedButton(
            internal_row,
            "搜索局域网",
            self._discover,
            "secondary",
            width=96,
            height=34,
            background=CARD,
        )
        self.discover_button.pack(side=tk.LEFT, padx=(8, 0))

        tk.Label(inner, text="外网地址（可选）", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X)
        self.external_entry = make_entry(inner, self.config.external_server, width=36)
        self.external_entry.pack(fill=tk.X, ipady=7, pady=(4, 4))
        tk.Label(
            inner,
            text="自动尝试：先内网，失败后再试外网。外网可使用域名、公网 IP 或 https 反向代理地址。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
            justify="left",
            wraplength=380,
        ).pack(fill=tk.X, pady=(0, 8))

        self.prefer_external = tk.BooleanVar(value=self.config.connection_mode == "external")
        ttk.Checkbutton(
            inner,
            text="优先使用外网地址（外网用户）",
            variable=self.prefer_external,
            style="Card.TCheckbutton",
        ).pack(anchor="w", pady=(0, 8))

        tk.Label(inner, text="用户名", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X)
        self.user_entry = make_entry(inner, self.config.username, width=36)
        self.user_entry.pack(fill=tk.X, ipady=7, pady=(4, 12))

        tk.Label(inner, text="密码", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X)
        self.pass_entry = make_entry(inner, show="•", width=36)
        self.pass_entry.pack(fill=tk.X, ipady=7, pady=(4, 10))

        options = tk.Frame(inner, bg=CARD)
        options.pack(fill=tk.X, pady=(0, 6))
        self.keep_login = tk.BooleanVar(value=bool(self.config.keep_login))
        self.show_password = tk.BooleanVar(value=False)
        ttk.Checkbutton(
            options,
            text="保持登录状态（24 小时）",
            variable=self.keep_login,
            style="Card.TCheckbutton",
        ).pack(side=tk.LEFT)
        ttk.Checkbutton(
            options,
            text="显示密码",
            variable=self.show_password,
            command=self._toggle_password,
            style="Card.TCheckbutton",
        ).pack(side=tk.RIGHT)

        self.login_status = tk.Label(
            inner,
            text=message,
            font=ui_font(9),
            fg=DANGER if message else TEXT_3,
            bg=CARD,
            anchor="w",
            justify="left",
            wraplength=380,
        )
        self.login_status.pack(fill=tk.X, pady=(4, 8))

        self.login_button = RoundedButton(
            inner,
            "连接并登录",
            self._do_login,
            "primary",
            width=260,
            height=42,
            background=CARD,
        )
        self.login_button.pack(fill=tk.X)

        tk.Label(
            inner,
            text="客户端不经过浏览器，直接连接局域网内的 FIG 云盘服务。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
            justify="center",
            wraplength=380,
        ).pack(pady=(14, 0))

        tk.Label(
            wrap,
            text="FIG Cloud Client · Windows",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG,
        ).pack(pady=(18, 0))

        self.internal_entry.bind("<Return>", lambda _e: self.external_entry.focus_set())
        self.external_entry.bind("<Return>", lambda _e: self.user_entry.focus_set())
        self.user_entry.bind("<Return>", lambda _e: self.pass_entry.focus_set())
        self.pass_entry.bind("<Return>", lambda _e: self._do_login())
        self.user_entry.focus_set()

    def _toggle_password(self) -> None:
        try:
            self.pass_entry.configure(show="" if self.show_password.get() else "•")
        except tk.TclError:
            pass

    def _set_login_status(self, text: str, color: str = TEXT_3) -> None:
        try:
            self.login_status.configure(text=text, fg=color)
        except tk.TclError:
            pass

    def _read_servers(self) -> tuple[str, str]:
        internal_raw = self.internal_entry.get().strip()
        external_raw = self.external_entry.get().strip()
        try:
            internal = normalize_server(internal_raw, default_port=8080) if internal_raw else ""
        except ClientError as error:
            raise ClientError(f"内网地址无效：{error}") from error
        try:
            external = normalize_server(external_raw, default_port=80) if external_raw else ""
        except ClientError as error:
            raise ClientError(f"外网地址无效：{error}") from error
        if not internal and not external:
            raise ClientError("请输入内网或外网服务器地址")
        return internal, external

    @staticmethod
    def _candidates(internal: str, external: str) -> list[str]:
        result = []
        for value in (internal, external):
            if value and value not in result:
                result.append(value)
        return result

    def _ordered_candidates(self, internal: str, external: str) -> list[str]:
        candidates = self._candidates(internal, external)
        if self.prefer_external.get():
            candidates.reverse()
        return candidates

    def _discover(self, auto: bool = False) -> None:
        if self._login_frame is None:
            return
        self._set_login_status("正在搜索局域网服务器…", INFO)
        try:
            self.discover_button.set_enabled(False)
        except tk.TclError:
            pass

        def work():
            return discover_servers()

        def done(results):
            if self._login_frame is None:
                return
            try:
                self.discover_button.set_enabled(True)
            except tk.TclError:
                pass
            if not results:
                self._set_login_status("未发现局域网服务器，请检查服务端和防火墙，或手动填写地址", WARN)
                return
            if auto or len(results) == 1:
                self._apply_discovery(results[0], overwrite=not auto)
                if len(results) > 1:
                    self._set_login_status(f"发现 {len(results)} 台服务器，已填入第一台；可再次搜索选择", ACCENT)
                return
            self._show_discovery_results(results)

        def error(exc):
            if self._login_frame is not None:
                try:
                    self.discover_button.set_enabled(True)
                except tk.TclError:
                    pass
                self._set_login_status(f"搜索失败：{exc}", DANGER)

        self.run_async(work, done, "搜索局域网", on_error=error, guard_view=False)

    def _apply_discovery(self, result: dict, overwrite: bool = True) -> None:
        internal = str(result.get("internal_url") or "").strip()
        external = str(result.get("external_url") or "").strip()
        if internal and (overwrite or not self.internal_entry.get().strip()):
            self.internal_entry.delete(0, tk.END)
            self.internal_entry.insert(0, internal)
        if overwrite:
            self.external_entry.delete(0, tk.END)
            if external:
                self.external_entry.insert(0, external)
        elif external and not self.external_entry.get().strip():
            self.external_entry.insert(0, external)
        if not self.user_entry.get().strip():
            self.user_entry.focus_set()
        name = str(result.get("name") or "FIG 云盘")
        version = str(result.get("version") or "")
        self._set_login_status(f"已发现 {name} {('v' + version) if version else ''}", ACCENT)

    def _show_discovery_results(self, results: list[dict]) -> None:
        dialog = ModalDialog(self.root, "局域网服务器", width=680, height=420)
        dialog.add_heading("发现局域网服务器")
        dialog.add_text("选择要使用的服务器。内网地址适合当前局域网，外网地址需要服务端配置并完成端口映射。")
        listbox = tk.Listbox(
            dialog.body,
            bg=BG_DEEP,
            fg=TEXT,
            selectbackground=ACCENT_DIM,
            selectforeground=ACCENT,
            font=mono_font(9),
            relief=tk.FLAT,
            bd=0,
            highlightthickness=1,
            highlightbackground=BORDER,
            activestyle="none",
        )
        listbox.pack(fill=tk.BOTH, expand=True, pady=(0, 8))
        for item in results:
            external = f"  外网: {item['external_url']}" if item.get("external_url") else ""
            listbox.insert(
                tk.END,
                f"{item.get('name') or 'FIG 云盘'}  v{item.get('version') or ''}    "
                f"内网: {item.get('internal_url') or ''}{external}",
            )
        if results:
            listbox.selection_set(0)

        def use_selected() -> None:
            selection = listbox.curselection()
            if not selection:
                return
            dialog.close(results[selection[0]])

        listbox.bind("<Double-1>", lambda _e: use_selected())
        dialog.add_button("取消", lambda: dialog.close(None), "secondary")
        dialog.add_button("使用选中", use_selected, "primary")
        selected = dialog.show(focus=listbox)
        if selected:
            self._apply_discovery(selected)

    def _try_restore(self) -> None:
        if not (self.config.session_token and (self.config.server or self.config.internal_server or self.config.external_server)):
            return
        try:
            internal, external = self._read_servers()
        except ClientError:
            internal, external = self.config.internal_server or self.config.server, self.config.external_server
        candidates = self._ordered_candidates(internal, external)
        if not candidates:
            return
        token = self.config.session_token
        self._set_login_status("正在恢复登录状态…", INFO)
        self.login_button.set_enabled(False)

        def work():
            errors = []
            invalid = False
            for server in candidates:
                client = CloudClient(server)
                try:
                    if client.restore_session(token):
                        return client
                    invalid = True
                except ClientError as error:
                    errors.append(f"{server}: {error}")
                client.close()
            if errors and not invalid:
                raise ClientError("；".join(errors))
            return None

        def done(client):
            if self._login_frame is None:
                return
            if client is not None:
                self.api = client
                self.api.username = self.config.username
                self.config.server = client.server
                self._save_login_state(client, internal, external)
                self._show_main()
                return
            self.config.clear_session()
            self._set_login_status("登录状态已过期，请重新登录", WARN)
            self.login_button.set_enabled(True)

        def error(exc):
            if self._login_frame is not None:
                self._set_login_status(f"无法连接服务器：{exc}", DANGER)
                self.login_button.set_enabled(True)

        self.run_async(work, done, "恢复登录", on_error=error, guard_view=False)

    def _do_login(self) -> None:
        username = self.user_entry.get().strip()
        password = self.pass_entry.get()
        if not username or not password:
            self._set_login_status("请输入用户名和密码", DANGER)
            return
        try:
            internal, external = self._read_servers()
        except ClientError as error:
            self._set_login_status(str(error), DANGER)
            return
        candidates = self._ordered_candidates(internal, external)
        if not candidates:
            self._set_login_status("请输入内网或外网服务器地址", DANGER)
            return

        self._set_login_status("正在连接服务器…", INFO)
        self.login_button.set_enabled(False)

        def work():
            errors = []
            for server in candidates:
                client = CloudClient(server)
                try:
                    client.login(username, password)
                    return client
                except ClientError as error:
                    errors.append(f"{server}: {error}")
                    client.close()
            raise ClientError("连接失败：\n" + "\n".join(errors))

        def done(client):
            self.api = client
            self.config.server = client.server
            self.config.internal_server = internal
            self.config.external_server = external
            self.config.connection_mode = "external" if self.prefer_external.get() else "auto"
            self.config.username = username
            self.config.keep_login = bool(self.keep_login.get())
            self._save_login_state(client, internal, external)
            self._show_main()

        def error(exc):
            if self._login_frame is not None:
                self._set_login_status(str(exc), DANGER)
                self.login_button.set_enabled(True)

        self.run_async(work, done, "登录", on_error=error, guard_view=False)

    def _save_login_state(self, client: CloudClient, internal: str = "", external: str = "") -> None:
        self.config.server = client.server
        if internal:
            self.config.internal_server = internal
        if external:
            self.config.external_server = external
        self.config.username = client.username or self.config.username
        self.config.connection_mode = "external" if self.prefer_external.get() else "auto"
        self.config.keep_login = bool(self.keep_login.get())
        self.config.session_token = client.session_token() if self.config.keep_login else ""
        try:
            self.config.save()
        except OSError as error:
            logging.warning("保存客户端配置失败：%s", error)


    # ── 主界面 ──
    def _show_main(self) -> None:
        if self.api is None:
            return
        self._view_generation += 1
        self._busy = False
        self._page_loading = False
        self._clear_views()
        self.files = []
        self.row_files.clear()
        self.root.title(f"{APP_NAME} 客户端 · {self.api.username} · v{APP_VERSION}")
        self._set_window(1180, 780)
        self.sort = self.config.sort or "name"
        self.order = self.config.order or "asc"
        self.page = 1
        self._main_frame = tk.Frame(self.root, bg=BG)
        self._main_frame.pack(fill=tk.BOTH, expand=True)
        self._build_main_header()
        self._build_status_bar_placeholder()
        self._build_main_body()
        self._load_dir(self.config.last_path or "/", 1)

    def _build_main_header(self) -> None:
        assert self._main_frame is not None
        top = tk.Frame(self._main_frame, bg=BG_DEEP, height=58)
        top.pack(fill=tk.X, side=tk.TOP)
        top.pack_propagate(False)
        tk.Frame(self._main_frame, bg=BORDER, height=1).pack(fill=tk.X, side=tk.TOP)

        brand = tk.Frame(top, bg=BG_DEEP)
        brand.pack(side=tk.LEFT, padx=18, pady=10)
        tk.Label(brand, text="⬡", font=("Segoe UI", 20, "bold"), fg=ACCENT, bg=BG_DEEP).pack(side=tk.LEFT)
        tk.Label(brand, text="FIG 云盘客户端", font=ui_font(12, "bold"), fg=TEXT, bg=BG_DEEP).pack(
            side=tk.LEFT, padx=(8, 6)
        )
        tk.Label(
            brand,
            text=APP_CODENAME,
            font=mono_font(8, "bold"),
            fg=ACCENT,
            bg=ACCENT_DIM,
            padx=6,
            pady=1,
        ).pack(side=tk.LEFT)

        self.server_label = tk.Label(
            top,
            text=self.api.server if self.api else "",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG_DEEP,
        )
        self.server_label.pack(side=tk.LEFT, padx=(18, 0))

        actions = tk.Frame(top, bg=BG_DEEP)
        actions.pack(side=tk.RIGHT, padx=16, pady=10)
        RoundedButton(
            actions,
            "切换服务器",
            self._switch_server,
            "ghost",
            width=100,
            height=32,
            background=BG_DEEP,
        ).pack(side=tk.LEFT, padx=(0, 8))
        RoundedButton(
            actions,
            "退出登录",
            self._logout,
            "ghost",
            width=90,
            height=32,
            background=BG_DEEP,
        ).pack(side=tk.LEFT)
        self.user_label = tk.Label(
            top,
            text=f"👤 {self.api.username}" if self.api else "",
            font=ui_font(9),
            fg=TEXT_2,
            bg=BG_DEEP,
        )
        self.user_label.pack(side=tk.RIGHT, padx=(0, 8))

    def _build_status_bar_placeholder(self) -> None:
        assert self._main_frame is not None
        footer = tk.Frame(self._main_frame, bg=BG_DEEP, height=30)
        footer.pack(fill=tk.X, side=tk.BOTTOM)
        footer.pack_propagate(False)
        tk.Frame(self._main_frame, bg=BORDER, height=1).pack(fill=tk.X, side=tk.BOTTOM)
        self.footer = footer
        self.status_label = tk.Label(
            footer,
            text="",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG_DEEP,
            anchor="w",
        )
        self.status_label.pack(side=tk.LEFT, padx=16)
        self.footer_right = tk.Label(
            footer,
            text="",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG_DEEP,
            anchor="e",
        )
        self.footer_right.pack(side=tk.RIGHT, padx=16)

    def _build_main_body(self) -> None:
        assert self._main_frame is not None
        body = tk.Frame(self._main_frame, bg=BG)
        body.pack(fill=tk.BOTH, expand=True)

        sidebar = tk.Frame(body, bg=SURFACE, width=200)
        sidebar.pack(side=tk.LEFT, fill=tk.Y)
        sidebar.pack_propagate(False)
        tk.Frame(body, bg=BORDER, width=1).pack(side=tk.LEFT, fill=tk.Y)

        tk.Label(
            sidebar,
            text="文件空间",
            font=ui_font(8, "bold"),
            fg=TEXT_3,
            bg=SURFACE,
            anchor="w",
        ).pack(fill=tk.X, padx=16, pady=(20, 8))
        self._sidebar_item(sidebar, "📁 我的文件", "/")
        self._sidebar_item(sidebar, "🌐 公共文件夹", "/公共文件夹")
        tk.Frame(sidebar, bg=BORDER, height=1).pack(fill=tk.X, padx=16, pady=14)
        server_display = (self.api.server if self.api else "").replace("http://", "").replace("https://", "")
        tk.Label(
            sidebar,
            text=f"服务器\n{server_display}",
            font=mono_font(8),
            fg=TEXT_3,
            bg=SURFACE,
            anchor="w",
            justify="left",
            wraplength=170,
        ).pack(fill=tk.X, padx=16)
        tk.Label(
            sidebar,
            text="双击文件夹进入\n双击文件预览",
            font=ui_font(8),
            fg=TEXT_3,
            bg=SURFACE,
            anchor="w",
            justify="left",
        ).pack(side=tk.BOTTOM, fill=tk.X, padx=16, pady=18)

        content = tk.Frame(body, bg=BG)
        content.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=18, pady=14)
        self.content = content

        breadcrumb_row = tk.Frame(content, bg=BG)
        breadcrumb_row.pack(fill=tk.X, pady=(0, 8))
        self.breadcrumb = tk.Frame(breadcrumb_row, bg=BG)
        self.breadcrumb.pack(side=tk.LEFT, fill=tk.X, expand=True)
        RoundedButton(
            breadcrumb_row,
            "刷新",
            self._refresh,
            "secondary",
            width=68,
            height=30,
            background=BG,
        ).pack(side=tk.RIGHT)

        toolbar = tk.Frame(content, bg=BG)
        toolbar.pack(fill=tk.X, pady=(0, 8))
        self._toolbar_buttons = []
        for text, command, kind, width in (
            ("上传文件", self._upload_files, "primary", 88),
            ("上传文件夹", self._upload_folder, "secondary", 100),
            ("下载", self._download_selected, "secondary", 66),
            ("打包下载", self._zip_selected, "secondary", 86),
            ("新建文件夹", self._new_folder, "secondary", 96),
            ("重命名", self._rename_selected, "secondary", 76),
            ("删除", self._delete_selected, "danger", 66),
        ):
            button = RoundedButton(toolbar, text, command, kind, width=width, height=32, background=BG)
            button.pack(side=tk.LEFT, padx=(0, 6))
            self._toolbar_buttons.append(button)

        search_row = tk.Frame(content, bg=BG)
        search_row.pack(fill=tk.X, pady=(0, 8))
        tk.Label(search_row, text="🔍", font=ui_font(9), fg=TEXT_3, bg=BG).pack(side=tk.LEFT)
        search_entry = make_entry(search_row, width=30)
        search_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=4, padx=(6, 0))
        search_entry.bind("<KeyRelease>", lambda _e: self._apply_filter())
        self.search_entry = search_entry

        progress_host = tk.Frame(content, bg=BG)
        progress_host.pack(fill=tk.X, side=tk.BOTTOM, pady=(6, 0))
        self.progress = ThinProgress(progress_host, height=6, background=BG, color=ACCENT)
        self.progress.pack(fill=tk.X)
        self.progress_text = tk.Label(
            progress_host,
            text="",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG,
            anchor="w",
        )
        self.progress_text.pack(fill=tk.X)

        # 分页栏先于表格布局，避免表格 expand 后把分页按钮挤出可视区域。
        pager = tk.Frame(content, bg=BG)
        pager.pack(fill=tk.X, side=tk.BOTTOM, pady=(8, 0))
        self.page_label = tk.Label(pager, text="", font=mono_font(8), fg=TEXT_3, bg=BG)
        self.page_label.pack(side=tk.LEFT)
        self.btn_next_page = RoundedButton(
            pager, "下一页 ▸", self._next_page, "secondary", width=86, height=30, background=BG
        )
        self.btn_next_page.pack(side=tk.RIGHT)
        self.btn_prev_page = RoundedButton(
            pager, "◂ 上一页", self._prev_page, "secondary", width=86, height=30, background=BG
        )
        self.btn_prev_page.pack(side=tk.RIGHT, padx=(0, 6))

        table_card = Card(content, padding=0)
        table_card.pack(fill=tk.BOTH, expand=True)
        table_host = tk.Frame(table_card.inner, bg=CARD)
        table_host.pack(fill=tk.BOTH, expand=True, padx=1, pady=1)
        self.tree = ttk.Treeview(
            table_host,
            columns=("name", "size", "time"),
            show="headings",
            style="Cyber.Treeview",
            selectmode="extended",
        )
        self.tree.heading("name", text="名称", command=lambda: self._sort_by("name"))
        self.tree.heading("size", text="大小", command=lambda: self._sort_by("size"))
        self.tree.heading("time", text="修改时间", command=lambda: self._sort_by("time"))
        self._sort_by(self.sort, reload=False)
        self.tree.column("name", width=420, anchor="w")
        self.tree.column("size", width=110, anchor="e")
        self.tree.column("time", width=150, anchor="center")
        scroll = ttk.Scrollbar(
            table_host,
            orient=tk.VERTICAL,
            command=self.tree.yview,
            style="Cyber.Vertical.TScrollbar",
        )
        self.tree.configure(yscrollcommand=scroll.set)
        self.tree.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        scroll.pack(side=tk.RIGHT, fill=tk.Y)
        self.tree.bind("<Double-1>", self._on_double_click)
        self.tree.bind("<Return>", self._on_double_click)
        self.tree.bind("<Delete>", lambda _e: self._delete_selected())
        self.tree.bind("<F5>", lambda _e: self._refresh())
        self.tree.bind("<<TreeviewSelect>>", lambda _e: self._update_selection_status())
        self.tree.bind("<Button-3>", self._show_context_menu)
        self.tree.bind("<Control-a>", self._select_all)

        self.context_menu = tk.Menu(
            self.root,
            tearoff=0,
            bg=SURFACE_2,
            fg=TEXT,
            activebackground=ACCENT_DIM,
            activeforeground=ACCENT,
        )
        self.context_menu.add_command(label="打开 / 预览", command=self._context_open)
        self.context_menu.add_command(label="下载", command=self._download_selected)
        self.context_menu.add_separator()
        self.context_menu.add_command(label="重命名", command=self._rename_selected)
        self.context_menu.add_command(label="删除", command=self._delete_selected)

        self._apply_button_state()

    def _sidebar_item(self, parent: tk.Misc, text: str, path: str) -> None:
        frame = tk.Frame(parent, bg=SURFACE, cursor="hand2")
        frame.pack(fill=tk.X, padx=10, pady=2)
        label = tk.Label(
            frame,
            text=text,
            font=ui_font(10),
            fg=TEXT_2,
            bg=SURFACE,
            anchor="w",
            padx=10,
            pady=7,
        )
        label.pack(fill=tk.X)
        label.bind("<Button-1>", lambda _e, p=path: self._load_dir(p, 1))
        frame.bind("<Button-1>", lambda _e, p=path: self._load_dir(p, 1))

    # ── 文件列表 ──
    def _load_dir(self, path: str, page: int = 1) -> None:
        if self.api is None:
            return
        self.path = path or "/"
        self.page = max(1, int(page))
        self._page_loading = True
        self._apply_button_state()
        self._set_status(f"正在读取第 {self.page} 页…")
        self.search_entry.delete(0, tk.END)

        self._load_request += 1
        request_id = self._load_request

        def work():
            return self.api.list_dir(self.path, self.sort, self.order, self.page, self.limit)

        def error(exc):
            self._page_loading = False
            self._apply_button_state()
            self._set_status(f"读取失败：{exc}")
            self.toast.show(f"读取目录失败：{exc}", "error")

        self.run_async(
            work,
            lambda data, rid=request_id: self._on_listing(data, rid),
            "读取目录",
            on_error=error,
        )

    def _on_listing(self, data: dict, request_id: int | None = None) -> None:
        if self._main_frame is None:
            return
        if request_id is not None and request_id != self._load_request:
            return
        self._page_loading = False
        self.path = data.get("path") or self.path
        self.page = int(data.get("page") or 1)
        self.limit = int(data.get("limit") or self.limit)
        self.total = int(data.get("total") or 0)
        self.has_prev = bool(data.get("hasPrev"))
        self.has_more = bool(data.get("hasMore"))
        self.files = list(data.get("files") or [])
        self.config.last_path = self.path
        self.config.sort = self.sort
        self.config.order = self.order
        try:
            self.config.save()
        except OSError:
            pass
        self._render_table()
        self._render_breadcrumb()
        self._update_pager()
        self._update_selection_status()

    def _render_table(self) -> None:
        try:
            self.tree.delete(*self.tree.get_children())
        except tk.TclError:
            return
        self.row_files.clear()
        query = (self.search_entry.get() if hasattr(self, "search_entry") else "").strip().lower()
        shown = 0
        for item in self.files:
            name = str(item.get("name") or "")
            if query and query not in name.lower():
                continue
            values = (
                f"{item.get('ico') or ('📁' if item.get('isDir') else '📄')} {name}",
                item.get("size") or "",
                item.get("mtime") or "",
            )
            iid = self.tree.insert("", tk.END, values=values)
            self.row_files[iid] = item
            shown += 1
        if shown == 0:
            self.tree.insert("", tk.END, values=("此文件夹为空" if not query else "没有匹配的文件", "", ""))

    def _apply_filter(self) -> None:
        self._render_table()
        self._update_selection_status()

    def _render_breadcrumb(self) -> None:
        for child in self.breadcrumb.winfo_children():
            child.destroy()
        public = self.path == "/公共文件夹" or self.path.startswith("/公共文件夹/")
        parts = [part for part in self.path.split("/") if part]
        root_label = "公共文件夹" if public else "我的文件"
        root_path = "/公共文件夹" if public else "/"
        current_path = root_path
        self._crumb(root_label, root_path, bold=True)
        if public:
            parts = parts[1:]
        for index, part in enumerate(parts):
            current_path = (root_path.rstrip("/") + "/" + "/".join(parts[: index + 1])).replace("//", "/")
            tk.Label(self.breadcrumb, text="/", font=ui_font(9), fg=TEXT_3, bg=BG).pack(side=tk.LEFT)
            self._crumb(part, current_path, bold=index == len(parts) - 1)
        if self.path not in ("/", "/公共文件夹") and not parts:
            tk.Label(self.breadcrumb, text="/", font=ui_font(9), fg=TEXT_3, bg=BG).pack(side=tk.LEFT)

    def _crumb(self, text: str, path: str, bold: bool = False) -> None:
        label = tk.Label(
            self.breadcrumb,
            text=text,
            font=ui_font(9, "bold" if bold else "normal"),
            fg=TEXT if bold else ACCENT,
            bg=BG,
            cursor="hand2",
        )
        label.pack(side=tk.LEFT)
        label.bind("<Button-1>", lambda _e, p=path: self._load_dir(p, 1))

    def _update_pager(self) -> None:
        pages = max(1, (self.total + self.limit - 1) // self.limit) if self.limit else 1
        self.page_label.configure(text=f"共 {self.total} 项 · 第 {self.page} / {pages} 页")
        self.btn_prev_page.set_enabled(self.has_prev)
        self.btn_next_page.set_enabled(self.has_more)

    def _prev_page(self) -> None:
        if self._page_loading or self._busy:
            return
        if not self.has_prev:
            self.toast.show("已经是第一页", "info")
            return
        self._load_dir(self.path, self.page - 1)

    def _next_page(self) -> None:
        if self._page_loading or self._busy:
            return
        if not self.has_more:
            self.toast.show("已经是最后一页", "info")
            return
        self._load_dir(self.path, self.page + 1)

    def _sort_by(self, key: str, reload: bool = True) -> None:
        if self.sort == key:
            if reload:
                self.order = "desc" if self.order == "asc" else "asc"
        else:
            self.sort = key
            self.order = "asc"
        for column, arrow in (("name", "名称"), ("size", "大小"), ("time", "修改时间")):
            marker = ""
            if column == self.sort:
                marker = " ↑" if self.order == "asc" else " ↓"
            self.tree.heading(column, text=arrow + marker)
        if reload:
            self._load_dir(self.path, 1)

    def _refresh(self) -> None:
        self._load_dir(self.path, self.page)

    # ── 选择与状态 ──
    def _selected_files(self) -> list[dict]:
        result = []
        try:
            selection = self.tree.selection()
        except tk.TclError:
            return result
        for iid in selection:
            item = self.row_files.get(iid)
            if item:
                result.append(item)
        return result

    def _current_file(self) -> dict | None:
        files = self._selected_files()
        return files[0] if files else None

    def _update_selection_status(self) -> None:
        selected = self._selected_files()
        if selected:
            self.footer_right.configure(text=f"已选 {len(selected)} 项")
        else:
            self.footer_right.configure(text=f"用户 {self.api.username if self.api else ''}")
        self._apply_button_state()
        self._set_status(f"{self.path}")

    def _set_status(self, text: str) -> None:
        try:
            self.status_label.configure(text=text)
        except tk.TclError:
            pass

    def _set_progress(self, percent: float, text: str) -> None:
        try:
            self.progress.set(max(0.0, min(100.0, percent)))
            self.progress_text.configure(text=text)
        except tk.TclError:
            pass

    def _apply_button_state(self) -> None:
        selected = self._selected_files() if hasattr(self, "tree") else []
        has_selection = bool(selected)
        single = len(selected) == 1
        if hasattr(self, "btn_prev_page"):
            try:
                self.btn_prev_page.set_enabled(self.has_prev and not self._busy and not self._page_loading)
                self.btn_next_page.set_enabled(self.has_more and not self._busy and not self._page_loading)
            except tk.TclError:
                pass
        if self._toolbar_buttons:
            for button, needs_selection, single_only in (
                (self._toolbar_buttons[0], False, False),
                (self._toolbar_buttons[1], False, False),
                (self._toolbar_buttons[2], True, False),
                (self._toolbar_buttons[3], True, False),
                (self._toolbar_buttons[4], False, False),
                (self._toolbar_buttons[5], True, True),
                (self._toolbar_buttons[6], True, False),
            ):
                button.set_enabled((not self._busy) and (has_selection or not needs_selection) and (single or not single_only))

    def _select_all(self, _event=None) -> str:
        self.tree.selection_set(self.tree.get_children())
        return "break"

    def _show_context_menu(self, event) -> None:
        iid = self.tree.identify_row(event.y)
        if iid and iid in self.row_files:
            self.tree.selection_set(iid)
            try:
                self.context_menu.tk_popup(event.x_root, event.y_root)
            finally:
                self.context_menu.grab_release()

    def _context_open(self) -> None:
        item = self._current_file()
        if item:
            self._open_item(item)

    def _on_double_click(self, _event=None) -> None:
        item = self._current_file()
        if item:
            self._open_item(item)

    def _open_item(self, item: dict) -> None:
        name = str(item.get("name") or "")
        full = (self.path.rstrip("/") + "/" + name) if self.path != "/" else "/" + name
        if item.get("isDir"):
            self._load_dir(full, 1)
        else:
            self._preview(name, full)

    # ── 文件操作 ──
    def _set_busy(self, busy: bool, text: str = "") -> None:
        self._busy = busy
        if busy:
            self._set_status(text)
        self._apply_button_state()
        if not busy:
            self._set_progress(0, "")

    def _upload_files(self) -> None:
        if self._busy:
            return
        paths = filedialog.askopenfilenames(title="选择要上传的文件")
        if not paths:
            return
        items = [(Path(path), Path(path).name) for path in paths]
        self._start_upload(items)

    def _upload_folder(self) -> None:
        if self._busy:
            return
        folder = filedialog.askdirectory(title="选择要上传的文件夹")
        if not folder:
            return
        base = Path(folder)
        items: list[tuple[Path, str]] = []
        for file_path in base.rglob("*"):
            if file_path.is_file():
                relative = file_path.relative_to(base).as_posix()
                items.append((file_path, f"{base.name}/{relative}"))
        if not items:
            self.toast.show("文件夹为空", "warn")
            return
        self._start_upload(items)

    def _start_upload(self, items: list[tuple[Path, str]]) -> None:
        if self.api is None:
            return
        total = len(items)
        self._set_busy(True, f"正在上传 {total} 个文件…")
        self._set_progress(0, "准备上传…")
        target = self.path

        def work():
            def progress(index, count, name):
                percent = 100.0 * index / max(1, count)
                self.later(lambda: self._set_progress(percent, f"上传 {index + 1}/{count}：{name}"))

            return self.api.upload_files(target, items, progress)

        def done(result):
            count, errors = result
            self._set_busy(False)
            self.toast.show(f"上传完成：{count} 个文件", "success")
            if errors:
                show_message(
                    self.root,
                    "部分文件上传失败",
                    "\n".join(str(error) for error in errors[:8])
                    + ("" if len(errors) <= 8 else f"\n……共 {len(errors)} 条"),
                    "warn",
                )
            self._load_dir(target, 1)

        self.run_async(work, done, "上传文件")

    def _download_selected(self) -> None:
        if self._busy:
            return
        selected = [item for item in self._selected_files() if not item.get("isDir")]
        if not selected:
            self.toast.show("请选择要下载的文件", "warn")
            return
        if len(selected) == 1:
            item = selected[0]
            name = str(item.get("name") or "")
            destination = filedialog.asksaveasfilename(
                title="保存文件",
                initialfile=name,
                defaultextension=Path(name).suffix,
            )
            if not destination:
                return
            self._start_download([(item, Path(destination))])
        else:
            folder = filedialog.askdirectory(title="选择保存目录")
            if not folder:
                return
            base = Path(folder)
            self._start_download([(item, base / safe_filename(str(item.get("name") or "file"))) for item in selected])

    def _start_download(self, items: list[tuple[dict, Path]]) -> None:
        if self.api is None or self._busy:
            return
        total = len(items)
        self._set_busy(True, f"正在下载 {total} 个文件…")
        self._set_progress(0, "准备下载…")
        target = self.path

        def work():
            for index, (item, destination) in enumerate(items):
                name = str(item.get("name") or "")
                full_path = (target.rstrip("/") + "/" + name) if target != "/" else "/" + name

                def progress(downloaded, total_bytes, i=index, n=name):
                    if total_bytes:
                        percent = 100.0 * downloaded / total_bytes
                    else:
                        percent = 0.0
                    overall = (i + percent / 100.0) / max(1, total) * 100.0
                    self.later(
                        lambda p=overall, text=f"下载 {i + 1}/{total}：{n}":
                        self._set_progress(p, text)
                    )

                self.api.download(full_path, destination, progress)
            return total

        def done(count):
            self._set_busy(False)
            self.toast.show(f"下载完成：{count} 个文件", "success")
            self._set_status("下载完成")

        self.run_async(work, done, "下载文件")

    def _zip_selected(self) -> None:
        if self._busy:
            return
        selected = self._selected_files()
        if not selected:
            self.toast.show("请选择要打包的文件或文件夹", "warn")
            return
        names = [str(item.get("name") or "") for item in selected]
        destination = filedialog.asksaveasfilename(
            title="保存压缩包",
            defaultextension=".zip",
            initialfile="cloud.zip",
            filetypes=[("ZIP 压缩包", "*.zip")],
        )
        if not destination:
            return
        target = self.path
        self._set_busy(True, "正在打包…")
        self._set_progress(0, "准备打包…")

        def work():
            def progress(downloaded, total_bytes):
                percent = (100.0 * downloaded / total_bytes) if total_bytes else 0
                self.later(lambda: self._set_progress(percent, "正在下载压缩包…"))

            self.api.download_zip(target, names, Path(destination), progress)
            return 1

        def done(_result):
            self._set_busy(False)
            self.toast.show("打包下载完成", "success")

        self.run_async(work, done, "打包下载")

    def _new_folder(self) -> None:
        if self._busy:
            return
        name = ask_text(self.root, "新建文件夹", "请输入文件夹名称。", confirm_text="创建")
        if not name:
            return
        if re.search(r'[\\/:*?"<>|]', name):
            self.toast.show("文件夹名称包含非法字符", "error")
            return
        target = self.path
        self.run_async(lambda: self.api.mkdir(target, name), lambda _r: self._load_dir(target, 1), "新建文件夹")

    def _rename_selected(self) -> None:
        if self._busy:
            return
        item = self._current_file()
        if item is None or len(self._selected_files()) != 1:
            self.toast.show("请选择一个文件或文件夹", "warn")
            return
        old = str(item.get("name") or "")
        new = ask_text(self.root, "重命名", f"将「{old}」重命名为：", initial=old, confirm_text="保存")
        if not new or new == old:
            return
        if re.search(r'[\\/:*?"<>|]', new):
            self.toast.show("名称包含非法字符", "error")
            return
        target = self.path
        self.run_async(lambda: self.api.rename(target, old, new), lambda _r: self._load_dir(target, self.page), "重命名")

    def _delete_selected(self) -> None:
        if self._busy:
            return
        selected = self._selected_files()
        if not selected:
            self.toast.show("请选择要删除的项目", "warn")
            return
        names = [str(item.get("name") or "") for item in selected]
        if not ask_confirm(
            self.root,
            "确认删除",
            "确定删除选中的 " + str(len(names)) + " 项？此操作不可恢复。",
            confirm_text="删除",
            danger=True,
        ):
            return
        target = self.path

        def work():
            if len(names) == 1:
                full = (target.rstrip("/") + "/" + names[0]) if target != "/" else "/" + names[0]
                self.api.delete(full)
                return 1
            return self.api.batch_delete(target, names)

        self.run_async(work, lambda _c: self._load_dir(target, self.page), "删除")

    # ── 预览 ──
    def _preview(self, name: str, full_path: str) -> None:
        extension = Path(name).suffix.lower().lstrip(".")
        video = {"mp4", "webm", "avi", "mov", "mkv", "m4v", "wmv", "flv", "mpeg", "mpg", "ts"}
        audio = {"mp3", "wav", "wma", "aac", "flac", "m4a", "ogg", "oga", "opus"}
        if extension in video:
            self._preview_video(name, full_path)
        elif extension in audio:
            self._preview_audio(name, full_path)
        elif extension in {"jpg", "jpeg", "png", "gif", "webp", "bmp", "ico"}:
            self._preview_image(name, full_path)
        elif extension in {
            "txt", "md", "json", "js", "css", "html", "xml", "py", "log", "csv",
            "yaml", "yml", "ini", "cfg", "conf", "sh", "bat", "c", "cpp", "h",
            "java", "go", "rs", "ts", "jsx", "tsx",
        }:
            self._preview_text(name, full_path)
        else:
            self._preview_other(name, full_path)

    @staticmethod
    def _format_ms(value: int) -> str:
        value = max(0, int(value or 0))
        total = value // 1000
        return f"{total // 60}:{total % 60:02d}"

    def _media_temp_path(self, name: str) -> Path:
        folder = Path(tempfile.gettempdir()) / "FIGCloudClient" / "media"
        folder.mkdir(parents=True, exist_ok=True)
        destination = folder / safe_filename(name)
        counter = 1
        while destination.exists():
            destination = folder / f"{safe_filename(name)}.{counter}"
            counter += 1
        return destination

    def _preview_video(self, name: str, full_path: str) -> None:
        window = self._preview_window(name, full_path)
        body = window.body  # type: ignore[attr-defined]
        tk.Label(body, text="🎬", font=("Segoe UI Emoji", 40), fg=ACCENT, bg=BG).pack(pady=(24, 6))
        tk.Label(body, text=name, font=ui_font(11, "bold"), fg=TEXT, bg=BG).pack()
        hint = tk.Label(
            body,
            text="视频将下载到临时目录，并使用 Windows 默认播放器播放（含声音）。",
            font=ui_font(9),
            fg=TEXT_3,
            bg=BG,
            justify="center",
            wraplength=520,
        )
        hint.pack(pady=(6, 12))
        progress = ThinProgress(body, height=7, background=BG, color=ACCENT)
        progress.pack(fill=tk.X, padx=40)
        status = tk.Label(body, text="准备中…", font=mono_font(8), fg=TEXT_3, bg=BG)
        status.pack(pady=(6, 12))
        state: dict[str, object] = {"path": None, "downloading": False, "closed": False}

        def open_media() -> None:
            path = state.get("path")
            if not path or not window.winfo_exists():
                return
            try:
                os.startfile(str(path))  # type: ignore[attr-defined]
                status.configure(text="已使用系统播放器打开")
            except OSError as error:
                status.configure(text=f"打开失败：{error}", fg=DANGER)

        def start_download() -> None:
            if state["downloading"] or state["closed"] or self.api is None:
                return
            state["downloading"] = True
            action.set_enabled(False)
            status.configure(text="正在下载视频…", fg=TEXT_3)
            destination = self._media_temp_path(name)

            def work():
                def on_progress(downloaded, total):
                    percent = (100.0 * downloaded / total) if total else 0
                    self.later(lambda p=percent: self._media_progress(progress, status, p, window))

                self.api.download(full_path, destination, on_progress)
                return destination

            def done(path):
                state["downloading"] = False
                state["path"] = path
                if not window.winfo_exists():
                    return
                progress.set(100)
                status.configure(text="正在打开系统播放器…", fg=ACCENT)
                action.set_text("再次播放")
                action.set_enabled(True)
                open_media()

            def error(exc):
                state["downloading"] = False
                if not window.winfo_exists():
                    return
                status.configure(text=str(exc), fg=DANGER)
                action.set_text("重试下载")
                action.set_enabled(True)

            self.run_async(work, done, "下载视频", on_error=error)

        action = RoundedButton(body, "播放视频（含声音）", start_download, "primary", width=180, height=38, background=BG)
        action.pack(pady=(0, 8))
        window.close_button.set_command(lambda: (state.__setitem__("closed", True), window.destroy()))
        window.protocol("WM_DELETE_WINDOW", lambda: (state.__setitem__("closed", True), window.destroy()))
        window.after(250, start_download)

    def _preview_audio(self, name: str, full_path: str) -> None:
        state: dict[str, object] = {"alias": None, "after_id": None, "closed": False}
        winmm = ctypes.windll.winmm

        def mci(command: str) -> tuple[int, str]:
            buffer = ctypes.create_unicode_buffer(512)
            code = winmm.mciSendStringW(command, buffer, 511, 0)
            return int(code), buffer.value

        def cleanup() -> None:
            state["closed"] = True
            after_id = state.get("after_id")
            if after_id:
                try:
                    window.after_cancel(str(after_id))
                except tk.TclError:
                    pass
            alias = state.get("alias")
            if alias:
                mci(f"stop {alias}")
                mci(f"close {alias}")
                state["alias"] = None
            if window.winfo_exists():
                window.destroy()

        window = self._preview_window(name, full_path, on_close=cleanup)
        body = window.body  # type: ignore[attr-defined]
        tk.Label(body, text="🎵", font=("Segoe UI Emoji", 40), fg=ACCENT, bg=BG).pack(pady=(24, 6))
        tk.Label(body, text=name, font=ui_font(11, "bold"), fg=TEXT, bg=BG).pack()
        status = tk.Label(body, text="准备中…", font=ui_font(9), fg=TEXT_3, bg=BG)
        status.pack(pady=(8, 10))
        progress = ThinProgress(body, height=7, background=BG, color=ACCENT)
        progress.pack(fill=tk.X, padx=40)
        progress_text = tk.Label(body, text="", font=mono_font(8), fg=TEXT_3, bg=BG)
        progress_text.pack(pady=(6, 10))
        downloading = {"value": True}

        def set_status(text: str, color: str = TEXT_3) -> None:
            try:
                status.configure(text=text, fg=color)
            except tk.TclError:
                pass

        def download() -> None:
            destination = self._media_temp_path(name)
            set_status("正在下载音频…", TEXT_3)
            progress.set(0)

            def work():
                def on_progress(downloaded, total):
                    percent = (100.0 * downloaded / total) if total else 0
                    self.later(
                        lambda p=percent, d=downloaded, t=total: self._audio_progress(
                            progress, progress_text, p, d, t, window
                        )
                    )

                self.api.download(full_path, destination, on_progress)
                return destination

            def done(path):
                downloading["value"] = False
                if not window.winfo_exists():
                    return
                for child in body.winfo_children():
                    child.destroy()
                build_player(path)

            def error(exc):
                downloading["value"] = False
                if not window.winfo_exists():
                    return
                set_status(str(exc), DANGER)
                RoundedButton(body, "用系统播放器打开", lambda: self._open_with_system(name, full_path), "secondary", width=160, height=34, background=BG).pack(pady=8)

            self.run_async(work, done, "下载音频", on_error=error)

        def build_player(path: Path) -> None:
            alias = f"figaudio_{window.winfo_id()}"
            ext = Path(name).suffix.lower().lstrip(".")
            types = ["waveaudio"] if ext in {"wav", "wave"} else ["mpegvideo", "waveaudio", ""]
            opened = False
            for media_type in types:
                command = f'open "{path}"'
                if media_type:
                    command += f" type {media_type}"
                command += f" alias {alias}"
                code, _ = mci(command)
                if code == 0:
                    opened = True
                    break
            if not opened:
                set_status("当前系统不支持内置播放此音频，请使用系统播放器。", WARN)
                RoundedButton(body, "用系统播放器打开", lambda: self._open_with_system(name, full_path), "secondary", width=160, height=34, background=BG).pack(pady=8)
                return

            state["alias"] = alias
            mci(f"set {alias} time format milliseconds")
            _, length_text = mci(f"status {alias} length")
            try:
                length = max(0, int(length_text))
            except ValueError:
                length = 0

            tk.Label(body, text="🎵", font=("Segoe UI Emoji", 40), fg=ACCENT, bg=BG).pack(pady=(16, 4))
            tk.Label(body, text=name, font=ui_font(10, "bold"), fg=TEXT, bg=BG).pack()
            time_label = tk.Label(body, text=f"0:00 / {self._format_ms(length)}", font=mono_font(9), fg=TEXT_3, bg=BG)
            time_label.pack(pady=(8, 4))
            scale = tk.Scale(
                body,
                from_=0,
                to=max(1, length),
                orient=tk.HORIZONTAL,
                showvalue=0,
                bg=BG,
                fg=TEXT,
                troughcolor=SURFACE_2,
                activebackground=ACCENT,
                highlightthickness=0,
                bd=0,
                sliderrelief=tk.FLAT,
                sliderlength=18,
            )
            scale.pack(fill=tk.X, padx=40, pady=(0, 10))
            controls = tk.Frame(body, bg=BG)
            controls.pack(pady=(0, 8))
            previous = {"pos": 0}

            def seek(_event=None) -> None:
                position = int(scale.get())
                mci(f"seek {alias} to {position}")
                _, mode = mci(f"status {alias} mode")
                if "playing" in mode.lower():
                    mci(f"play {alias} from {position}")

            scale.bind("<ButtonRelease-1>", seek)

            def toggle() -> None:
                _, mode = mci(f"status {alias} mode")
                lowered = mode.lower()
                if "playing" in lowered:
                    mci(f"pause {alias}")
                    play_button.set_text("播放")
                elif "paused" in lowered:
                    mci(f"resume {alias}")
                    play_button.set_text("暂停")
                else:
                    mci(f"play {alias}")
                    play_button.set_text("暂停")

            def stop() -> None:
                mci(f"stop {alias}")
                mci(f"seek {alias} to 0")
                scale.set(0)
                play_button.set_text("播放")

            play_button = RoundedButton(controls, "暂停", toggle, "primary", width=84, height=34, background=BG)
            play_button.pack(side=tk.LEFT)
            RoundedButton(controls, "停止", stop, "secondary", width=76, height=34, background=BG).pack(side=tk.LEFT, padx=(6, 0))
            RoundedButton(
                controls,
                "系统播放器",
                lambda: (mci(f"pause {alias}"), os.startfile(str(path))),
                "secondary",
                width=100,
                height=34,
                background=BG,
            ).pack(side=tk.LEFT, padx=(6, 0))

            mci(f"play {alias}")

            def tick() -> None:
                if state["closed"] or not window.winfo_exists():
                    return
                _, position_text = mci(f"status {alias} position")
                try:
                    position = max(0, int(position_text))
                except ValueError:
                    position = 0
                if position != previous["pos"]:
                    scale.set(position)
                    previous["pos"] = position
                _, mode = mci(f"status {alias} mode")
                if "playing" in mode.lower():
                    play_button.set_text("暂停")
                elif position >= length > 0:
                    play_button.set_text("播放")
                time_label.configure(text=f"{self._format_ms(position)} / {self._format_ms(length)}")
                state["after_id"] = window.after(300, tick)

            tick()

        download()

    @staticmethod
    def _media_progress(progress, status, percent: float, window) -> None:
        try:
            if not window.winfo_exists():
                return
            progress.set(percent)
            status.configure(text=f"正在下载视频… {percent:.0f}%")
        except tk.TclError:
            pass

    @staticmethod
    def _audio_progress(progress, text_label, percent: float, downloaded: int, total: int, window) -> None:
        try:
            if not window.winfo_exists():
                return
            progress.set(percent)
            text_label.configure(
                text=f"{percent:.0f}%  {downloaded / 1048576:.1f} / {total / 1048576:.1f} MB"
            )
        except tk.TclError:
            pass

    def _preview_window(self, name: str, full_path: str = "", on_close=None) -> tk.Toplevel:
        window = tk.Toplevel(self.root)
        window.title(name)
        window.configure(bg=BG)
        theme.apply_window_icon(window)
        enable_dark_titlebar(window)
        window.transient(self.root)
        scale = self._scale()
        width = min(int(880 * scale), max(640, window.winfo_screenwidth() - 80))
        height = min(int(680 * scale), max(520, window.winfo_screenheight() - 120))
        theme.center_window(window, width, height, self.root)
        header = tk.Frame(window, bg=BG_DEEP)
        header.pack(fill=tk.X, side=tk.TOP)
        tk.Label(
            header,
            text=name,
            font=ui_font(10, "bold"),
            fg=TEXT,
            bg=BG_DEEP,
            anchor="w",
        ).pack(side=tk.LEFT, padx=16, pady=10)
        close_callback = on_close or window.destroy
        close_button = RoundedButton(
            header,
            "关闭",
            close_callback,
            "ghost",
            width=68,
            height=30,
            background=BG_DEEP,
        )
        close_button.pack(side=tk.RIGHT, padx=10, pady=8)
        window.close_button = close_button  # type: ignore[attr-defined]
        if full_path:
            RoundedButton(
                header,
                "下载",
                lambda: self._download_single(name, full_path),
                "secondary",
                width=68,
                height=30,
                background=BG_DEEP,
            ).pack(side=tk.RIGHT, padx=(0, 6), pady=8)
        tk.Frame(window, bg=BORDER, height=1).pack(fill=tk.X, side=tk.TOP)
        body = tk.Frame(window, bg=BG)
        body.pack(fill=tk.BOTH, expand=True, padx=14, pady=14)
        window.body = body  # type: ignore[attr-defined]
        window.protocol("WM_DELETE_WINDOW", close_callback)
        window.bind("<Escape>", lambda _e: close_callback())
        return window

    def _preview_image(self, name: str, full_path: str) -> None:
        window = self._preview_window(name, full_path)
        body = window.body  # type: ignore[attr-defined]
        loading = tk.Label(body, text="正在加载图片…", font=ui_font(9), fg=TEXT_3, bg=BG)
        loading.pack(expand=True)

        def work():
            return self.api.fetch_preview(full_path, max_bytes=32 * 1024 * 1024)

        def done(result):
            data, _content_type = result
            if not window.winfo_exists():
                return
            try:
                from PIL import Image, ImageTk

                image = Image.open(BytesIO(data)).convert("RGBA")
                max_w = int(window.winfo_screenwidth() * 0.66)
                max_h = int(window.winfo_screenheight() * 0.66)
                image.thumbnail((max_w, max_h), Image.LANCZOS)
                photo = ImageTk.PhotoImage(image)
            except Exception as error:  # noqa: BLE001
                loading.configure(text=f"无法显示图片：{error}")
                return
            loading.destroy()
            label = tk.Label(body, image=photo, bg=BG)
            label.image = photo  # type: ignore[attr-defined]
            label.pack(expand=True)

        def error(exc):
            if window.winfo_exists():
                loading.configure(text=str(exc))

        self.run_async(work, done, "加载图片", on_error=error)

    def _preview_text(self, name: str, full_path: str) -> None:
        window = self._preview_window(name, full_path)
        body = window.body  # type: ignore[attr-defined]
        loading = tk.Label(body, text="正在加载文本…", font=ui_font(9), fg=TEXT_3, bg=BG)
        loading.pack(expand=True)

        def work():
            return self.api.fetch_preview(full_path, max_bytes=2 * 1024 * 1024)

        def done(result):
            data, _content_type = result
            if not window.winfo_exists():
                return
            loading.destroy()
            text = data.decode("utf-8", errors="replace")
            box = scrolledtext.ScrolledText(
                body,
                bg=BG_DEEP,
                fg=TEXT_2,
                insertbackground=ACCENT,
                font=mono_font(9),
                wrap=tk.WORD,
                relief=tk.FLAT,
                bd=0,
                padx=12,
                pady=10,
            )
            box.pack(fill=tk.BOTH, expand=True)
            box.insert(tk.END, text)
            box.configure(state=tk.DISABLED)

        def error(exc):
            if window.winfo_exists():
                loading.configure(text=str(exc))

        self.run_async(work, done, "加载文本", on_error=error)

    def _preview_other(self, name: str, full_path: str) -> None:
        dialog = ModalDialog(self.root, "文件预览", width=520, height=320)
        dialog.add_heading(name)
        dialog.add_text("该类型暂不支持内置预览，可下载后使用系统默认程序打开。")
        dialog.add_button("关闭", lambda: dialog.close(False), "secondary")
        dialog.add_button(
            "用默认程序打开",
            lambda: (dialog.close(True), self._open_with_system(name, full_path)),
            "primary",
        )
        dialog.add_button(
            "下载",
            lambda: (dialog.close(True), self._download_single(name, full_path)),
            "secondary",
        )
        dialog.show()

    def _download_single(self, name: str, full_path: str) -> None:
        if self._busy or self.api is None:
            return
        destination = filedialog.asksaveasfilename(title="保存文件", initialfile=name)
        if not destination:
            return
        self._set_busy(True, f"正在下载：{name}")
        self._set_progress(0, "准备下载…")

        def work():
            def progress(downloaded, total_bytes):
                percent = (100.0 * downloaded / total_bytes) if total_bytes else 0
                self.later(lambda: self._set_progress(percent, f"正在下载：{name}"))

            self.api.download(full_path, Path(destination), progress)
            return 1

        def done(_result):
            self._set_busy(False)
            self.toast.show("下载完成", "success")

        self.run_async(work, done, "下载文件")

    def _open_with_system(self, name: str, full_path: str) -> None:
        self.toast.show("正在准备文件…", "info")

        def work():
            return self.api.download_temp(full_path, name)

        def done(path):
            try:
                os.startfile(str(path))  # type: ignore[attr-defined]
            except OSError as error:
                show_message(self.root, "打开失败", f"无法用系统默认程序打开：{error}", "error")

        self.run_async(work, done, "下载文件")

    # ── 异步与状态 ──
    def later(self, callback) -> None:
        self._queue.put(("call", callback, self._view_generation))

    def run_async(
        self,
        work,
        on_done=None,
        prefix: str = "操作失败",
        on_error=None,
        guard_view: bool = True,
    ) -> None:
        generation = self._view_generation if guard_view else None

        def runner():
            try:
                result = work()
            except SessionExpired:
                self._queue.put(("session", generation))
            except Exception as error:  # noqa: BLE001
                self._queue.put(("error", on_error, prefix, error, generation))
            else:
                self._queue.put(("done", on_done, result, generation))

        threading.Thread(target=runner, daemon=True).start()

    def _drain(self) -> None:
        try:
            while True:
                event = self._queue.get_nowait()
                kind = event[0]
                generation = event[-1] if len(event) > 1 else None
                if generation is not None and generation != self._view_generation:
                    continue
                if kind == "call":
                    try:
                        event[1]()
                    except Exception:
                        logging.exception("客户端界面回调异常")
                elif kind == "done":
                    callback = event[1]
                    if callback is not None:
                        try:
                            callback(event[2])
                        except Exception:
                            logging.exception("客户端回调异常")
                elif kind == "error":
                    on_error = event[1]
                    prefix = event[2]
                    error = event[3]
                    logging.error("%s：%s", prefix, error)
                    if on_error is not None:
                        try:
                            on_error(error)
                        except Exception:
                            logging.exception("客户端错误回调异常")
                    else:
                        self.toast.show(f"{prefix}：{error}", "error")
                    if self._busy:
                        self._busy = False
                        try:
                            self._apply_button_state()
                            self._set_progress(0, "")
                        except tk.TclError:
                            pass
                elif kind == "session":
                    self._handle_session_expired()
        except queue.Empty:
            pass
        if not self._closing:
            try:
                self._after_id = self.root.after(60, self._drain)
            except tk.TclError:
                self._after_id = None

    def _handle_session_expired(self) -> None:
        self.config.clear_session()
        self.toast.show("登录已过期，请重新登录", "warn")
        self._show_login("登录已过期，请重新登录")

    def _logout(self) -> None:
        api = self.api
        if api is not None:
            threading.Thread(target=api.logout, daemon=True).start()
        self.config.clear_session()
        self.api = None
        self._show_login("已退出登录")

    def _switch_server(self) -> None:
        self._logout()
        try:
            self._set_login_status("请输入新的服务器地址后登录", TEXT_3)
        except tk.TclError:
            pass

    def _on_destroy(self, event) -> None:
        if event.widget is not self.root:
            return
        self._closing = True
        if self._after_id:
            try:
                self.root.after_cancel(self._after_id)
            except tk.TclError:
                pass
            self._after_id = None

    def _on_close(self) -> None:
        if self._busy:
            if not ask_confirm(
                self.root,
                "退出客户端",
                "当前有上传或下载任务正在进行，确定要退出吗？",
                confirm_text="退出",
                danger=True,
            ):
                return
        self._closing = True
        if self._after_id:
            try:
                self.root.after_cancel(self._after_id)
            except tk.TclError:
                pass
        try:
            self.root.destroy()
        except tk.TclError:
            pass


def main() -> int:
    if sys.platform == "win32":
        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except Exception:
            try:
                ctypes.windll.user32.SetProcessDPIAware()
            except Exception:
                pass
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("FIG.Cloud.Client")
        except Exception:
            pass

    _configure_logging()
    root = tk.Tk()
    root.withdraw()
    theme.apply_window_icon(root)
    config = ClientConfig.load()
    try:
        app = ClientApp(root, config)
    except Exception as error:  # noqa: BLE001
        logging.exception("初始化客户端失败")
        try:
            from tkinter import messagebox

            messagebox.showerror("客户端启动失败", f"初始化客户端失败：\n{error}")
        except Exception:
            pass
        try:
            root.destroy()
        except tk.TclError:
            pass
        return 1

    def report(exc_type, exc_value, exc_tb):
        import traceback

        text = "".join(traceback.format_exception(exc_type, exc_value, exc_tb))
        logging.error("客户端界面异常\n%s", text)
        try:
            app.toast.show("客户端出现异常，详情已写入日志", "error")
        except Exception:
            pass

    root.report_callback_exception = report
    root.deiconify()
    try:
        root.mainloop()
    finally:
        logging.info("客户端退出")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
