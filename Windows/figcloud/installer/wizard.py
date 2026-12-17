"""安装向导：正式化界面、升级保留数据、账户合并。"""

from __future__ import annotations

import ctypes
import os
import platform
import queue
import subprocess
import sys
import tempfile
import threading
import time
import tkinter as tk
import traceback
import webbrowser
from pathlib import Path
from tkinter import filedialog, scrolledtext

from ..netutil import get_local_ip, port_available
from ..nodeutil import clear_cache, find_node, open_download_page
from ..paths import default_data_dir, default_install_dir, shortcut_name, startup_dir
from ..utils import valid_username
from ..version import APP_EXE_NAME, APP_NAME, APP_VERSION
from ..winproc import find_related_processes
from ..ui import theme
from ..ui.theme import (
    ACCENT,
    ACCENT_2,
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
    round_rect,
    ui_font,
)
from ..ui.widgets import (
    Card,
    ModalDialog,
    RoundedButton,
    ThinProgress,
    make_entry,
    section_title,
)
from .engine import InstallEngine, InstallError, InstallOptions, PreviousInstall, can_write_dir

STEP_META = [
    ("环境检测", "确认系统环境与运行依赖"),
    ("安装设置", "选择安装位置、数据目录与端口"),
    ("管理员账户", "设置网页端管理账户"),
    ("确认安装", "核对配置并开始安装"),
]


class StepCanvas(tk.Canvas):
    def __init__(self, parent: tk.Misc) -> None:
        super().__init__(parent, width=206, height=246, bg=SURFACE, highlightthickness=0, bd=0)
        self._current = 0
        self._finished = False
        self.set_state(0)

    def set_state(self, current: int, finished: bool = False) -> None:
        self._current = current
        self._finished = finished
        self.delete("all")
        top = 34
        gap = 58
        for index, (title, _subtitle) in enumerate(STEP_META):
            cy = top + gap * index
            if index > 0:
                color = ACCENT if (finished or index <= current) else BORDER
                self.create_line(21, cy - gap + 13, 21, cy - 13, fill=color, width=1)
            done = finished or index < current
            active = not finished and index == current
            if done:
                fill, outline, text_color = ACCENT_DIM, ACCENT, ACCENT
                text = "✓"
            elif active:
                fill, outline, text_color = ACCENT, ACCENT, ACCENT_DARK
                text = str(index + 1)
            else:
                fill, outline, text_color = SURFACE_2, BORDER, TEXT_3
                text = str(index + 1)
            self.create_oval(9, cy - 12, 33, cy + 12, fill=fill, outline=outline, width=1)
            self.create_text(21, cy, text=text, fill=text_color, font=ui_font(9, "bold"))
            label_color = ACCENT if (done or active) else TEXT_3
            self.create_text(44, cy - 6, text=title, anchor="w", fill=label_color, font=ui_font(9, "bold" if active else "normal"))
            self.create_text(44, cy + 9, text=("已完成" if done else "进行中" if active else "待开始"),
                             anchor="w", fill=TEXT_3, font=ui_font(7))


class InstallerWizard:
    def __init__(self) -> None:
        self.root = tk.Tk()
        self.root.withdraw()
        self.engine = InstallEngine()
        self.previous: PreviousInstall | None = self.engine.detect_previous()
        self.node_info = None
        self.node_checked = False
        self.source_problems: list[str] = []
        self.source_checked = False
        self.installing = False
        self.installed = False
        self.failed = False
        self.current_step = 0
        self.admin_password = ""
        self.install_logs: list[str] = []
        self._events: queue.Queue = queue.Queue()
        self._port_after = None
        self._events_after = None
        self._step_frames: list[tk.Frame] = []
        self._stage_rows: list[tuple[tk.Label, tk.Label]] = []

        previous = self.previous
        self.install_dir = previous.install_dir if previous else default_install_dir()
        self.data_dir = previous.data_dir if previous else default_data_dir()
        self.port = previous.port if previous else 8080
        self.admin_user = previous.admin_user if previous else "admin"
        self.node_path = ""

        self.preserve_accounts = tk.BooleanVar(
            value=bool(previous and previous.users_exist) or not previous
        )
        self.reset_password = tk.BooleanVar(value=False)
        self.create_desktop = tk.BooleanVar(value=True)
        self.create_startmenu = tk.BooleanVar(value=True)
        self.service_autostart = tk.BooleanVar(value=True)
        try:
            existing_startup = (startup_dir() / shortcut_name()).is_file()
        except OSError:
            existing_startup = False
        self.startup_shortcut = tk.BooleanVar(value=existing_startup)
        self.show_password = tk.BooleanVar(value=False)

        self.root.title(f"{APP_NAME} 安装向导")
        self.root.configure(bg=BG)
        self.root.resizable(True, True)
        screen_w = self.root.winfo_screenwidth()
        screen_h = self.root.winfo_screenheight()
        scale = theme.ui_scale(self.root)
        width = min(int(940 * scale), max(760, screen_w - 40))
        height = min(int(690 * scale), max(620, screen_h - 120))
        self.root.minsize(min(int(900 * scale), width), min(int(640 * scale), height))
        center_window(self.root, width, height)
        theme.apply_theme(self.root)
        theme.apply_window_icon(self.root)
        enable_dark_titlebar(self.root)

        self._build_sidebar()
        self._build_main()
        self._show_step(0)
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)
        self.root.bind("<Destroy>", self._on_root_destroy, add="+")
        self.root.report_callback_exception = self._report_callback_exception
        self.root.after(120, self._detect_node)
        self.root.after(150, self._check_sources)
        self._events_after = self.root.after(60, self._drain_events)

    def _report_callback_exception(self, exc_type, exc_value, exc_tb) -> None:
        text = "".join(traceback.format_exception(exc_type, exc_value, exc_tb))
        try:
            path = Path(tempfile.gettempdir()) / "figcloud_install_error.log"
            path.write_text(text, encoding="utf-8")
        except OSError:
            pass
        try:
            from tkinter import messagebox

            messagebox.showerror(
                "安装程序异常",
                f"安装程序发生异常：\n{exc_value}\n\n详细信息已写入：\n%TEMP%\\figcloud_install_error.log",
                parent=self.root,
            )
        except tk.TclError:
            pass

    def _on_root_destroy(self, event) -> None:
        if event.widget is not self.root:
            return
        for after_id in (self._events_after, self._port_after):
            if after_id:
                try:
                    self.root.after_cancel(after_id)
                except tk.TclError:
                    pass
        self._events_after = None
        self._port_after = None

    # ── 布局 ──
    def _build_sidebar(self) -> None:
        sidebar = tk.Frame(self.root, bg=SURFACE, width=250)
        sidebar.pack(side=tk.LEFT, fill=tk.Y)
        sidebar.pack_propagate(False)
        tk.Frame(self.root, bg=BORDER, width=1).pack(side=tk.LEFT, fill=tk.Y)

        brand = tk.Frame(sidebar, bg=SURFACE)
        brand.pack(fill=tk.X, padx=22, pady=(24, 18))
        logo = tk.Canvas(brand, width=46, height=46, bg=SURFACE, highlightthickness=0, bd=0)
        logo.pack(side=tk.LEFT)
        round_rect(logo, 1, 1, 45, 45, 10, fill=ACCENT_DIM, outline=BORDER)
        import math
        points = []
        for i in range(6):
            angle = math.radians(60 * i - 30)
            points.extend([23 + 13 * math.cos(angle), 23 + 13 * math.sin(angle)])
        logo.create_polygon(points, outline=ACCENT, fill="", width=2, joinstyle=tk.ROUND)
        logo.create_text(23, 23, text="FIG", fill=ACCENT, font=("Consolas", 8, "bold"))

        name_box = tk.Frame(brand, bg=SURFACE)
        name_box.pack(side=tk.LEFT, padx=(12, 0))
        tk.Label(name_box, text="FIG 云盘", font=ui_font(13, "bold"), fg=TEXT, bg=SURFACE, anchor="w").pack(fill=tk.X)
        tk.Label(name_box, text=f"安装向导  v{APP_VERSION}", font=ui_font(8), fg=TEXT_3, bg=SURFACE, anchor="w").pack(fill=tk.X)

        tk.Frame(sidebar, bg=BORDER, height=1).pack(fill=tk.X, padx=22, pady=(0, 14))

        bottom = tk.Frame(sidebar, bg=SURFACE)
        bottom.pack(side=tk.BOTTOM, fill=tk.X, padx=22, pady=20)
        tk.Label(bottom, text="FIG Cloud · Windows", font=mono_font(8), fg=TEXT_3, bg=SURFACE, anchor="w").pack(fill=tk.X)
        tk.Label(bottom, text=f"版本 {APP_VERSION}    零外部依赖", font=ui_font(8), fg=TEXT_3, bg=SURFACE, anchor="w").pack(fill=tk.X, pady=(2, 0))

        self.step_canvas = StepCanvas(sidebar)
        self.step_canvas.pack(padx=22, pady=(4, 0))

    def _build_main(self) -> None:
        main = tk.Frame(self.root, bg=BG)
        main.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)

        header = tk.Frame(main, bg=BG)
        header.pack(fill=tk.X, padx=36, pady=(26, 0))
        self.step_count = tk.Label(header, text="", font=mono_font(8), fg=TEXT_3, bg=BG, anchor="w")
        self.step_count.pack(fill=tk.X)
        self.step_title = tk.Label(header, text="", font=ui_font(18, "bold"), fg=TEXT, bg=BG, anchor="w")
        self.step_title.pack(fill=tk.X, pady=(2, 2))
        self.step_sub = tk.Label(header, text="", font=ui_font(9), fg=TEXT_3, bg=BG, anchor="w")
        self.step_sub.pack(fill=tk.X)

        tk.Frame(main, bg=BORDER, height=1).pack(fill=tk.X, padx=36, pady=(18, 0))

        # 底部操作区必须先于自适应内容区 pack，否则内容区会占满空间，
        # 导致首次打开时“下一步”按钮被挤出窗口，只有拉大窗口才出现。
        self.footer = tk.Frame(main, bg=BG_DEEP, height=72)
        self.footer.pack(fill=tk.X, side=tk.BOTTOM)
        self.footer.pack_propagate(False)
        tk.Frame(main, bg=BORDER, height=1).pack(fill=tk.X, side=tk.BOTTOM)

        self.footer_hint = tk.Label(self.footer, text=f"FIG 云盘 V6A · v{APP_VERSION}", font=mono_font(8), fg=TEXT_3, bg=BG_DEEP)
        self.footer_hint.pack(side=tk.LEFT, padx=30)

        self.btn_next = RoundedButton(self.footer, "下一步", self._next_step, "primary", width=112, height=38, background=BG_DEEP)
        self.btn_next.pack(side=tk.RIGHT, padx=(0, 28), pady=16)
        self.btn_back = RoundedButton(self.footer, "上一步", self._prev_step, "secondary", width=96, height=38, background=BG_DEEP)
        self.btn_back.pack(side=tk.RIGHT, padx=(0, 8), pady=16)
        self.btn_cancel = RoundedButton(self.footer, "取消", self._on_close, "ghost", width=82, height=38, background=BG_DEEP)
        self.btn_cancel.pack(side=tk.RIGHT, padx=(0, 8), pady=16)

        self.content = tk.Frame(main, bg=BG)
        self.content.pack(fill=tk.BOTH, expand=True, padx=36, pady=16)

        self._build_step0()
        self._build_step1()
        self._build_step2()
        self._build_step3()

    def _new_step(self) -> tk.Frame:
        frame = tk.Frame(self.content, bg=BG)
        self._step_frames.append(frame)
        return frame

    def _check(self, parent: tk.Misc, text: str, variable: tk.BooleanVar, background: str = CARD, command=None) -> tk.Checkbutton:
        return tk.Checkbutton(
            parent,
            text=text,
            variable=variable,
            command=command,
            bg=background,
            fg=TEXT_2,
            activebackground=background,
            activeforeground=TEXT,
            selectcolor=SURFACE_2,
            font=ui_font(9),
            anchor="w",
            bd=0,
            highlightthickness=0,
            cursor="hand2",
        )

    # ── 步骤 1：环境检测 ──
    def _build_step0(self) -> None:
        frame = self._new_step()

        env_card = Card(frame, padding=16)
        env_card.pack(fill=tk.X, pady=(0, 10))
        section_title(env_card.inner, "运行环境", ACCENT).pack(anchor="w")
        status_row = tk.Frame(env_card.inner, bg=CARD)
        status_row.pack(fill=tk.X, pady=(8, 0))
        self.node_status = tk.Label(status_row, text="正在检测 Node.js…", font=ui_font(10, "bold"), fg=WARN, bg=CARD, anchor="w")
        self.node_status.pack(side=tk.LEFT)
        self.node_detail = tk.Label(env_card.inner, text="", font=mono_font(8), fg=TEXT_3, bg=CARD, anchor="w", justify="left", wraplength=560)
        self.node_detail.pack(fill=tk.X, pady=(4, 0))
        buttons = tk.Frame(env_card.inner, bg=CARD)
        buttons.pack(fill=tk.X, pady=(6, 0))
        RoundedButton(buttons, "重新检测", self._detect_node, "secondary", width=86, height=30, background=CARD).pack(side=tk.LEFT)
        RoundedButton(buttons, "下载 Node.js", open_download_page, "secondary", width=104, height=30, background=CARD).pack(side=tk.LEFT, padx=(6, 0))
        tk.Label(
            env_card.inner,
            text="FIG 云盘需要 Node.js 16 或更高版本。安装程序不会自动安装 Node.js。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
        ).pack(fill=tk.X, pady=(6, 0))

        system_card = Card(frame, padding=16)
        system_card.pack(fill=tk.X, pady=(0, 10))
        section_title(system_card.inner, "系统信息", TEXT_3).pack(anchor="w")
        previous_text = "未检测到已安装版本"
        if self.previous:
            previous_text = f"已安装 v{self.previous.version}（{self.previous.install_dir}）"
        info = (
            f"操作系统    {platform.platform()}\n"
            f"计算机名    {os.environ.get('COMPUTERNAME', '-')}\n"
            f"当前用户    {os.environ.get('USERNAME', '-')}\n"
            f"已安装版本  {previous_text}"
        )
        tk.Label(system_card.inner, text=info, font=mono_font(8), fg=TEXT_2, bg=CARD, justify="left", anchor="w").pack(fill=tk.X, pady=(8, 0))

        source_card = Card(frame, padding=16)
        source_card.pack(fill=tk.X, pady=(0, 10))
        header = tk.Frame(source_card.inner, bg=CARD)
        header.pack(fill=tk.X)
        section_title(header, "安装文件", TEXT_3).pack(side=tk.LEFT)
        RoundedButton(header, "重新检查", self._check_sources, "secondary", width=86, height=30, background=CARD).pack(side=tk.RIGHT)
        self.source_status = tk.Label(source_card.inner, text="正在检查安装文件…", font=ui_font(9), fg=TEXT_2, bg=CARD, anchor="w", justify="left", wraplength=560)
        self.source_status.pack(fill=tk.X, pady=(8, 0))

    # ── 步骤 2：安装设置 ──
    def _build_step1(self) -> None:
        frame = self._new_step()

        if self.previous:
            banner = Card(frame, padding=12)
            banner.pack(fill=tk.X, pady=(0, 10))
            banner.configure(highlightbackground=ACCENT_DIM)
            section_title(banner.inner, f"检测到已安装 v{self.previous.version}", ACCENT).pack(anchor="w")
            tk.Label(
                banner.inner,
                text=f"本次将升级到 v{APP_VERSION}。默认保留数据目录与账户，程序文件会被替换。",
                font=ui_font(9),
                fg=TEXT_2,
                bg=CARD,
                anchor="w",
                justify="left",
                wraplength=560,
            ).pack(fill=tk.X, pady=(2, 6))
            self._check(
                banner.inner,
                "保留现有账户与密码（推荐）",
                self.preserve_accounts,
                CARD,
                self._on_preserve_changed,
            ).pack(anchor="w")

        install_card = Card(frame, padding=12)
        install_card.pack(fill=tk.X, pady=(0, 8))
        section_title(install_card.inner, "安装位置", ACCENT).pack(anchor="w")

        tk.Label(install_card.inner, text="安装目录", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X, pady=(6, 3))
        install_row = tk.Frame(install_card.inner, bg=CARD)
        install_row.pack(fill=tk.X)
        self.install_entry = make_entry(install_row, str(self.install_dir), width=48, font=mono_font(9))
        self.install_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=6)
        RoundedButton(install_row, "浏览", self._browse_install, "secondary", width=66, height=34, background=CARD).pack(side=tk.LEFT, padx=(8, 0))
        RoundedButton(install_row, "推荐目录", self._use_recommended, "ghost", width=92, height=34, background=CARD).pack(side=tk.LEFT, padx=(6, 0))
        self.install_entry.bind("<FocusOut>", lambda _e: self._check_dirs())
        self.install_entry.bind("<KeyRelease>", lambda _e: self._schedule_port_check())

        tk.Label(install_card.inner, text="数据目录", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X, pady=(6, 3))
        data_row = tk.Frame(install_card.inner, bg=CARD)
        data_row.pack(fill=tk.X)
        self.data_entry = make_entry(data_row, str(self.data_dir), width=48, font=mono_font(9))
        self.data_entry.pack(side=tk.LEFT, fill=tk.X, expand=True, ipady=6)
        RoundedButton(data_row, "浏览", self._browse_data, "secondary", width=66, height=34, background=CARD).pack(side=tk.LEFT, padx=(8, 0))
        self.data_entry.bind("<FocusOut>", lambda _e: self._check_dirs())
        self.data_entry.bind("<KeyRelease>", lambda _e: self._on_data_changed())

        port_row = tk.Frame(install_card.inner, bg=CARD)
        port_row.pack(fill=tk.X, pady=(6, 0))
        tk.Label(port_row, text="服务端口", font=ui_font(9), fg=TEXT_3, bg=CARD, width=8, anchor="w").pack(side=tk.LEFT)
        self.port_entry = make_entry(port_row, str(self.port), width=10, font=mono_font(9))
        self.port_entry.pack(side=tk.LEFT, ipady=6)
        self.port_state = tk.Label(port_row, text="", font=ui_font(8), fg=TEXT_3, bg=CARD)
        self.port_state.pack(side=tk.LEFT, padx=(10, 0))
        self.port_entry.bind("<KeyRelease>", lambda _e: self._schedule_port_check())

        self.dir_status = tk.Label(install_card.inner, text="", font=ui_font(8), fg=TEXT_3, bg=CARD, anchor="w", justify="left", wraplength=560)
        self.dir_status.pack(fill=tk.X, pady=(6, 0))

        options_card = Card(frame, padding=12)
        options_card.pack(fill=tk.X, pady=(0, 8))
        section_title(options_card.inner, "选项", TEXT_3).pack(anchor="w", pady=(0, 4))
        self._check(options_card.inner, "创建桌面快捷方式", self.create_desktop).pack(anchor="w", pady=0)
        self._check(options_card.inner, "添加到开始菜单", self.create_startmenu).pack(anchor="w", pady=0)
        self._check(options_card.inner, "启动管理端时自动启动服务", self.service_autostart).pack(anchor="w", pady=0)
        self._check(options_card.inner, "随 Windows 开机启动（启动文件夹）", self.startup_shortcut).pack(anchor="w", pady=0)

        self.step2_warning = tk.Label(
            frame,
            text="",
            font=ui_font(8),
            fg=WARN,
            bg=BG,
            anchor="w",
            justify="left",
            wraplength=580,
        )
        self.step2_warning.pack(fill=tk.X, pady=(4, 0))

    # ── 步骤 3：管理员账户 ──
    def _build_step2(self) -> None:
        frame = self._new_step()
        card = Card(frame, padding=18)
        card.pack(fill=tk.X)
        section_title(card.inner, "管理员账户", ACCENT).pack(anchor="w")
        self.account_notice = tk.Label(
            card.inner,
            text="",
            font=ui_font(9),
            fg=TEXT_2,
            bg=CARD,
            anchor="w",
            justify="left",
            wraplength=560,
        )
        self.account_notice.pack(fill=tk.X, pady=(6, 10))

        tk.Label(card.inner, text="用户名", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X)
        self.user_entry = make_entry(card.inner, self.admin_user, width=32, font=mono_font(10))
        self.user_entry.pack(fill=tk.X, ipady=6, pady=(4, 10))
        self.user_entry.bind("<KeyRelease>", lambda _e: self._refresh_account_state())

        tk.Label(card.inner, text="密码", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X)
        self.pass_entry = make_entry(card.inner, show="•", width=32, font=mono_font(10))
        self.pass_entry.pack(fill=tk.X, ipady=6, pady=(4, 10))

        tk.Label(card.inner, text="确认密码", font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w").pack(fill=tk.X)
        self.confirm_entry = make_entry(card.inner, show="•", width=32, font=mono_font(10))
        self.confirm_entry.pack(fill=tk.X, ipady=6, pady=(4, 10))

        self.reset_check = self._check(
            card.inner,
            "重置管理员密码（不保留原密码）",
            self.reset_password,
            CARD,
            self._refresh_account_state,
        )
        if self.previous and self.previous.users_exist:
            self.reset_check.pack(anchor="w")
        self._check(
            card.inner,
            "显示密码",
            self.show_password,
            CARD,
            self._toggle_password,
        ).pack(anchor="w", pady=(4, 0))

        self.account_error = tk.Label(card.inner, text="", font=ui_font(8), fg=DANGER, bg=CARD, anchor="w", justify="left", wraplength=560)
        self.account_error.pack(fill=tk.X, pady=(8, 0))

        tk.Label(
            frame,
            text="该账户用于登录网页端，并拥有用户管理权限。密码至少 6 位，建议使用字母、数字和符号组合。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=BG,
            anchor="w",
            justify="left",
            wraplength=580,
        ).pack(fill=tk.X, pady=(10, 0))

    # ── 步骤 4：确认安装 ──
    def _build_step3(self) -> None:
        frame = self._new_step()

        self.summary_card = Card(frame, padding=16)
        self.summary_card.pack(fill=tk.X, pady=(0, 10))
        section_title(self.summary_card.inner, "安装摘要", ACCENT).pack(anchor="w", pady=(0, 8))
        grid_frame = tk.Frame(self.summary_card.inner, bg=CARD)
        grid_frame.pack(fill=tk.X)
        grid_frame.grid_columnconfigure(1, weight=1)
        self.summary_labels: dict[str, tk.Label] = {}
        rows = [
            ("version", "版本"),
            ("install", "安装目录"),
            ("data", "数据目录"),
            ("port", "服务端口"),
            ("admin", "管理员"),
            ("accounts", "账户策略"),
            ("shortcuts", "快捷方式"),
            ("service_autostart", "服务自启"),
            ("startup", "开机启动"),
        ]
        for index, (key, title) in enumerate(rows):
            tk.Label(grid_frame, text=title, font=ui_font(9), fg=TEXT_3, bg=CARD, anchor="w", width=9).grid(
                row=index, column=0, sticky="nw", pady=3
            )
            value = tk.Label(grid_frame, text="", font=mono_font(8), fg=TEXT_2, bg=CARD, anchor="w", justify="left", wraplength=470)
            value.grid(row=index, column=1, sticky="nw", pady=3)
            self.summary_labels[key] = value

        self.progress_card = Card(frame, padding=16)
        self.progress_bar = ThinProgress(self.progress_card.inner, height=8, background=CARD, color=ACCENT)
        self.progress_bar.pack(fill=tk.X)
        self.stage_status = tk.Label(self.progress_card.inner, text="", font=ui_font(9), fg=TEXT_2, bg=CARD, anchor="w")
        self.stage_status.pack(fill=tk.X, pady=(6, 8))
        self.stage_body = tk.Frame(self.progress_card.inner, bg=CARD)
        self.stage_body.pack(fill=tk.X)
        for _key, label in InstallEngine.STAGES:
            row = tk.Frame(self.stage_body, bg=CARD)
            row.pack(fill=tk.X, pady=1)
            icon = tk.Label(row, text="○", font=ui_font(9), fg=TEXT_3, bg=CARD, width=2)
            icon.pack(side=tk.LEFT)
            text = tk.Label(row, text=label, font=ui_font(8), fg=TEXT_3, bg=CARD, anchor="w")
            text.pack(side=tk.LEFT, fill=tk.X, expand=True)
            self._stage_rows.append((icon, text))

        self.install_error = tk.Label(
            frame,
            text="",
            font=ui_font(8),
            fg=DANGER,
            bg=BG,
            anchor="w",
            justify="left",
            wraplength=580,
        )

        self.finish_frame = tk.Frame(frame, bg=BG)

    # ── 步骤切换 ──
    def _show_step(self, index: int) -> None:
        if not 0 <= index < len(self._step_frames):
            return
        self.current_step = index
        for i, frame in enumerate(self._step_frames):
            if i == index:
                frame.pack(fill=tk.BOTH, expand=True)
            else:
                frame.pack_forget()

        title, subtitle = STEP_META[index]
        self.step_count.configure(text=f"步骤 {index + 1} / {len(STEP_META)}")
        self.step_title.configure(text=title)
        self.step_sub.configure(text=subtitle)
        self.step_canvas.set_state(index)

        self.btn_back.set_enabled(index > 0)
        if index == 0:
            self.btn_back.pack_forget()
        else:
            self.btn_back.pack(side=tk.RIGHT, padx=(0, 8), pady=16, before=self.btn_next)
        self.btn_next.set_text("开始安装" if index == 3 else "下一步")
        self.btn_next.set_enabled(True)
        self.btn_cancel.set_enabled(True)

        if index == 1:
            self._refresh_upgrade_hints()
            self._check_dirs()
            self._schedule_port_check(0)
        elif index == 2:
            self._refresh_account_state()
        elif index == 3:
            self.failed = False
            self._update_summary()
            self.progress_card.pack_forget()
            self.install_error.pack_forget()
            self.finish_frame.pack_forget()
            self.summary_card.pack(fill=tk.X, pady=(0, 10))

    def _prev_step(self) -> None:
        if not self.installing and self.current_step > 0:
            self._show_step(self.current_step - 1)

    def _next_step(self) -> None:
        if self.installing:
            return
        if self.failed:
            self._start_install()
            return
        if self.current_step == 0:
            if not self.source_checked or not self.node_checked:
                self._message("正在检测", "仍在检测安装环境，请稍候后再继续。", "info")
                return
            if self.source_problems:
                self._message("安装文件不完整", "请先修复安装文件后再继续：\n" + "\n".join(self.source_problems), "error")
                return
            if not self.node_info or not self.node_info.supported:
                if not self._confirm(
                    "未检测到可用的 Node.js",
                    "未检测到 Node.js 16 或更高版本。安装完成后程序将无法启动，直到安装 Node.js。\n\n是否继续安装？",
                    "继续安装",
                ):
                    return
            self._show_step(1)

        elif self.current_step == 1:
            if not self._validate_settings():
                return
            self._show_step(2)

        elif self.current_step == 2:
            if not self._validate_account():
                return
            self._show_step(3)

        elif self.current_step == 3:
            self._start_install()

    # ── 环境检测 ──
    def _detect_node(self) -> None:
        try:
            if not self.root.winfo_exists():
                return
        except tk.TclError:
            return
        self.node_status.configure(text="正在检测 Node.js…", fg=WARN)
        self.node_detail.configure(text="")
        self.node_checked = False
        clear_cache()
        preferred = self.node_path
        previous_config = None
        if self.previous:
            try:
                import json

                previous_config = json.loads((self.previous.install_dir / "config.json").read_text(encoding="utf-8-sig"))
            except (OSError, ValueError):
                previous_config = None
        if previous_config and previous_config.get("node_path"):
            preferred = str(previous_config["node_path"])

        def work():
            return find_node(preferred or None)

        threading.Thread(target=lambda: self._events.put(("node", work())), daemon=True).start()

    def _on_node(self, info) -> None:
        self.node_info = info
        self.node_checked = True
        if info:
            self.node_path = info.path
            self.node_status.configure(text=f"Node.js {info.version} 已就绪", fg=ACCENT)
            self.node_detail.configure(text=f"路径：{info.path}")
            if not info.supported:
                self.node_status.configure(text=f"Node.js {info.version} 版本偏低", fg=WARN)
        else:
            self.node_status.configure(text="未检测到 Node.js", fg=DANGER)
            self.node_detail.configure(text="请安装 Node.js 16 或更高版本后点击「重新检测」。下载地址：https://nodejs.org")

    def _check_sources(self) -> None:
        try:
            if not self.root.winfo_exists():
                return
        except tk.TclError:
            return
        self.source_status.configure(text="正在检查安装文件…", fg=TEXT_2)
        self.source_checked = False

        def work():
            return self.engine.check_sources()

        threading.Thread(target=lambda: self._events.put(("source", work())), daemon=True).start()

    # ── 设置校验 ──
    def _schedule_port_check(self, delay: int = 450) -> None:
        if self._port_after:
            try:
                self.root.after_cancel(self._port_after)
            except tk.TclError:
                pass
        self._port_after = self.root.after(delay, self._check_port)

    def _check_port(self) -> bool:
        self._port_after = None
        raw = self.port_entry.get().strip()
        try:
            port = int(raw)
        except ValueError:
            self.port_state.configure(text="请输入 1-65535 的整数", fg=DANGER)
            return False
        if not 1 <= port <= 65535:
            self.port_state.configure(text="端口范围应为 1-65535", fg=DANGER)
            return False
        if self.previous and port == self.previous.port:
            if port_available(port):
                self.port_state.configure(text="端口可用（升级将复用）", fg=ACCENT)
            else:
                self.port_state.configure(text="当前安装正在使用，安装时会自动停止", fg=WARN)
            return True
        if port_available(port):
            self.port_state.configure(text="端口可用", fg=ACCENT)
            return True
        self.port_state.configure(text="端口已被占用，请更换", fg=DANGER)
        return False

    def _check_dirs(self) -> bool:
        try:
            install_dir = Path(os.path.expandvars(self.install_entry.get().strip())).expanduser()
            data_dir = Path(os.path.expandvars(self.data_entry.get().strip())).expanduser()
        except Exception:
            self.dir_status.configure(text="目录路径无效", fg=DANGER)
            return False
        ok_install = can_write_dir(install_dir)
        ok_data = can_write_dir(data_dir)
        if ok_install and ok_data:
            self.dir_status.configure(text="安装目录与数据目录均可写入。", fg=ACCENT)
            return True
        problems = []
        if not ok_install:
            problems.append("安装目录需要管理员权限")
        if not ok_data:
            problems.append("数据目录需要管理员权限")
        self.dir_status.configure(text="；".join(problems) + "，请选择其他目录或使用推荐目录。", fg=DANGER)
        return False

    def _browse_install(self) -> None:
        folder = filedialog.askdirectory(title="选择安装目录", initialdir=self.install_entry.get() or str(default_install_dir()))
        if folder:
            self.install_entry.delete(0, tk.END)
            self.install_entry.insert(0, folder)
            self._check_dirs()

    def _browse_data(self) -> None:
        folder = filedialog.askdirectory(title="选择数据目录", initialdir=self.data_entry.get() or str(default_data_dir()))
        if folder:
            self.data_entry.delete(0, tk.END)
            self.data_entry.insert(0, folder)
            self._check_dirs()
            self._on_data_changed()

    def _use_recommended(self) -> None:
        self.install_entry.delete(0, tk.END)
        self.install_entry.insert(0, str(default_install_dir()))
        self._check_dirs()

    def _on_data_changed(self) -> None:
        self._refresh_upgrade_hints()

    def _on_preserve_changed(self) -> None:
        self._refresh_upgrade_hints()
        if self.current_step == 2:
            self._refresh_account_state()

    def _refresh_upgrade_hints(self) -> None:
        messages = []
        if self.previous:
            if self.previous.users_exist and not self.preserve_accounts.get():
                messages.append("已取消保留账户：安装后将重建账户列表，现有用户将无法登录（用户文件不会被删除）。")
            try:
                data_dir = Path(os.path.expandvars(self.data_entry.get().strip())).expanduser()
                if data_dir != self.previous.data_dir:
                    messages.append("数据目录已更改：旧目录中的文件不会自动迁移，账户列表会迁移到新目录。")
            except Exception:
                pass
            try:
                install_dir = Path(os.path.expandvars(self.install_entry.get().strip())).expanduser()
                if install_dir != self.previous.install_dir:
                    messages.append("安装目录已更改：旧程序目录不会被自动删除，可稍后手动清理。")
            except Exception:
                pass
        self.step2_warning.configure(text="\n".join(messages), fg=WARN if messages else TEXT_3)

    def _validate_settings(self) -> bool:
        install_raw = self.install_entry.get().strip()
        data_raw = self.data_entry.get().strip()
        if not install_raw or not data_raw:
            self._message("路径不能为空", "请填写安装目录和数据目录。", "error")
            return False
        install_dir = Path(os.path.expandvars(install_raw)).expanduser()
        data_dir = Path(os.path.expandvars(data_raw)).expanduser()
        try:
            if install_dir.resolve() == data_dir.resolve():
                self._message("路径冲突", "安装目录与数据目录不能相同。", "error")
                return False
        except OSError:
            pass
        if not self._check_dirs():
            self._message("目录不可写", self.dir_status.cget("text"), "error")
            return False
        if not self._check_port():
            self._message("端口不可用", self.port_state.cget("text"), "error")
            return False
        self.install_dir = install_dir
        self.data_dir = data_dir
        self.port = int(self.port_entry.get().strip())
        return True

    # ── 账户 ──
    def _is_preserving_password(self) -> bool:
        if not (self.previous and self.previous.users_exist and self.preserve_accounts.get()):
            return False
        if self.reset_password.get():
            return False
        username = self.user_entry.get().strip()
        return bool(username) and username == self.previous.admin_user

    def _refresh_account_state(self) -> None:
        preserve = self._is_preserving_password()
        if preserve:
            self.account_notice.configure(
                text=f"将保留现有管理员「{self.previous.admin_user}」及原密码，无需重新输入。",
                fg=TEXT_2,
            )
            self.pass_entry.configure(state=tk.DISABLED)
            self.confirm_entry.configure(state=tk.DISABLED)
        else:
            if self.previous and self.previous.users_exist:
                self.account_notice.configure(
                    text=f"请输入管理员账户「{self.user_entry.get().strip() or '...'}」的新密码。",
                    fg=TEXT_2,
                )
            else:
                self.account_notice.configure(text="请创建管理员账户，用于登录网页端并管理用户。", fg=TEXT_2)
            self.pass_entry.configure(state=tk.NORMAL)
            self.confirm_entry.configure(state=tk.NORMAL)
        self._toggle_password()

    def _toggle_password(self) -> None:
        show = "" if self.show_password.get() else "•"
        if str(self.pass_entry.cget("state")) != tk.DISABLED:
            self.pass_entry.configure(show=show)
            self.confirm_entry.configure(show=show)

    def _validate_account(self) -> bool:
        username = self.user_entry.get().strip()
        if not valid_username(username):
            self.account_error.configure(text="用户名无效，不能包含 \\ / : * ? \" < > |")
            return False
        if self._is_preserving_password():
            self.admin_user = username
            self.admin_password = ""
            self.account_error.configure(text="")
            return True
        password = self.pass_entry.get()
        confirm = self.confirm_entry.get()
        if len(password) < 6:
            self.account_error.configure(text="密码至少 6 位")
            return False
        if password != confirm:
            self.account_error.configure(text="两次输入的密码不一致")
            return False
        self.admin_user = username
        self.admin_password = password
        self.account_error.configure(text="")
        return True

    # ── 摘要 ──
    def _update_summary(self) -> None:
        version_text = f"v{APP_VERSION}"
        if self.previous:
            version_text += f"（升级自 v{self.previous.version}）"
        accounts = "保留现有账户"
        if self.previous and self.previous.users_exist:
            accounts = "保留现有账户" if self.preserve_accounts.get() else "重建账户（旧用户将失效）"
        else:
            accounts = "创建管理员账户"
        shortcuts = []
        if self.create_desktop.get():
            shortcuts.append("桌面")
        if self.create_startmenu.get():
            shortcuts.append("开始菜单")
        values = {
            "version": version_text,
            "install": str(self.install_dir),
            "data": str(self.data_dir),
            "port": str(self.port),
            "admin": self.admin_user,
            "accounts": accounts,
            "shortcuts": "、".join(shortcuts) if shortcuts else "不创建",
            "service_autostart": "是" if self.service_autostart.get() else "否",
            "startup": "是" if self.startup_shortcut.get() else "否",
        }
        for key, value in values.items():
            self.summary_labels[key].configure(text=value)

    # ── 安装 ──
    def _start_install(self) -> None:
        if self.installing:
            return
        if not self._validate_settings():
            self._show_step(1)
            return
        if not self._validate_account():
            self._show_step(2)
            return

        dirs = [self.install_dir]
        if self.previous:
            dirs.append(self.previous.install_dir)
        processes = find_related_processes(dirs, [APP_EXE_NAME])
        stop_running = False
        if processes:
            names = []
            for process in processes:
                try:
                    names.append(f"{process.name()}({process.pid})")
                except Exception:
                    names.append(f"PID {process.pid}")
            if not self._confirm(
                "结束运行中的程序",
                "检测到 FIG 云盘正在运行：\n\n" + "、".join(names) + "\n\n是否自动结束这些进程并继续安装？",
                "结束并安装",
            ):
                return
            stop_running = True

        self.installing = True
        self.failed = False
        self.install_logs = []
        self._update_summary()
        self.summary_card.pack_forget()
        self.progress_card.pack(fill=tk.X, pady=(0, 10))
        self.install_error.configure(text="")
        self.install_error.pack(fill=tk.X)
        self.finish_frame.pack_forget()
        self.progress_bar.set(0)
        for icon, text in self._stage_rows:
            icon.configure(text="○", fg=TEXT_3)
            text.configure(fg=TEXT_3)
        for child in self.finish_frame.winfo_children():
            child.destroy()
        self.step_title.configure(text="正在安装")
        self.step_sub.configure(text="请稍候，安装完成后会显示访问地址")
        self.btn_next.set_text("安装中…")
        self.btn_next.set_enabled(False)
        self.btn_back.set_enabled(False)
        self.btn_cancel.set_enabled(False)
        self.btn_back.pack_forget()

        options = InstallOptions(
            install_dir=self.install_dir,
            data_dir=self.data_dir,
            port=self.port,
            admin_user=self.admin_user,
            admin_password=self.admin_password,
            create_desktop=self.create_desktop.get(),
            create_startmenu=self.create_startmenu.get(),
            auto_start=self.service_autostart.get(),
            startup_shortcut=self.startup_shortcut.get(),
            preserve_accounts=self.preserve_accounts.get(),
            reset_admin_password=self.reset_password.get(),
            stop_running=stop_running,
            node_path=self.node_info.path if self.node_info else "",
            previous=self.previous,
        )

        def progress(index, total, status, message, percent):
            self._events.put(("progress", index, total, status, message, percent))

        def log(line):
            self._events.put(("log", line))

        def run():
            try:
                self.engine.install(options, progress, log)
            except InstallError as error:
                self._events.put(("install_error", error.stage, str(error.error), traceback.format_exc()))
            except Exception as error:  # noqa: BLE001
                self._events.put(("install_error", self.engine._current_stage, str(error), traceback.format_exc()))
            else:
                self._events.put(("installed",))

        threading.Thread(target=run, daemon=True).start()

    def _on_progress(self, index: int, total: int, status: str, message: str, percent: int) -> None:
        self.progress_bar.set(percent)
        if index < len(self._stage_rows):
            icon, text = self._stage_rows[index]
            if status == "running":
                icon.configure(text="●", fg=WARN)
                text.configure(fg=TEXT)
            elif status == "done":
                icon.configure(text="✓", fg=ACCENT)
                text.configure(fg=TEXT_2)
            elif status == "error":
                icon.configure(text="✕", fg=DANGER)
                text.configure(fg=DANGER)
        self.stage_status.configure(text=message, fg=TEXT_2)

    def _on_installed(self) -> None:
        self.installing = False
        self.installed = True
        self.progress_bar.set(100)
        self.step_title.configure(text="安装完成")
        self.step_sub.configure(text="FIG 云盘已准备就绪")
        self.step_canvas.set_state(len(STEP_META), finished=True)
        self.summary_card.pack_forget()
        self.progress_card.pack_forget()
        self.install_error.pack_forget()
        self.btn_cancel.pack_forget()
        self.btn_back.pack_forget()
        self.btn_next.pack_forget()
        self.footer_hint.configure(text=f"安装位置：{self.install_dir}")
        self._build_finish()

    def _build_finish(self) -> None:
        for child in self.finish_frame.winfo_children():
            child.destroy()
        self.finish_frame.pack(fill=tk.BOTH, expand=True)

        icon = tk.Canvas(self.finish_frame, width=72, height=72, bg=BG, highlightthickness=0, bd=0)
        icon.pack(pady=(12, 8))
        icon.create_oval(3, 3, 69, 69, fill=ACCENT_DIM, outline=ACCENT, width=2)
        icon.create_text(36, 37, text="✓", fill=ACCENT, font=("Segoe UI", 30, "bold"))

        tk.Label(self.finish_frame, text="安装完成", font=ui_font(18, "bold"), fg=ACCENT, bg=BG).pack()
        tk.Label(
            self.finish_frame,
            text=f"FIG 云盘 V6A v{APP_VERSION} 已成功安装到本机。",
            font=ui_font(9),
            fg=TEXT_2,
            bg=BG,
        ).pack(pady=(4, 14))

        info_card = Card(self.finish_frame, padding=14)
        info_card.pack(fill=tk.X, pady=(0, 14))
        address = f"http://{get_local_ip()}:{self.port}"
        info = (
            f"程序目录    {self.install_dir}\n"
            f"数据目录    {self.data_dir}\n"
            f"访问地址    {address}\n"
            f"管理员      {self.admin_user}"
        )
        tk.Label(info_card.inner, text=info, font=mono_font(9), fg=TEXT_2, bg=CARD, justify="left", anchor="w").pack(fill=tk.X)

        if self.engine.warnings:
            tk.Label(
                self.finish_frame,
                text="安装完成，但有 " + str(len(self.engine.warnings)) + " 条警告（可点击「查看安装详情」）",
                font=ui_font(8),
                fg=WARN,
                bg=BG,
                anchor="w",
                justify="left",
                wraplength=580,
            ).pack(fill=tk.X, pady=(0, 6))

        buttons = tk.Frame(self.finish_frame, bg=BG)
        buttons.pack(pady=(4, 0))
        RoundedButton(buttons, "立即启动", self._launch, "primary", width=112, height=40, background=BG).pack(side=tk.LEFT)
        RoundedButton(buttons, "打开数据目录", self._open_data, "secondary", width=122, height=40, background=BG).pack(side=tk.LEFT, padx=(8, 0))
        if self.engine.warnings:
            RoundedButton(buttons, "查看详情", self._show_log, "ghost", width=96, height=40, background=BG).pack(side=tk.LEFT, padx=(8, 0))
        RoundedButton(buttons, "完成", self._on_close, "ghost", width=86, height=40, background=BG).pack(side=tk.LEFT, padx=(8, 0))

    def _on_install_error(self, stage: str, message: str, trace: str) -> None:
        self.installing = False
        self.failed = True
        self.append_log(trace)
        try:
            log_path = Path(tempfile.gettempdir()) / "figcloud_install_error.log"
            log_path.write_text("\n".join(self.install_logs) + "\n" + trace, encoding="utf-8")
        except OSError:
            pass
        self.install_error.configure(text=f"{stage}失败：{message}")
        self.install_error.pack(fill=tk.X)
        self.stage_status.configure(text="安装未完成", fg=DANGER)
        self.step_title.configure(text="安装失败")
        self.step_sub.configure(text=f"{stage}阶段出现问题，可查看详情后重试")
        self.btn_next.set_text("重试安装")
        self.btn_next.set_enabled(True)
        self.btn_back.set_enabled(True)
        self.btn_cancel.set_enabled(True)
        self.btn_back.pack(side=tk.RIGHT, padx=(0, 8), pady=16, before=self.btn_next)
        for child in self.finish_frame.winfo_children():
            child.destroy()
        RoundedButton(self.finish_frame, "查看安装详情", self._show_log, "ghost", width=120, height=32, background=BG).pack(
            side=tk.LEFT, padx=(0, 0), pady=(0, 0)
        )
        self.finish_frame.pack(fill=tk.X)

    def append_log(self, line: str) -> None:
        self.install_logs.append(line)

    def _show_log(self) -> None:
        dialog = ModalDialog(self.root, "安装详情", width=760, height=460)
        dialog.add_heading("安装详情")
        box = scrolledtext.ScrolledText(
            dialog.body,
            bg=BG_DEEP,
            fg=TEXT_2,
            insertbackground=ACCENT,
            font=mono_font(8),
            wrap=tk.WORD,
            relief=tk.FLAT,
            bd=0,
            padx=10,
            pady=8,
        )
        box.pack(fill=tk.BOTH, expand=True)
        box.insert(tk.END, "\n".join(self.install_logs))
        box.configure(state=tk.DISABLED)
        dialog.add_button("关闭", lambda: dialog.close(True), "primary")
        dialog.show()

    def _launch(self) -> None:
        try:
            self.engine.launch(self.install_dir)
        except OSError as error:
            self._message("启动失败", f"无法启动程序：{error}", "error")
            return
        self.root.destroy()

    def _open_data(self) -> None:
        try:
            os.startfile(str(self.data_dir))  # type: ignore[attr-defined]
        except OSError as error:
            self._message("打开失败", str(error), "error")

    # ── 事件循环 ──
    def _drain_events(self) -> None:
        try:
            while True:
                event = self._events.get_nowait()
                kind = event[0]
                if kind == "node":
                    self._on_node(event[1])
                elif kind == "source":
                    problems = event[1]
                    self.source_problems = problems
                    self.source_checked = True
                    if problems:
                        self.source_status.configure(text="安装文件存在问题：\n" + "\n".join("• " + item for item in problems), fg=DANGER)
                    else:
                        self.source_status.configure(text="主程序与服务端文件完整，可以开始安装。", fg=ACCENT)
                elif kind == "progress":
                    self._on_progress(*event[1:])
                elif kind == "log":
                    self.append_log(event[1])
                elif kind == "installed":
                    self._on_installed()
                elif kind == "install_error":
                    self._on_install_error(event[1], event[2], event[3])
        except queue.Empty:
            pass
        try:
            if not self.installed and self.root.winfo_exists():
                self._events_after = self.root.after(60, self._drain_events)
        except tk.TclError:
            self._events_after = None

    # ── 提示与关闭 ──
    def _message(self, title: str, message: str, kind: str = "info") -> None:
        dialog = ModalDialog(self.root, title, width=540, height=320)
        dialog.add_heading(title)
        dialog.add_text(message, DANGER if kind == "error" else TEXT_2)
        ok = dialog.add_button("知道了", lambda: dialog.close(True), "primary")
        dialog.bind("<Return>", lambda _e: dialog.close(True))
        dialog.show(focus=ok)

    def _confirm(self, title: str, message: str, confirm_text: str) -> bool:
        dialog = ModalDialog(self.root, title, width=540, height=320)
        dialog.add_heading(title)
        dialog.add_text(message)
        dialog.add_button("取消", lambda: dialog.close(False), "secondary")
        ok = dialog.add_button(confirm_text, lambda: dialog.close(True), "primary")
        dialog.bind("<Return>", lambda _e: dialog.close(True))
        return bool(dialog.show(focus=ok))

    def _on_close(self) -> None:
        if self.installing:
            if not self._confirm(
                "退出安装",
                "安装正在进行中，退出可能导致安装不完整。\n\n确定要退出安装向导吗？",
                "退出安装",
            ):
                return
        self.root.destroy()

    def run(self) -> None:
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()
        self.root.mainloop()


def _safe_print(text: str) -> None:
    try:
        if sys.stdout is not None:
            print(text)
    except Exception:
        pass


def _arg_map(argv: list[str]) -> tuple[dict[str, str], set[str]]:
    values: dict[str, str] = {}
    flags: set[str] = set()
    for arg in argv:
        if not arg.startswith("--"):
            continue
        body = arg[2:]
        if "=" in body:
            key, value = body.split("=", 1)
            values[key] = value
        else:
            flags.add(body)
    return values, flags


def run_check() -> int:
    engine = InstallEngine()
    problems = engine.check_sources()
    payload = {
        "ok": not problems,
        "version": APP_VERSION,
        "source_root": str(engine.source_root),
        "source_exe": str(engine.source_exe),
        "problems": problems,
    }
    import json

    _safe_print(json.dumps(payload, ensure_ascii=False, indent=2))
    return 0 if not problems else 1


def run_silent(argv: list[str]) -> int:
    values, flags = _arg_map(argv)
    engine = InstallEngine()
    previous = engine.detect_previous()
    install_dir = Path(values.get("dir") or (previous.install_dir if previous else default_install_dir()))
    data_dir = Path(values.get("data") or (previous.data_dir if previous else default_data_dir()))
    try:
        port = int(values.get("port") or (previous.port if previous else 8080))
    except ValueError:
        port = 8080
    admin = values.get("admin") or (previous.admin_user if previous else "admin")
    password = values.get("password", "")
    preserve = "no-preserve" not in flags

    if not previous and not password:
        _safe_print("静默安装失败：全新安装需要通过 --password=... 指定管理员密码")
        return 2
    if not preserve and not password:
        _safe_print("静默安装失败：--no-preserve 时需要提供管理员密码")
        return 2

    node = find_node(values.get("node"))
    options = InstallOptions(
        install_dir=install_dir,
        data_dir=data_dir,
        port=port,
        admin_user=admin,
        admin_password=password,
        create_desktop="no-desktop" not in flags and "no-shortcuts" not in flags,
        create_startmenu="no-startmenu" not in flags and "no-shortcuts" not in flags,
        auto_start="no-auto-start" not in flags,
        startup_shortcut="startup" in flags,
        preserve_accounts=preserve,
        reset_admin_password="reset-password" in flags,
        stop_running="no-stop" not in flags,
        node_path=node.path if node else "",
        previous=previous,
        skip_registry="no-registry" in flags,
    )

    lines: list[str] = []

    def log(line: str) -> None:
        lines.append(line)
        _safe_print(line)

    try:
        engine.install(options, log=log)
    except InstallError as error:
        lines.append(f"ERROR {error.stage}: {error.error}")
        lines.append(traceback.format_exc())
        _write_silent_log(lines)
        _safe_print(f"静默安装失败：{error}")
        return 1
    except Exception as error:  # noqa: BLE001
        lines.append(f"ERROR: {error}")
        lines.append(traceback.format_exc())
        _write_silent_log(lines)
        _safe_print(f"静默安装失败：{error}")
        return 1

    _write_silent_log(lines)
    _safe_print(f"安装完成：{install_dir}")
    if "launch" in flags:
        try:
            engine.launch(install_dir)
        except OSError as error:
            _safe_print(f"启动失败：{error}")
    return 0


def _write_silent_log(lines: list[str]) -> None:
    try:
        path = Path(tempfile.gettempdir()) / "figcloud_install.log"
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    except OSError:
        pass


def main() -> int:
    args = sys.argv[1:]
    if "--version" in args:
        _safe_print(f"FIG 云盘 V6A 安装程序 v{APP_VERSION}")
        return 0
    if "--check" in args:
        return run_check()
    if "--silent" in args:
        return run_silent(args)
    if sys.platform == "win32":
        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
        except Exception:
            try:
                ctypes.windll.user32.SetProcessDPIAware()
            except Exception:
                pass
    wizard = InstallerWizard()
    wizard.run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
