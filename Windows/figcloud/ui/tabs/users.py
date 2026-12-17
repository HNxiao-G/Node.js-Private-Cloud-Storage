from __future__ import annotations

import tkinter as tk
from tkinter import ttk

from ...config import load_users, save_users
from ...security import hash_password
from ...utils import valid_username
from ..theme import (
    ACCENT,
    BG,
    BORDER,
    CARD,
    DANGER,
    TEXT,
    TEXT_2,
    TEXT_3,
    mono_font,
    ui_font,
)
from ..widgets import (
    Card,
    RoundedButton,
    ask_confirm,
    ask_text,
    make_entry,
    section_title,
    show_message,
)


class UsersTab(tk.Frame):
    def __init__(self, parent: tk.Misc, app) -> None:
        super().__init__(parent, bg=BG)
        self.app = app
        self._signature = None
        self._build()

    def _build(self) -> None:
        outer = tk.Frame(self, bg=BG)
        outer.pack(fill=tk.BOTH, expand=True, padx=22, pady=18)

        add_card = Card(outer, padding=16)
        add_card.pack(fill=tk.X, pady=(0, 12))
        section_title(add_card.inner, "添加用户", ACCENT).pack(anchor="w", pady=(0, 10))

        form = tk.Frame(add_card.inner, bg=CARD)
        form.pack(fill=tk.X)
        tk.Label(form, text="用户名", font=ui_font(9), fg=TEXT_3, bg=CARD).pack(side=tk.LEFT)
        self.user_entry = make_entry(form, width=16)
        self.user_entry.pack(side=tk.LEFT, padx=(8, 16), ipady=5)
        tk.Label(form, text="初始密码", font=ui_font(9), fg=TEXT_3, bg=CARD).pack(side=tk.LEFT)
        self.pass_entry = make_entry(form, width=16, show="•")
        self.pass_entry.pack(side=tk.LEFT, padx=(8, 16), ipady=5)
        self.add_button = RoundedButton(
            form,
            "+ 添加用户",
            self._add_user,
            "primary",
            width=112,
            height=34,
            background=CARD,
        )
        self.add_button.pack(side=tk.LEFT)
        tk.Label(
            add_card.inner,
            text="用户名不能包含 \\ / : * ? \" < > |，密码至少 6 位。",
            font=ui_font(8),
            fg=TEXT_3,
            bg=CARD,
        ).pack(anchor="w", pady=(8, 0))
        self.user_entry.bind("<Return>", lambda _e: self.pass_entry.focus_set())
        self.pass_entry.bind("<Return>", lambda _e: self._add_user())

        list_card = Card(outer, padding=0)
        list_card.pack(fill=tk.BOTH, expand=True)
        header = tk.Frame(list_card.inner, bg=CARD)
        header.pack(fill=tk.X, padx=16, pady=(14, 10))
        section_title(header, "用户列表", TEXT_3).pack(side=tk.LEFT)
        self.count_label = tk.Label(header, text="", font=mono_font(9), fg=TEXT_3, bg=CARD)
        self.count_label.pack(side=tk.RIGHT)

        table_host = tk.Frame(list_card.inner, bg=CARD)
        table_host.pack(fill=tk.BOTH, expand=True, padx=1)
        self.tree = ttk.Treeview(
            table_host,
            columns=("name", "size", "role"),
            show="headings",
            style="Cyber.Treeview",
            selectmode="browse",
        )
        self.tree.heading("name", text="用户名")
        self.tree.heading("size", text="存储占用")
        self.tree.heading("role", text="权限")
        self.tree.column("name", width=240, anchor="w")
        self.tree.column("size", width=140, anchor="e")
        self.tree.column("role", width=110, anchor="center")
        scroll = ttk.Scrollbar(table_host, orient=tk.VERTICAL, command=self.tree.yview, style="Cyber.Vertical.TScrollbar")
        self.tree.configure(yscrollcommand=scroll.set)
        self.tree.pack(side=tk.LEFT, fill=tk.BOTH, expand=True)
        scroll.pack(side=tk.RIGHT, fill=tk.Y)
        self.tree.bind("<Double-1>", lambda _e: self._change_password())

        footer = tk.Frame(list_card.inner, bg=CARD)
        footer.pack(fill=tk.X, padx=16, pady=12)
        RoundedButton(
            footer, "修改密码", self._change_password, "secondary", width=104, height=34, background=CARD
        ).pack(side=tk.LEFT)
        RoundedButton(
            footer, "删除用户", self._delete_user, "danger", width=100, height=34, background=CARD
        ).pack(side=tk.LEFT, padx=(8, 0))
        RoundedButton(
            footer, "刷新", self.refresh, "ghost", width=76, height=34, background=CARD
        ).pack(side=tk.RIGHT)

    def _server_running(self) -> bool:
        return bool(getattr(self.app, "server_running", False))

    def _selected_user(self) -> str | None:
        selection = self.tree.selection()
        if not selection:
            return None
        values = self.tree.item(selection[0], "values")
        return str(values[0]) if values else None

    def _add_user(self) -> None:
        name = self.user_entry.get().strip()
        password = self.pass_entry.get()
        if not name or not password:
            self.app.toast.show("请填写用户名和密码", "warn")
            return
        if not valid_username(name):
            self.app.toast.show("用户名包含非法字符", "error")
            return
        if len(password) < 6:
            self.app.toast.show("密码至少 6 位", "warn")
            return

        if self._server_running():
            def work():
                return self.app.manager.add_user(name, password)

            def done(result):
                ok, message = result
                if ok:
                    self.user_entry.delete(0, tk.END)
                    self.pass_entry.delete(0, tk.END)
                    self.app.toast.show(f"已添加用户 {name}", "success")
                    self.refresh()
                    self.app.request_storage_refresh()
                else:
                    self.app.toast.show(message, "error")

            self.app.run_async(work, done)
            return

        users = load_users(self.app.config)
        if name in users:
            self.app.toast.show("用户已存在", "warn")
            return
        users[name] = hash_password(password)
        try:
            save_users(self.app.config, users)
            (self.app.config.data_dir / name).mkdir(parents=True, exist_ok=True)
        except OSError as error:
            self.app.toast.show(f"保存失败：{error}", "error")
            return
        self.user_entry.delete(0, tk.END)
        self.pass_entry.delete(0, tk.END)
        self.app.toast.show(f"已添加用户 {name}", "success")
        self.refresh()
        self.app.request_storage_refresh()

    def _change_password(self) -> None:
        name = self._selected_user()
        if not name:
            self.app.toast.show("请先选择一个用户", "warn")
            return
        password = ask_text(
            self,
            "修改密码",
            f"请输入用户「{name}」的新密码（至少 6 位）。",
            password=True,
            confirm_text="保存",
            validate=lambda value: None if len(value) >= 6 else "密码至少 6 位",
        )
        if not password:
            return

        if self._server_running():
            def work():
                return self.app.manager.change_password(name, password)

            def done(result):
                ok, message = result
                self.app.toast.show("密码已修改" if ok else message, "success" if ok else "error")

            self.app.run_async(work, done)
            return

        users = load_users(self.app.config)
        if name not in users:
            show_message(self, "修改失败", "用户不存在。", "error")
            return
        users[name] = hash_password(password)
        try:
            save_users(self.app.config, users)
        except OSError as error:
            show_message(self, "修改失败", str(error), "error")
            return
        self.app.toast.show("密码已修改（服务下次启动时生效）", "success")

    def _delete_user(self) -> None:
        name = self._selected_user()
        if not name:
            self.app.toast.show("请先选择一个用户", "warn")
            return
        if name == self.app.config.admin_user:
            self.app.toast.show("不能删除管理员", "warn")
            return
        if not ask_confirm(
            self,
            "删除用户",
            f"确定删除用户「{name}」？\n\n该用户的文件目录会保留在磁盘上，可手动清理。",
            confirm_text="删除",
            danger=True,
        ):
            return

        if self._server_running():
            def work():
                return self.app.manager.delete_user(name)

            def done(result):
                ok, message = result
                if ok:
                    self.app.toast.show("用户已删除", "success")
                    self.refresh()
                    self.app.request_storage_refresh()
                else:
                    self.app.toast.show(message, "error")

            self.app.run_async(work, done)
            return

        users = load_users(self.app.config)
        users.pop(name, None)
        try:
            save_users(self.app.config, users)
        except OSError as error:
            show_message(self, "删除失败", str(error), "error")
            return
        self.app.toast.show("用户已删除（服务下次启动时生效）", "success")
        self.refresh()
        self.app.request_storage_refresh()

    def refresh(self) -> None:
        users = load_users(self.app.config)
        sizes = getattr(self.app, "storage_text_by_user", {}) or {}
        signature = tuple((name, sizes.get(name, "")) for name in users) + (
            ("__admin__", self.app.config.admin_user),
        )
        if signature == self._signature:
            return
        self._signature = signature
        self.tree.delete(*self.tree.get_children())
        for name, _password in users.items():
            role = "管理员" if name == self.app.config.admin_user else "普通用户"
            self.tree.insert("", tk.END, values=(name, sizes.get(name, "统计中…"), role))
        self.count_label.configure(text=f"共 {len(users)} 个用户")
