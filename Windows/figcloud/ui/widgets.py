"""可复用的桌面端控件与对话框。"""

from __future__ import annotations

import tkinter as tk
from tkinter import ttk
from typing import Callable

from . import theme
from .theme import (
    ACCENT,
    ACCENT_2,
    ACCENT_DARK,
    ACCENT_DIM,
    BG,
    BORDER,
    BORDER_STRONG,
    CARD,
    DANGER,
    DANGER_DIM,
    DANGER_HOVER,
    INFO,
    INFO_DIM,
    SURFACE,
    SURFACE_2,
    SURFACE_3,
    TEXT,
    TEXT_2,
    TEXT_3,
    WARN,
    WARN_DIM,
    center_window,
    enable_dark_titlebar,
    mono_font,
    round_rect,
    ui_font,
)


def _parent_bg(parent: tk.Misc) -> str:
    for option in ("background", "bg"):
        try:
            value = parent.cget(option)
            if value:
                return str(value)
        except tk.TclError:
            continue
    return theme.BG


class RoundedButton(tk.Canvas):
    """自绘圆角按钮，避免 tk.Button 在深色主题下的方块感。"""

    KINDS = {
        "primary": (ACCENT, ACCENT_DARK, ACCENT_2, ACCENT_DARK, ACCENT),
        "secondary": (SURFACE_2, TEXT, SURFACE_3, TEXT, BORDER),
        "ghost": (None, TEXT_2, SURFACE_2, TEXT, None),
        "danger": (DANGER_DIM, DANGER, DANGER_HOVER, "#FFD5DC", "#4A1B26"),
        "warning": (WARN_DIM, WARN, "#4A3712", "#FFE4B0", "#5A4316"),
    }

    def __init__(
        self,
        parent: tk.Misc,
        text: str,
        command: Callable[[], None] | None = None,
        kind: str = "secondary",
        width: int | None = None,
        height: int = 38,
        radius: int = 8,
        font: tuple | None = None,
        background: str | None = None,
    ) -> None:
        self._parent_bg = background or _parent_bg(parent)
        self._font = font or ui_font(10, "bold")
        padding = 36
        measured = theme.measure(self._font, text) + padding
        self._width = max(width or 88, measured, 88)
        self._height = height
        self._radius = radius
        self._text = text
        self._command = command
        self._kind = kind if kind in self.KINDS else "secondary"
        self._enabled = True
        self._hover = False
        super().__init__(
            parent,
            width=self._width,
            height=self._height,
            bg=self._parent_bg,
            highlightthickness=0,
            bd=0,
            cursor="hand2",
            takefocus=1,
        )
        self.bind("<Enter>", self._on_enter, add="+")
        self.bind("<Leave>", self._on_leave, add="+")
        self.bind("<Configure>", self._on_configure, add="+")
        self.bind("<Button-1>", self._on_press, add="+")
        self.bind("<ButtonRelease-1>", self._on_release, add="+")
        self.bind("<Return>", lambda _e: self._invoke(), add="+")
        self.bind("<space>", lambda _e: self._invoke(), add="+")
        self._draw()

    def _colors(self) -> tuple[str, str, str]:
        fill, fg, hover_fill, hover_fg, border = self.KINDS[self._kind]
        base = fill or self._parent_bg
        hover = hover_fill or self._parent_bg
        if not self._enabled:
            return SURFACE, TEXT_3, SURFACE, TEXT_3
        if self._hover:
            return hover, hover_fg, border or hover, hover_fg
        return base, fg, border or base, fg

    def _on_configure(self, event) -> None:
        if event.width < 2 or event.height < 2:
            return
        if event.width != self._width or event.height != self._height:
            self._width = event.width
            self._height = event.height
            self._draw()

    def _draw(self) -> None:
        self.delete("all")
        fill, fg, border, _ = self._colors()
        radius = self._radius
        round_rect(
            self,
            1,
            1,
            self._width - 1,
            self._height - 1,
            radius,
            fill=fill,
            outline=border,
            width=1,
        )
        self.create_text(
            self._width / 2,
            self._height / 2,
            text=self._text,
            fill=fg,
            font=self._font,
            anchor="center",
        )

    def _on_enter(self, _event=None) -> None:
        self._hover = True
        self._draw()

    def _on_leave(self, _event=None) -> None:
        self._hover = False
        self._draw()

    def _on_press(self, _event=None) -> None:
        if not self._enabled:
            return
        fill, fg, _, _ = self._colors()
        self.itemconfigure(1, fill=fill)
        self.itemconfigure(2, fill=fg)

    def _on_release(self, event) -> None:
        if not self._enabled:
            return
        if 0 <= event.x <= self._width and 0 <= event.y <= self._height:
            self._invoke()
        self._draw()

    def _invoke(self) -> None:
        if self._enabled and self._command:
            self._command()

    def set_enabled(self, enabled: bool) -> None:
        self._enabled = bool(enabled)
        self.configure(cursor="hand2" if enabled else "arrow")
        self._draw()

    def set_text(self, text: str) -> None:
        self._text = text
        self._draw()

    def set_command(self, command: Callable[[], None] | None) -> None:
        self._command = command

    def set_kind(self, kind: str) -> None:
        self._kind = kind if kind in self.KINDS else "secondary"
        self._draw()

    def set_background(self, color: str) -> None:
        self._parent_bg = color
        self.configure(bg=color)
        self._draw()


class ThinProgress(tk.Canvas):
    def __init__(self, parent: tk.Misc, height: int = 8, background: str | None = None, color: str = ACCENT) -> None:
        super().__init__(
            parent,
            height=height,
            bg=background or _parent_bg(parent),
            highlightthickness=0,
            bd=0,
        )
        self._height = height
        self._color = color
        self._value = 0.0
        self.bind("<Configure>", lambda _e: self._draw(), add="+")

    def set(self, value: float, color: str | None = None) -> None:
        self._value = max(0.0, min(100.0, float(value)))
        if color:
            self._color = color
        self._draw()

    def _on_configure(self, event) -> None:
        if event.width < 2 or event.height < 2:
            return
        if event.width != self._width or event.height != self._height:
            self._width = event.width
            self._height = event.height
            self._draw()

    def _draw(self) -> None:
        self.delete("all")
        width = self.winfo_width()
        if width < 4:
            return
        height = self._height
        radius = height / 2
        round_rect(self, 0, 0, width, height, radius, fill=SURFACE_2, outline="")
        fill_width = max(0, int(width * self._value / 100))
        if fill_width > 1:
            round_rect(self, 0, 0, fill_width, height, radius, fill=self._color, outline="")


class Card(tk.Frame):
    def __init__(self, parent: tk.Misc, padding: int = 16, background: str = CARD) -> None:
        super().__init__(
            parent,
            bg=background,
            highlightbackground=BORDER,
            highlightthickness=1,
            bd=0,
        )
        self.inner = tk.Frame(self, bg=background)
        self.inner.pack(fill=tk.BOTH, expand=True, padx=padding, pady=padding)
        self._bg = background

    def set_active(self, active: bool) -> None:
        self.configure(highlightbackground=BORDER_STRONG if active else BORDER)


class StatCard(tk.Frame):
    def __init__(self, parent: tk.Misc, title: str, value: str = "-", color: str = ACCENT) -> None:
        super().__init__(
            parent,
            bg=CARD,
            highlightbackground=BORDER,
            highlightthickness=1,
            bd=0,
        )
        self._color = color
        tk.Label(
            self,
            text=title,
            font=ui_font(9),
            fg=TEXT_3,
            bg=CARD,
            anchor="w",
        ).pack(fill=tk.X, padx=14, pady=(12, 0))
        self.value_label = tk.Label(
            self,
            text=value,
            font=mono_font(18, "bold"),
            fg=color,
            bg=CARD,
            anchor="w",
        )
        self.value_label.pack(fill=tk.X, padx=14, pady=(2, 12))

    def set_value(self, value: str, color: str | None = None) -> None:
        self.value_label.configure(text=str(value), fg=color or self._color)


class ToastHost:
    def __init__(self, root: tk.Misc) -> None:
        self.root = root
        self.frame: tk.Frame | None = None
        self.label: tk.Label | None = None
        self._after_id: str | None = None
        try:
            root.bind("<Destroy>", self._on_destroy, add="+")
        except tk.TclError:
            pass

    def _on_destroy(self, event) -> None:
        if event.widget is not self.root:
            return
        if self._after_id:
            try:
                self.root.after_cancel(self._after_id)
            except tk.TclError:
                pass
            self._after_id = None

    def show(self, message: str, kind: str = "info", duration: int = 2800) -> None:
        colors = {
            "info": (CARD, INFO, INFO_DIM),
            "success": (CARD, ACCENT, ACCENT_DIM),
            "warn": (CARD, WARN, WARN_DIM),
            "error": (CARD, DANGER, DANGER_DIM),
        }
        background, accent, _ = colors.get(kind, colors["info"])
        if self.frame is None:
            self.frame = tk.Frame(
                self.root,
                bg=background,
                highlightbackground=accent,
                highlightthickness=1,
                bd=0,
            )
            self.label = tk.Label(
                self.frame,
                text="",
                font=ui_font(9),
                fg=TEXT,
                bg=background,
                padx=16,
                pady=10,
                wraplength=360,
                justify="left",
            )
            self.label.pack()
        else:
            self.frame.configure(bg=background, highlightbackground=accent)
            assert self.label is not None
            self.label.configure(bg=background)
        assert self.label is not None
        self.label.configure(text=message)
        self.frame.place(relx=1.0, rely=1.0, anchor="se", x=-22, y=-22)
        self.frame.lift()
        if self._after_id:
            try:
                self.root.after_cancel(self._after_id)
            except tk.TclError:
                pass
        self._after_id = self.root.after(duration, self._hide)

    def _hide(self) -> None:
        self._after_id = None
        try:
            if self.frame is not None and self.frame.winfo_exists():
                self.frame.place_forget()
        except tk.TclError:
            pass


class ModalDialog(tk.Toplevel):
    def __init__(
        self,
        parent: tk.Misc,
        title: str,
        width: int = 440,
        height: int = 240,
        resizable: bool = False,
    ) -> None:
        super().__init__(parent)
        self.withdraw()
        self.title(title)
        self.configure(bg=BG)
        self.resizable(resizable, resizable)
        theme.apply_window_icon(self)
        self.transient(parent.winfo_toplevel())
        self.result = None
        self._parent = parent
        self._width = width
        self._height = height

        self.body = tk.Frame(self, bg=BG)
        self.body.pack(fill=tk.BOTH, expand=True, padx=24, pady=(22, 12))
        self.footer = tk.Frame(self, bg=BG)
        self.footer.pack(fill=tk.X, padx=24, pady=(0, 20))

        self.bind("<Escape>", lambda _e: self.close())
        self.protocol("WM_DELETE_WINDOW", self.close)

    def add_heading(self, text: str) -> tk.Label:
        label = tk.Label(
            self.body,
            text=text,
            font=ui_font(13, "bold"),
            fg=TEXT,
            bg=BG,
            anchor="w",
            justify="left",
            wraplength=self._width - 48,
        )
        label.pack(fill=tk.X, pady=(0, 8))
        return label

    def add_text(self, text: str, color: str = TEXT_2) -> tk.Label:
        label = tk.Label(
            self.body,
            text=text,
            font=ui_font(9),
            fg=color,
            bg=BG,
            anchor="w",
            justify="left",
            wraplength=self._width - 48,
        )
        label.pack(fill=tk.X, pady=(0, 10))
        return label

    def add_entry(self, value: str = "", show: str | None = None) -> tk.Entry:
        entry = tk.Entry(
            self.body,
            bg=SURFACE_2,
            fg=TEXT,
            insertbackground=ACCENT,
            relief="flat",
            bd=0,
            highlightthickness=1,
            highlightbackground=BORDER,
            highlightcolor=ACCENT,
            font=mono_font(11),
            show=show,
        )
        entry.insert(0, value)
        entry.pack(fill=tk.X, ipady=7, pady=(0, 6))
        return entry

    def add_error_label(self) -> tk.Label:
        label = tk.Label(
            self.body,
            text="",
            font=ui_font(9),
            fg=DANGER,
            bg=BG,
            anchor="w",
            justify="left",
            wraplength=self._width - 48,
        )
        label.pack(fill=tk.X, pady=(2, 6))
        return label

    def add_button(self, text: str, command: Callable[[], None], kind: str = "secondary", width: int | None = None) -> RoundedButton:
        button = RoundedButton(
            self.footer,
            text,
            command,
            kind=kind,
            width=width or max(92, theme.measure(ui_font(10, "bold"), text) + 32),
            height=36,
            background=BG,
        )
        button.pack(side=tk.RIGHT, padx=(8, 0))
        return button

    def close(self, result=None) -> None:
        self.result = result
        try:
            self.grab_release()
        except tk.TclError:
            pass
        self.destroy()

    def show(self, focus: tk.Widget | None = None):
        self.update_idletasks()
        center_window(self, self._width, self._height, self._parent)
        enable_dark_titlebar(self)
        self.deiconify()
        self.grab_set()
        if focus is not None:
            focus.focus_set()
        self.wait_window()
        return self.result


def ask_confirm(
    parent: tk.Misc,
    title: str,
    message: str,
    confirm_text: str = "确定",
    danger: bool = False,
    cancel_text: str = "取消",
) -> bool:
    dialog = ModalDialog(parent, title, width=460, height=230)
    dialog.add_heading(title)
    dialog.add_text(message)

    def confirm() -> None:
        dialog.close(True)

    def cancel() -> None:
        dialog.close(False)

    dialog.add_button(cancel_text, cancel, "secondary")
    ok = dialog.add_button(confirm_text, confirm, "danger" if danger else "primary")
    dialog.bind("<Return>", lambda _e: confirm())
    return bool(dialog.show(focus=ok))


def ask_text(
    parent: tk.Misc,
    title: str,
    message: str,
    initial: str = "",
    password: bool = False,
    confirm_text: str = "确定",
    validate: Callable[[str], str | None] | None = None,
) -> str | None:
    dialog = ModalDialog(parent, title, width=460, height=260)
    dialog.add_heading(title)
    dialog.add_text(message)
    entry = dialog.add_entry(initial, show="•" if password else None)
    error = dialog.add_error_label()

    def submit() -> None:
        value = entry.get().strip()
        if not value:
            error.configure(text="请输入内容")
            entry.focus_set()
            return
        if validate:
            reason = validate(value)
            if reason:
                error.configure(text=reason)
                entry.focus_set()
                return
        dialog.close(value)

    def cancel() -> None:
        dialog.close(None)

    dialog.add_button("取消", cancel, "secondary")
    ok = dialog.add_button(confirm_text, submit, "primary")
    entry.bind("<Return>", lambda _e: submit())
    dialog.bind("<Return>", lambda _e: submit())
    dialog.show(focus=entry)
    return dialog.result


def show_message(parent: tk.Misc, title: str, message: str, kind: str = "info") -> None:
    dialog = ModalDialog(parent, title, width=460, height=240)
    dialog.add_heading(title)
    dialog.add_text(message, color=ACCENT if kind == "success" else (WARN if kind == "warn" else (DANGER if kind == "error" else TEXT_2)))
    ok = dialog.add_button("知道了", lambda: dialog.close(True), "primary")
    dialog.bind("<Return>", lambda _e: dialog.close(True))
    dialog.show(focus=ok)


def ask_choice(
    parent: tk.Misc,
    title: str,
    message: str,
    options: list[tuple[str, object, str]],
    cancel_text: str = "取消",
) -> object | None:
    """options: [(按钮文字, 返回值, 按钮类型)]"""
    dialog = ModalDialog(parent, title, width=500, height=270)
    dialog.add_heading(title)
    dialog.add_text(message)

    def cancel() -> None:
        dialog.close(None)

    dialog.add_button(cancel_text, cancel, "secondary")
    buttons = []
    for text, value, kind in reversed(options):
        button = dialog.add_button(text, lambda v=value: dialog.close(v), kind)
        buttons.append(button)
    dialog.bind("<Escape>", lambda _e: cancel())
    dialog.show(focus=buttons[-1] if buttons else None)
    return dialog.result


def make_entry(
    parent: tk.Misc,
    value: str = "",
    show: str | None = None,
    width: int = 30,
    font: tuple | None = None,
) -> tk.Entry:
    entry = tk.Entry(
        parent,
        bg=SURFACE_2,
        fg=TEXT,
        insertbackground=ACCENT,
        relief="flat",
        bd=0,
        highlightthickness=1,
        highlightbackground=BORDER,
        highlightcolor=ACCENT,
        font=font or mono_font(10),
        width=width,
        show=show,
    )
    entry.insert(0, value)
    return entry


def section_title(parent: tk.Misc, text: str, color: str = ACCENT, background: str | None = None) -> tk.Label:
    label = tk.Label(
        parent,
        text=text,
        font=ui_font(10, "bold"),
        fg=color,
        bg=background or _parent_bg(parent),
        anchor="w",
    )
    return label
