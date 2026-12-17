"""FIG 云盘本地管理端主窗口。"""

from __future__ import annotations

import os
import queue
import threading
import time
import tkinter as tk
from tkinter import ttk
from typing import Any, Callable

import psutil

from ..config import AppConfig, load_users, save_users
from ..logbus import LogBus
from ..netutil import get_local_ip
from ..nodeutil import NodeInfo, find_node
from ..paths import app_dir
from ..security import hash_password
from ..storage import local_storage, server_storage
from ..utils import valid_username
from ..version import APP_CODENAME, APP_NAME, APP_VERSION
from . import theme
from .tabs.connections import ConnectionsTab
from .tabs.dashboard import DashboardTab
from .tabs.logs import LogsTab
from .tabs.monitor import MonitorTab
from .tabs.settings import SettingsTab
from .tabs.users import UsersTab
from .theme import (
    ACCENT,
    ACCENT_DIM,
    BG,
    BG_DEEP,
    BORDER,
    CARD,
    DANGER,
    INFO,
    SURFACE,
    TEXT,
    TEXT_2,
    TEXT_3,
    WARN,
    center_window,
    enable_dark_titlebar,
    mono_font,
    ui_font,
)
from .widgets import (
    ModalDialog,
    RoundedButton,
    ToastHost,
    ask_choice,
    ask_confirm,
    make_entry,
    show_message,
)


class _AsyncError:
    def __init__(self, error: BaseException) -> None:
        self.error = error


class CloudDriveApp:
    def __init__(self, root: tk.Tk, config: AppConfig, logs: LogBus) -> None:
        from ..server_manager import ServerManager

        self.root = root
        self.config = config
        self.logs = logs
        self.manager = ServerManager(config, logs)
        self.app_dir = app_dir()
        self.toast = ToastHost(root)
        self.server_running = False
        self.node_info: NodeInfo | None = None
        self.storage_items: list[dict] = []
        self.storage_text_by_user: dict[str, str] = {}
        self._queue: queue.Queue = queue.Queue()
        self._poll_busy = False
        self._want_connections = False
        self._next_storage = 0.0
        self._action_busy = False
        self._expect_stop = False
        self._closing = False
        self._stop_then_exit = False
        self._last_status = "stopped"
        self._first_run_done = True
        self._after_queue_id = None
        self._after_poll_id = None
        self._after_bootstrap_id = None
        self.root.bind("<Destroy>", self._on_root_destroy, add="+")

        theme.apply_theme(root)
        self._build_ui()
        self._update_address()
        self._refresh_footer()

        self.logs.add(f"[系统] 管理端启动 v{APP_VERSION}")
        self.logs.add(f"[系统] 配置文件：{config.path}")
        self._after_queue_id = self.root.after(50, self._drain_queue)
        self._after_bootstrap_id = self.root.after(300, self._bootstrap)
        self._after_poll_id = self.root.after(2000, self._poll_tick)

    def _on_root_destroy(self, event) -> None:
        if event.widget is not self.root:
            return
        self._closing = True
        for after_id in (self._after_queue_id, self._after_poll_id, self._after_bootstrap_id):
            if after_id:
                try:
                    self.root.after_cancel(after_id)
                except tk.TclError:
                    pass
        self._after_queue_id = None
        self._after_poll_id = None
        self._after_bootstrap_id = None

    # ── 界面 ──
    def _build_ui(self) -> None:
        self.root.title(f"{APP_NAME} · v{APP_VERSION}")
        self.root.configure(bg=BG)
        screen_w = self.root.winfo_screenwidth()
        screen_h = self.root.winfo_screenheight()
        scale = theme.ui_scale(self.root)
        width = min(int(1140 * scale), max(900, screen_w - 60))
        height = min(int(780 * scale), max(680, screen_h - 120))
        center_window(self.root, width, height)
        self.root.minsize(min(int(1000 * scale), width), min(int(680 * scale), height))
        enable_dark_titlebar(self.root)
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

        topbar = tk.Frame(self.root, bg=BG_DEEP, height=62)
        topbar.pack(fill=tk.X, side=tk.TOP)
        topbar.pack_propagate(False)
        tk.Frame(self.root, bg=BORDER, height=1).pack(fill=tk.X, side=tk.TOP)

        brand = tk.Frame(topbar, bg=BG_DEEP)
        brand.pack(side=tk.LEFT, padx=(20, 0), pady=12)
        tk.Label(brand, text="⬡", font=("Segoe UI", 20, "bold"), fg=ACCENT, bg=BG_DEEP).pack(side=tk.LEFT)
        tk.Label(
            brand,
            text="FIG 云盘",
            font=ui_font(13, "bold"),
            fg=TEXT,
            bg=BG_DEEP,
        ).pack(side=tk.LEFT, padx=(8, 6))
        tk.Label(
            brand,
            text=APP_CODENAME,
            font=mono_font(8, "bold"),
            fg=ACCENT,
            bg=ACCENT_DIM,
            padx=7,
            pady=1,
        ).pack(side=tk.LEFT)
        tk.Label(
            brand,
            text=f"v{APP_VERSION}",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG_DEEP,
        ).pack(side=tk.LEFT, padx=(6, 0))

        address = tk.Frame(topbar, bg=BG_DEEP)
        address.pack(side=tk.LEFT, padx=(22, 0), pady=12)
        self.address_label = tk.Label(
            address,
            text="",
            font=mono_font(9),
            fg=TEXT_3,
            bg=BG_DEEP,
            cursor="hand2",
        )
        self.address_label.pack(side=tk.LEFT)
        self.address_label.bind("<Button-1>", lambda _e: self._copy_address())

        actions = tk.Frame(topbar, bg=BG_DEEP)
        actions.pack(side=tk.RIGHT, padx=(0, 18), pady=12)
        self.btn_restart = RoundedButton(
            actions, "重启", self.restart_server, "ghost", width=76, height=34, background=BG_DEEP
        )
        self.btn_restart.pack(side=tk.LEFT, padx=(0, 8))
        self.btn_stop = RoundedButton(
            actions, "停止服务", self.stop_server, "danger", width=104, height=34, background=BG_DEEP
        )
        self.btn_stop.pack(side=tk.LEFT, padx=(0, 8))
        self.btn_start = RoundedButton(
            actions, "启动服务", self.start_server, "primary", width=104, height=34, background=BG_DEEP
        )
        self.btn_start.pack(side=tk.LEFT)

        status = tk.Frame(topbar, bg=BG_DEEP)
        status.pack(side=tk.RIGHT, padx=(0, 14), pady=12)
        self.status_dot = tk.Label(status, text="●", font=("Segoe UI", 15), fg=DANGER, bg=BG_DEEP)
        self.status_dot.pack(side=tk.LEFT)
        self.status_label = tk.Label(
            status,
            text="未运行",
            font=ui_font(9, "bold"),
            fg=DANGER,
            bg=BG_DEEP,
        )
        self.status_label.pack(side=tk.LEFT, padx=(5, 0))

        # 状态栏先于 Notebook 布局，避免 Notebook 占满后把底部状态栏挤出窗口。
        footer = tk.Frame(self.root, bg=BG_DEEP, height=28)
        footer.pack(fill=tk.X, side=tk.BOTTOM)
        footer.pack_propagate(False)
        tk.Frame(self.root, bg=BORDER, height=1).pack(fill=tk.X, side=tk.BOTTOM)
        self.footer_left = tk.Label(
            footer,
            text="",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG_DEEP,
            anchor="w",
        )
        self.footer_left.pack(side=tk.LEFT, padx=18)
        self.footer_right = tk.Label(
            footer,
            text="",
            font=mono_font(8),
            fg=TEXT_3,
            bg=BG_DEEP,
            anchor="e",
        )
        self.footer_right.pack(side=tk.RIGHT, padx=18)

        self.notebook = ttk.Notebook(self.root)
        self.notebook.pack(fill=tk.BOTH, expand=True, padx=10, pady=(8, 0))

        self.dashboard = DashboardTab(self.notebook, self)
        self.monitor = MonitorTab(self.notebook, self)
        self.users = UsersTab(self.notebook, self)
        self.connections = ConnectionsTab(self.notebook, self)
        self.logs_tab = LogsTab(self.notebook, self)
        self.settings = SettingsTab(self.notebook, self)

        self.notebook.add(self.dashboard, text="  仪表盘  ")
        self.notebook.add(self.monitor, text="  系统监控  ")
        self.notebook.add(self.users, text="  用户管理  ")
        self.notebook.add(self.connections, text="  连接管理  ")
        self.notebook.add(self.logs_tab, text="  实时日志  ")
        self.notebook.add(self.settings, text="  设置  ")
        self.notebook.bind("<<NotebookTabChanged>>", self._on_tab_changed)

        self._apply_action_state("stopped")

    def _on_tab_changed(self, _event=None) -> None:
        try:
            index = self.notebook.index(self.notebook.select())
        except tk.TclError:
            return
        if index == 3:
            self._want_connections = True
            self.refresh_connections()
        elif index == 4:
            self.logs_tab.pump()
        elif index == 2:
            self.users.refresh()
        elif index == 5:
            self.settings._check_port()

    def _update_address(self) -> None:
        ip = get_local_ip()
        self._address = f"http://{ip}:{self.config.port}"
        self.address_label.configure(text=self._address)
        self.dashboard.set_address(ip)

    def _copy_address(self) -> None:
        self.root.clipboard_clear()
        self.root.clipboard_append(self._address)
        self.toast.show("访问地址已复制", "success")

    def _refresh_footer(self) -> None:
        self.footer_left.configure(text=f"数据目录：{self.config.data_dir}")
        if self.node_info:
            node_text = f"Node.js {self.node_info.version}"
        else:
            node_text = "Node.js 未检测"
        self.footer_right.configure(text=f"{node_text}    {APP_NAME} v{APP_VERSION}")

    # ── 异步调度 ──
    def run_async(
        self,
        work: Callable[[], Any],
        on_done: Callable[[Any], None],
        error_prefix: str = "操作失败",
    ) -> None:
        def runner() -> None:
            try:
                result: Any = work()
            except BaseException as error:  # noqa: BLE001
                result = _AsyncError(error)
            self._queue.put((on_done, result, error_prefix))

        threading.Thread(target=runner, daemon=True).start()

    def _drain_queue(self) -> None:
        try:
            while True:
                callback, result, prefix = self._queue.get_nowait()
                if isinstance(result, _AsyncError):
                    self.logs.add(f"[错误] {prefix}：{result.error}")
                    if not self._closing:
                        self.toast.show(f"{prefix}：{result.error}", "error")
                    continue
                if self._closing:
                    continue
                try:
                    callback(result)
                except Exception as error:  # noqa: BLE001
                    self.logs.add(f"[错误] 界面回调异常：{error}")
        except queue.Empty:
            pass
        if not self._closing:
            try:
                self._after_queue_id = self.root.after(50, self._drain_queue)
            except tk.TclError:
                self._after_queue_id = None

    # ── 启动流程 ──
    def _bootstrap(self) -> None:
        if self._closing:
            return
        self.run_async(lambda: find_node(self.config.node_path), self._on_node_detected, "检测 Node.js")

        if not load_users(self.config):
            if not self._first_run_setup():
                self._first_run_done = False
                self.toast.show("尚未创建管理员账户，可在「用户管理」中添加", "warn")
                return

        if self.config.auto_start:
            self.start_server(silent=True)
        else:
            self._refresh_status_visual("stopped")

    def _on_node_detected(self, info: NodeInfo | None) -> None:
        self.node_info = info
        self.settings._show_node(info)
        self._refresh_footer()
        if info is None:
            self.toast.show("未检测到 Node.js，请安装 Node.js 16+", "warn")

    def _first_run_setup(self) -> bool:
        dialog = ModalDialog(self.root, "创建管理员账户", width=500, height=430)
        dialog.add_heading("首次使用 · 创建管理员")
        dialog.add_text("当前数据目录中还没有任何账户。请创建管理员账户，用于登录网页端和管理云盘。")
        tk.Label(dialog.body, text="用户名", font=ui_font(9), fg=TEXT_3, bg=BG, anchor="w").pack(fill=tk.X)
        user_entry = make_entry(dialog.body, value=self.config.admin_user or "admin", width=32)
        user_entry.pack(fill=tk.X, ipady=6, pady=(4, 10))
        tk.Label(dialog.body, text="密码（至少 6 位）", font=ui_font(9), fg=TEXT_3, bg=BG, anchor="w").pack(fill=tk.X)
        pass_entry = make_entry(dialog.body, show="•", width=32)
        pass_entry.pack(fill=tk.X, ipady=6, pady=(4, 10))
        tk.Label(dialog.body, text="确认密码", font=ui_font(9), fg=TEXT_3, bg=BG, anchor="w").pack(fill=tk.X)
        confirm_entry = make_entry(dialog.body, show="•", width=32)
        confirm_entry.pack(fill=tk.X, ipady=6, pady=(4, 4))
        error = dialog.add_error_label()

        def submit() -> None:
            name = user_entry.get().strip()
            password = pass_entry.get()
            confirm = confirm_entry.get()
            if not valid_username(name):
                error.configure(text="用户名无效，不能包含 \\ / : * ? \" < > |")
                user_entry.focus_set()
                return
            if len(password) < 6:
                error.configure(text="密码至少 6 位")
                pass_entry.focus_set()
                return
            if password != confirm:
                error.configure(text="两次输入的密码不一致")
                confirm_entry.focus_set()
                return
            try:
                save_users(self.config, {name: hash_password(password)})
                (self.config.data_dir / name).mkdir(parents=True, exist_ok=True)
                self.config.admin_user = name
                self.config.save()
            except OSError as exc:
                error.configure(text=f"保存失败：{exc}")
                return
            dialog.close(True)

        dialog.add_button("退出", lambda: dialog.close(False), "secondary")
        ok = dialog.add_button("创建并继续", submit, "primary")
        dialog.bind("<Return>", lambda _e: submit())
        user_entry.focus_set()
        result = dialog.show(focus=user_entry)
        if result:
            self.toast.show("管理员账户已创建", "success")
            self.logs.add(f"[系统] 已创建管理员账户 {self.config.admin_user}")
            self.settings.refresh()
            self.users.refresh()
            return True
        return False

    # ── 服务控制 ──
    def start_server(self, silent: bool = False) -> None:
        if self._action_busy:
            return
        self._expect_stop = False
        self._set_action_busy(True, "正在启动服务…")
        self.toast.show("正在启动服务…", "info")

        def work():
            ok, message = self.manager.start()
            stats = self.manager.refresh()
            return ok, message, stats

        def done(result):
            ok, message, stats = result
            self._set_action_busy(False)
            self._apply_stats(stats)
            if ok:
                self.toast.show(message, "success")
            else:
                self.logs.add(f"[错误] {message}")
                if silent:
                    self.toast.show(message, "error")
                else:
                    show_message(self.root, "服务启动失败", message, "error")

        self.run_async(work, done, "启动服务")

    def stop_server(self) -> None:
        if self._action_busy:
            return
        if not self.server_running and not self.manager.is_owned_process_alive():
            self.toast.show("服务未运行", "warn")
            return
        self._expect_stop = True
        self._set_action_busy(True, "正在停止服务…")

        def work():
            ok, message = self.manager.stop()
            stats = self.manager.refresh()
            return ok, message, stats

        def done(result):
            ok, message, stats = result
            self._apply_stats(stats)
            self._expect_stop = False
            self._set_action_busy(False)
            self.toast.show(message, "success" if ok else "warn")

        self.run_async(work, done, "停止服务")

    def restart_server(self) -> None:
        if self._action_busy:
            return
        self._expect_stop = True
        self._set_action_busy(True, "正在重启服务…")
        self.toast.show("正在重启服务…", "info")

        def work():
            self.manager.stop()
            time.sleep(0.6)
            ok, message = self.manager.start()
            stats = self.manager.refresh()
            return ok, message, stats

        def done(result):
            ok, message, stats = result
            self._apply_stats(stats)
            self._expect_stop = False
            self._set_action_busy(False)
            self.toast.show(message if ok else f"重启失败：{message}", "success" if ok else "error")

        self.run_async(work, done, "重启服务")

    def refresh_connections(self) -> None:
        if not self.server_running:
            self.connections.update_connections([])
            return

        def work():
            return self.manager.get_connections()

        self.run_async(work, self.connections.update_connections, "读取连接")

    def request_storage_refresh(self) -> None:
        self._next_storage = 0.0

    def on_config_changed(self) -> None:
        self._update_address()
        self._refresh_footer()

    # ── 状态轮询 ──
    def _poll_tick(self) -> None:
        if self._closing or self._stop_then_exit:
            return
        try:
            index = self.notebook.index(self.notebook.select())
        except tk.TclError:
            index = 0
        self._want_connections = index == 3
        if not self._poll_busy:
            self._poll_busy = True
            want_connections = self._want_connections
            want_storage = time.time() >= self._next_storage
            if want_storage:
                self._next_storage = time.time() + 15
            threading.Thread(
                target=self._poll_worker,
                args=(want_connections, want_storage),
                daemon=True,
            ).start()
        try:
            self._after_poll_id = self.root.after(2000, self._poll_tick)
        except tk.TclError:
            self._after_poll_id = None

    def _poll_worker(self, want_connections: bool, want_storage: bool) -> None:
        data: dict[str, Any] = {}
        try:
            stats = self.manager.refresh()
            data["stats"] = stats
            try:
                cpu = psutil.cpu_percent(interval=None)
                memory = psutil.virtual_memory()
                try:
                    usage = psutil.disk_usage(str(self.config.data_dir))
                    disk_total, disk_used = usage.total, usage.used
                except OSError:
                    disk_total, disk_used = 0, 0
                data["system"] = {
                    "cpu": cpu,
                    "mem_total": memory.total,
                    "mem_used": memory.used,
                    "mem_pct": memory.percent,
                    "disk_total": disk_total,
                    "disk_used": disk_used,
                    "disk_pct": (disk_used / disk_total * 100) if disk_total else 0,
                    "node_pid": stats.get("pid") or 0,
                    "version": stats.get("version") or APP_VERSION,
                }
            except Exception as error:  # noqa: BLE001
                self.logs.add(f"[错误] 读取系统信息失败：{error}")
                data["system"] = None

            if want_connections and stats.get("status") == "running":
                data["connections"] = self.manager.get_connections()

            if want_storage:
                if stats.get("status") == "running":
                    sizes = self.manager.get_sizes()
                    data["storage"] = server_storage(self.config, sizes)
                else:
                    data["storage"] = local_storage(self.config)
        except Exception as error:  # noqa: BLE001
            self.logs.add(f"[错误] 状态刷新失败：{error}")
        finally:
            self._queue.put((self._apply_poll, data, "刷新状态"))

    def _apply_poll(self, data: dict[str, Any]) -> None:
        stats = data.get("stats")
        if stats:
            self._apply_stats(stats)
        system = data.get("system")
        if system is not None:
            self.monitor.update_info(system)
        connections = data.get("connections")
        if connections is not None:
            self.connections.update_connections(connections)
        storage = data.get("storage")
        if storage is not None:
            self.storage_items = storage
            self.storage_text_by_user = {
                item["name"]: item.get("size_text", "") for item in storage
            }
            self.dashboard.update_storage(storage)
            self.users.refresh()
        self.logs_tab.pump()
        self._poll_busy = False

    def _apply_stats(self, stats: dict[str, Any]) -> None:
        status = str(stats.get("status") or "stopped")
        was_running = self._last_status in {"running", "starting"}
        self._last_status = status
        self.server_running = status == "running"
        self._apply_action_state(status)
        self.dashboard.update_stats(stats)
        if not self._action_busy:
            self._refresh_status_visual(status)

        if was_running and status == "stopped" and not self._expect_stop and not self._closing:
            self.toast.show("服务已停止，请查看「实时日志」", "warn")

        if status == "running":
            self._refresh_status_visual("running")

    def _apply_action_state(self, status: str) -> None:
        if self._action_busy:
            return
        running = status in {"running", "starting"}
        self.btn_start.set_enabled(not running)
        self.btn_stop.set_enabled(running and status == "running")
        self.btn_restart.set_enabled(running and status == "running")

    def _set_action_busy(self, busy: bool, label: str = "") -> None:
        self._action_busy = busy
        self.btn_start.set_enabled(not busy and not self.server_running)
        self.btn_stop.set_enabled(not busy and self.server_running)
        self.btn_restart.set_enabled(not busy and self.server_running)
        if busy and label:
            self.status_dot.configure(fg=WARN)
            self.status_label.configure(text=label, fg=WARN)
        elif not busy:
            self._refresh_status_visual(self._last_status)

    def _refresh_status_visual(self, status: str) -> None:
        if status == "running":
            self.status_dot.configure(fg=ACCENT)
            self.status_label.configure(text="运行中", fg=ACCENT)
        elif status == "starting":
            self.status_dot.configure(fg=WARN)
            self.status_label.configure(text="启动中", fg=WARN)
        else:
            self.status_dot.configure(fg=DANGER)
            self.status_label.configure(text="未运行", fg=DANGER)

    # ── 关闭 ──
    def _on_close(self) -> None:
        if self._action_busy:
            self.toast.show("正在执行操作，请稍候…", "warn")
            return
        if not self.server_running:
            self._closing = True
            self.root.destroy()
            return

        choice = ask_choice(
            self.root,
            "退出管理端",
            "云盘服务仍在运行。\n\n选择「后台运行」会保留服务，下次启动管理端时自动接管；"
            "选择「停止服务并退出」会先停止服务。",
            options=[
                ("停止服务并退出", "stop", "danger"),
                ("后台运行", "background", "secondary"),
            ],
            cancel_text="取消",
        )
        if choice == "background":
            self.logs.add("[系统] 管理端退出，服务继续在后台运行")
            self._closing = True
            self.root.destroy()
            return
        if choice == "stop":
            self._stop_then_exit = True
            self._set_action_busy(True, "正在停止服务…")
            self.toast.show("正在停止服务…", "info")

            def done(result):
                ok, message = result
                if not ok:
                    self.logs.add(f"[错误] {message}")
                self._closing = True
                try:
                    self.root.destroy()
                except tk.TclError:
                    pass

            self.run_async(self.manager.stop, done, "停止服务")
