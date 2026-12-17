"""统一的桌面端配色、字体与控件样式。"""

from __future__ import annotations

import ctypes
import sys
import tkinter as tk
from tkinter import ttk
from tkinter import font as tkfont

BG = "#080C13"
BG_DEEP = "#060910"
SURFACE = "#0F1724"
SURFACE_2 = "#152033"
SURFACE_3 = "#1B2940"
CARD = "#0C1420"
CARD_HOVER = "#111B2B"
BORDER = "#1D2A3D"
BORDER_STRONG = "#2A3B52"
TEXT = "#E6EDF6"
TEXT_2 = "#94A3B8"
TEXT_3 = "#64748B"
ACCENT = "#00E58A"
ACCENT_2 = "#3CF2A8"
ACCENT_DARK = "#04120C"
ACCENT_DIM = "#113326"
DANGER = "#F1556C"
DANGER_DIM = "#321520"
DANGER_HOVER = "#44202C"
WARN = "#F5A524"
WARN_DIM = "#33260D"
INFO = "#38BDF8"
INFO_DIM = "#0E2A38"
PURPLE = "#B18CFF"

FONT_UI = "Microsoft YaHei UI"
FONT_MONO = "Cascadia Mono"


def ui_font(size: int = 10, weight: str = "normal") -> tuple[str, int, str]:
    return (FONT_UI, size, weight)


def mono_font(size: int = 10, weight: str = "normal") -> tuple[str, int, str]:
    return (FONT_MONO, size, weight)


def bind_hover(
    widget: tk.Widget,
    normal_bg: str,
    hover_bg: str,
    normal_fg: str | None = None,
    hover_fg: str | None = None,
) -> None:
    def enter(_event=None):
        widget.configure(bg=hover_bg)
        if hover_fg:
            widget.configure(fg=hover_fg)

    def leave(_event=None):
        widget.configure(bg=normal_bg)
        if normal_fg:
            widget.configure(fg=normal_fg)

    widget.bind("<Enter>", enter, add="+")
    widget.bind("<Leave>", leave, add="+")


def round_rect(canvas: tk.Canvas, x1: float, y1: float, x2: float, y2: float, radius: float, **kwargs):
    radius = max(0, min(radius, (x2 - x1) / 2, (y2 - y1) / 2))
    points = [
        x1 + radius, y1,
        x2 - radius, y1,
        x2, y1,
        x2, y1 + radius,
        x2, y2 - radius,
        x2, y2,
        x2 - radius, y2,
        x1 + radius, y2,
        x1, y2,
        x1, y2 - radius,
        x1, y1 + radius,
        x1, y1,
    ]
    return canvas.create_polygon(points, smooth=True, splinesteps=32, **kwargs)


def center_window(window: tk.Misc, width: int, height: int, parent: tk.Misc | None = None) -> None:
    window.update_idletasks()
    if parent is not None:
        try:
            px = parent.winfo_rootx()
            py = parent.winfo_rooty()
            pw = parent.winfo_width()
            ph = parent.winfo_height()
            x = px + max(0, (pw - width) // 2)
            y = py + max(0, (ph - height) // 2)
        except tk.TclError:
            x = (window.winfo_screenwidth() - width) // 2
            y = (window.winfo_screenheight() - height) // 2
    else:
        x = (window.winfo_screenwidth() - width) // 2
        y = (window.winfo_screenheight() - height) // 2
    window.geometry(f"{width}x{height}+{max(0, x)}+{max(0, y)}")


def apply_window_icon(window: tk.Misc) -> None:
    if sys.platform != "win32":
        return
    try:
        from ..paths import icon_path

        icon = icon_path()
        if icon:
            window.iconbitmap(default=str(icon))
    except Exception:
        pass


def enable_dark_titlebar(window: tk.Misc) -> None:
    if sys.platform != "win32":
        return
    try:
        window.update_idletasks()
        hwnd = ctypes.windll.user32.GetParent(window.winfo_id())
        value = ctypes.c_int(1)
        for attribute in (20, 19):
            result = ctypes.windll.dwmapi.DwmSetWindowAttribute(
                hwnd, attribute, ctypes.byref(value), ctypes.sizeof(value)
            )
            if result == 0:
                break
    except Exception:
        pass


def apply_theme(root: tk.Misc) -> ttk.Style:
    style = ttk.Style(root)
    try:
        style.theme_use("clam")
    except tk.TclError:
        pass

    style.configure(".", background=BG, foreground=TEXT, font=ui_font(10))
    style.configure("TFrame", background=BG)
    style.configure("TLabel", background=BG, foreground=TEXT, font=ui_font(10))
    style.configure("Muted.TLabel", background=BG, foreground=TEXT_2, font=ui_font(9))
    style.configure("Dim.TLabel", background=BG, foreground=TEXT_3, font=ui_font(9))

    style.configure("TNotebook", background=BG, borderwidth=0, tabmargins=(12, 8, 12, 0))
    style.configure(
        "TNotebook.Tab",
        background=SURFACE,
        foreground=TEXT_2,
        padding=(18, 9),
        font=ui_font(10),
        borderwidth=0,
    )
    style.map(
        "TNotebook.Tab",
        background=[("selected", CARD), ("active", SURFACE_2)],
        foreground=[("selected", ACCENT), ("active", TEXT)],
    )

    style.configure(
        "Cyber.Treeview",
        background=CARD,
        fieldbackground=CARD,
        foreground=TEXT,
        borderwidth=0,
        relief="flat",
        font=ui_font(10),
        rowheight=36,
    )
    style.map(
        "Cyber.Treeview",
        background=[("selected", ACCENT_DIM)],
        foreground=[("selected", ACCENT_2)],
    )
    style.configure(
        "Cyber.Treeview.Heading",
        background=SURFACE,
        foreground=TEXT_3,
        font=ui_font(9, "bold"),
        borderwidth=0,
        relief="flat",
        padding=(12, 8),
    )
    style.map("Cyber.Treeview.Heading", background=[("active", SURFACE_2)])

    style.configure(
        "Cyber.Vertical.TScrollbar",
        background=SURFACE_3,
        troughcolor=BG,
        bordercolor=BG,
        arrowcolor=TEXT_3,
        darkcolor=SURFACE_3,
        lightcolor=SURFACE_3,
        gripcount=0,
        width=10,
    )
    style.map("Cyber.Vertical.TScrollbar", background=[("active", BORDER_STRONG)])
    style.configure(
        "Cyber.Horizontal.TScrollbar",
        background=SURFACE_3,
        troughcolor=BG,
        bordercolor=BG,
        arrowcolor=TEXT_3,
        darkcolor=SURFACE_3,
        lightcolor=SURFACE_3,
        gripcount=0,
        width=10,
    )

    style.configure(
        "Cyber.TCheckbutton",
        background=BG,
        foreground=TEXT_2,
        focuscolor=BG,
        font=ui_font(10),
    )
    style.map(
        "Cyber.TCheckbutton",
        background=[("active", BG)],
        foreground=[("active", TEXT)],
        indicatorcolor=[("selected", ACCENT), ("!selected", SURFACE_2)],
    )
    style.configure(
        "Card.TCheckbutton",
        background=CARD,
        foreground=TEXT_2,
        focuscolor=CARD,
        font=ui_font(9),
        indicatorbackground=SURFACE_2,
        indicatorforeground=TEXT_3,
        upperbordercolor=BORDER,
        lowerbordercolor=BORDER,
    )
    style.map(
        "Card.TCheckbutton",
        background=[("active", CARD)],
        foreground=[("active", TEXT)],
        indicatorbackground=[("selected", ACCENT), ("!selected", SURFACE_2)],
        indicatorforeground=[("selected", ACCENT_DARK), ("!selected", TEXT_2)],
        indicatorcolor=[("selected", ACCENT), ("!selected", SURFACE_2)],
    )

    return style


def ui_scale(window: tk.Misc) -> float:
    """以 96 DPI 为 1.0 返回界面缩放倍数。"""
    try:
        scaling = float(window.tk.call("tk", "scaling"))
    except (tk.TclError, ValueError):
        return 1.0
    return max(1.0, scaling / (96.0 / 72.0))


def measure(font_spec: tuple, text: str) -> int:
    try:
        return tkfont.Font(font=font_spec).measure(text)
    except tk.TclError:
        return max(20, len(text) * 10)
