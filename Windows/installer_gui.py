#!/usr/bin/env python3
# ═══════════════════════════════════════════════════════
# ☁️ FIG 云盘 V6A — Windows 安装向导
# tkinter GUI · 一键安装 · 零学习成本
# ═══════════════════════════════════════════════════════
import tkinter as tk
from tkinter import ttk, messagebox, filedialog
import os, sys, json, shutil, subprocess, socket, threading, time
from pathlib import Path

# ── 高 DPI 适配（必须在创建 Tk 之前调用）──
if sys.platform == 'win32':
    try:
        import ctypes
        # 优先使用 Per-Monitor DPI Awareness（Win10 1703+）
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass

APP_NAME = "FIG 云盘 V6A"
VERSION = "1.0.0"
# 打包后 __file__ 指向 exe 临时目录，资源在同一目录
if getattr(sys, 'frozen', False):
    APP_DIR = Path(sys._MEIPASS) if hasattr(sys, '_MEIPASS') else Path(os.path.dirname(sys.executable))
else:
    APP_DIR = Path(__file__).parent
SOURCE_EXE = APP_DIR / "FIG云盘V6A.exe"   # 主程序（已编译好）
# 开发模式下 exe 在 dist/ 里
if not getattr(sys, 'frozen', False) and not SOURCE_EXE.exists():
    SOURCE_EXE = APP_DIR / "dist" / "FIG云盘V6A.exe"
SOURCE_JS  = APP_DIR / "server.js"         # 服务端
DEFAULT_INSTALL_DIR = Path(os.environ.get("ProgramFiles", "C:\\Program Files")) / "FIG云盘"
DEFAULT_DATA_DIR = Path(os.environ.get("USERPROFILE", os.path.expanduser("~"))) / "clouddrive-data"

# ── Cyber 配色 ──
CYBER = {
    "bg0":       "#07080c",
    "bg1":       "#0c0d15",
    "bg2":       "#11131f",
    "card":      "#0c0e18",
    "card2":     "#101220",
    "green":     "#00ff88",
    "green2":    "#33ff9f",
    "greendim":  "#0a2a1a",
    "cyan":      "#00e5ff",
    "purple":    "#b362ff",
    "red":       "#ff4466",
    "amber":     "#ffaa00",
    "text":      "#dde4ec",
    "text2":     "#8899aa",
    "text3":     "#556677",
    "border":    "#1a2a1a",
    "bdr2":      "#1a3020",
}

# ── 检测 Node.js ──
def detect_node():
    """返回 (已安装, node路径)"""
    for cmd in ["node.exe", "node"]:
        for p in os.environ.get("PATH", "").split(os.pathsep):
            if not p: continue
            candidate = os.path.join(p, cmd)
            if os.path.isfile(candidate):
                try:
                    r = subprocess.run([candidate, "--version"], capture_output=True, timeout=5, text=True)
                    if r.returncode == 0:
                        return True, candidate, r.stdout.strip()
                except:
                    continue
    # 常见路径
    for p in [r"C:\Program Files\nodejs\node.exe", r"C:\Program Files (x86)\nodejs\node.exe"]:
        if os.path.isfile(p):
            try:
                r = subprocess.run([p, "--version"], capture_output=True, timeout=5, text=True)
                if r.returncode == 0:
                    return True, p, r.stdout.strip()
            except:
                continue
    # 回退试
    try:
        r = subprocess.run(["node", "--version"], capture_output=True, timeout=5, text=True)
        if r.returncode == 0:
            return True, "node", r.stdout.strip()
    except:
        pass
    return False, None, None


def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except:
        return "127.0.0.1"


# ═══════════════════════════════════════════════════════
# 安装向导 GUI
# ═══════════════════════════════════════════════════════
class InstallerWizard:
    def __init__(self):
        self.root = tk.Tk()
        self.root.title(f"{APP_NAME} 安装向导")
        # 默认尺寸，但不超过屏幕工作区（减去任务栏 ~80px）
        w, h = 760, 760
        sw, sh = self.root.winfo_screenwidth(), self.root.winfo_screenheight()
        max_h = sh - 80
        if h > max_h: h = max_h
        if w > sw - 40: w = sw - 40
        self.root.geometry(f"{w}x{h}+{max(0,(sw-w)//2)}+{max(0,(sh-h)//2)}")
        self.root.minsize(680, 640)
        self.root.configure(bg=CYBER["bg0"])
        self.root.resizable(True, True)

        # 样式
        style = ttk.Style()
        style.theme_use('clam')
        style.configure('.', background=CYBER["bg0"], foreground=CYBER["text"])
        style.configure('TFrame', background=CYBER["bg0"])
        style.configure('TLabel', background=CYBER["bg0"], foreground=CYBER["text"])
        style.configure('TButton', background=CYBER["bg2"], foreground=CYBER["text"])

        # ── 状态数据 ──
        self.node_ok = False
        self.node_path = ""
        self.node_ver = ""
        self.install_dir = DEFAULT_INSTALL_DIR
        self.data_dir = DEFAULT_DATA_DIR
        self.port = 8080
        self.admin_user = "admin"
        self.admin_pass = ""
        self.create_desktop = tk.BooleanVar(value=True)
        self.create_startmenu = tk.BooleanVar(value=True)
        self.auto_start = tk.BooleanVar(value=False)
        self.current_step = 0
        self.step_frames = []
        self.installing = False

        self._build_header()
        self._build_body()
        self._build_footer()
        self._show_step(0)

        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

    def _build_header(self):
        hdr = tk.Frame(self.root, bg=CYBER["bg1"], height=72)
        hdr.pack(fill=tk.X, side=tk.TOP)
        hdr.pack_propagate(False)

        inner = tk.Frame(hdr, bg=CYBER["bg1"])
        inner.pack(fill=tk.BOTH, expand=True, padx=28, pady=12)

        tk.Label(inner, text="⬡", font=('Consolas', 22, 'bold'),
                 fg=CYBER["green"], bg=CYBER["bg1"]).pack(side=tk.LEFT, padx=(0, 10))
        tk.Label(inner, text=APP_NAME, font=('Consolas', 16, 'bold'),
                 fg=CYBER["green"], bg=CYBER["bg1"]).pack(side=tk.LEFT)
        tk.Label(inner, text="安装向导", font=('Microsoft YaHei UI', 10),
                 fg=CYBER["text2"], bg=CYBER["bg1"]).pack(side=tk.LEFT, padx=10)
        tk.Label(inner, text=f"v{VERSION}", font=('Consolas', 9),
                 fg=CYBER["text3"], bg=CYBER["bg1"]).pack(side=tk.LEFT)

    def _build_body(self):
        self.body = tk.Frame(self.root, bg=CYBER["bg0"])
        self.body.pack(fill=tk.BOTH, expand=True, padx=28, pady=(16, 0))

        # ── 步骤指示器 ──
        self.step_bar = tk.Frame(self.body, bg=CYBER["bg0"])
        self.step_bar.pack(fill=tk.X, pady=(0, 12))

        steps = ["环境检测", "安装配置", "帐号设置", "开始安装"]
        self.step_labels = []
        for i, label in enumerate(steps):
            f = tk.Frame(self.step_bar, bg=CYBER["bg0"])
            f.pack(side=tk.LEFT, fill=tk.X, expand=True)
            num = tk.Label(f, text=str(i+1), font=('Consolas', 11, 'bold'),
                           width=3, height=1, anchor=tk.CENTER,
                           fg=CYBER["text3"], bg=CYBER["bg2"],
                           highlightbackground=CYBER["border"], highlightthickness=1)
            num.pack(pady=(0, 2))
            lbl = tk.Label(f, text=label, font=('Microsoft YaHei UI', 9),
                           fg=CYBER["text3"], bg=CYBER["bg0"])
            lbl.pack()
            self.step_labels.append((num, lbl))

        # 步骤间连线
        for i in range(3):
            line = tk.Frame(self.step_bar, bg=CYBER["bg0"], width=30)
            line.pack(side=tk.LEFT, fill=tk.X, expand=True)
            tk.Frame(line, bg=CYBER["border"], height=1).pack(side=tk.TOP, pady=17)

        # ── 分隔线 ──
        tk.Frame(self.body, bg=CYBER["border"], height=1).pack(fill=tk.X, pady=(0, 8))

        # ── 步骤内容区 ──
        self.step_area = tk.Frame(self.body, bg=CYBER["bg0"])
        self.step_area.pack(fill=tk.BOTH, expand=True)

        self._build_step1(self.step_area)
        self._build_step2(self.step_area)
        self._build_step3(self.step_area)
        self._build_step4(self.step_area)

    def _build_step1(self, parent):
        """步骤1：环境检测"""
        f = tk.Frame(parent, bg=CYBER["bg0"])

        title = tk.Label(f, text="🔍 检测您的系统环境", font=('Microsoft YaHei UI', 13, 'bold'),
                         fg=CYBER["text"], bg=CYBER["bg0"])
        title.pack(anchor=tk.W, pady=(0, 8))

        # Node.js 检测区
        card = tk.Frame(f, bg=CYBER["card"], padx=20, pady=10,
                        highlightbackground=CYBER["border"], highlightthickness=1)
        card.pack(fill=tk.X)

        tk.Label(card, text="Node.js 运行环境", font=('Microsoft YaHei UI', 11, 'bold'),
                 fg=CYBER["text"], bg=CYBER["card"]).pack(anchor=tk.W)

        self.node_status = tk.Label(card, text="⏳ 正在检测...", font=('Consolas', 10),
                                     fg=CYBER["amber"], bg=CYBER["card"])
        self.node_status.pack(anchor=tk.W, pady=(4, 0))

        self.node_detail = tk.Label(card, text="", font=('Microsoft YaHei UI', 9),
                                     fg=CYBER["text3"], bg=CYBER["card"])
        self.node_detail.pack(anchor=tk.W)

        # 系统信息
        info_card = tk.Frame(f, bg=CYBER["card"], padx=20, pady=10,
                             highlightbackground=CYBER["border"], highlightthickness=1)
        info_card.pack(fill=tk.X, pady=(8, 0))

        tk.Label(info_card, text="系统信息", font=('Microsoft YaHei UI', 11, 'bold'),
                 fg=CYBER["text"], bg=CYBER["card"]).pack(anchor=tk.W)

        info_text = f"  操作系统:  {os.environ.get('OS','Windows')}\n  计算机名:  {os.environ.get('COMPUTERNAME','-')}\n  当前用户:  {os.environ.get('USERNAME','-')}\n  Python:    {sys.version.split()[0]}"
        tk.Label(info_card, text=info_text, font=('Consolas', 9),
                 fg=CYBER["text3"], bg=CYBER["card"], justify=tk.LEFT).pack(anchor=tk.W, pady=(4, 0))

        # 延迟检测
        f.after(200, self._detect_env)
        self.step_frames.append(f)

    def _detect_env(self):
        ok, np, nv = detect_node()
        self.node_ok = ok
        if ok:
            self.node_path = np
            self.node_ver = nv
            self.node_status.config(text=f"✅ Node.js 已安装 ({nv})", fg=CYBER["green"])
            self.node_detail.config(text=f"路径: {np}")
        else:
            self.node_status.config(text="❌ 未检测到 Node.js", fg=CYBER["red"])
            self.node_detail.config(text="请先安装 Node.js 16+ → https://nodejs.org")

    def _build_step2(self, parent):
        """步骤2：安装路径 & 端口配置"""
        f = tk.Frame(parent, bg=CYBER["bg0"])

        title = tk.Label(f, text="⚙ 安装配置", font=('Microsoft YaHei UI', 13, 'bold'),
                         fg=CYBER["text"], bg=CYBER["bg0"])
        title.pack(anchor=tk.W, pady=(0, 8))

        # 安装目录
        card = tk.Frame(f, bg=CYBER["card"], padx=20, pady=10,
                        highlightbackground=CYBER["border"], highlightthickness=1)
        card.pack(fill=tk.X)

        self._add_field(card, "安装目录", str(DEFAULT_INSTALL_DIR), "install_dir",
                        "选择 FIG 云盘程序的安装位置", True)
        self._add_field(card, "数据目录", str(DEFAULT_DATA_DIR), "data_dir",
                        "用户文件存储位置（建议选空间大的盘）", True)
        self._add_field(card, "服务端口", str(self.port), "port",
                        "HTTP 服务端口（默认 8080）", False)

        # 快捷方式选项
        opt_card = tk.Frame(f, bg=CYBER["card"], padx=20, pady=10,
                            highlightbackground=CYBER["border"], highlightthickness=1)
        opt_card.pack(fill=tk.X, pady=(8, 0))

        tk.Label(opt_card, text="快捷方式", font=('Microsoft YaHei UI', 11, 'bold'),
                 fg=CYBER["text"], bg=CYBER["card"]).pack(anchor=tk.W)

        cb_style = {"bg": CYBER["card"], "fg": CYBER["text2"], "selectcolor": CYBER["bg2"],
                    "activebackground": CYBER["card"], "activeforeground": CYBER["green"],
                    "font": ('Microsoft YaHei UI', 10), "anchor": tk.W}

        tk.Checkbutton(opt_card, text="创建桌面快捷方式", variable=self.create_desktop,
                       **cb_style).pack(anchor=tk.W, pady=(8, 2))
        tk.Checkbutton(opt_card, text="添加到开始菜单", variable=self.create_startmenu,
                       **cb_style).pack(anchor=tk.W, pady=2)
        tk.Checkbutton(opt_card, text="开机自动启动", variable=self.auto_start,
                       **cb_style).pack(anchor=tk.W, pady=2)

        self.step_frames.append(f)

    def _add_field(self, parent, label, default, key, hint, is_dir):
        """添加配置项：标签 + 输入框 + （浏览按钮）"""
        row = tk.Frame(parent, bg=CYBER["card"])
        row.pack(fill=tk.X, pady=(0, 8))

        tk.Label(row, text=label, font=('Microsoft YaHei UI', 10),
                 fg=CYBER["text2"], bg=CYBER["card"], width=10, anchor=tk.W).pack(side=tk.LEFT)

        entry = tk.Entry(row, font=('Consolas', 10),
                         bg=CYBER["bg2"], fg=CYBER["text"], insertbackground=CYBER["green"],
                         relief=tk.FLAT, highlightbackground=CYBER["border"], highlightthickness=1)
        entry.insert(0, default)
        entry.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=(0, 6), ipady=4)

        if is_dir:
            btn = tk.Button(row, text="浏览", font=('Microsoft YaHei UI', 9),
                           bg=CYBER["bg2"], fg=CYBER["text2"], relief=tk.FLAT,
                           padx=10, cursor="hand2",
                           command=lambda e=entry: self._browse_dir(e))
            btn.pack(side=tk.RIGHT)

        # 提示
        if hint:
            tk.Label(parent, text=f"  {hint}", font=('Microsoft YaHei UI', 8),
                     fg=CYBER["text3"], bg=CYBER["card"]).pack(anchor=tk.W, pady=(0, 2))

        setattr(self, f"field_{key}", entry)

    def _browse_dir(self, entry):
        d = filedialog.askdirectory(title="选择目录")
        if d:
            entry.delete(0, tk.END)
            entry.insert(0, d)

    def _build_step3(self, parent):
        """步骤3：管理员帐户设置"""
        f = tk.Frame(parent, bg=CYBER["bg0"])

        title = tk.Label(f, text="👤 管理员帐户", font=('Microsoft YaHei UI', 13, 'bold'),
                         fg=CYBER["text"], bg=CYBER["bg0"])
        title.pack(anchor=tk.W, pady=(0, 6))

        tk.Label(f, text="设置管理员帐户以管理云盘服务器",
                 font=('Microsoft YaHei UI', 9),
                 fg=CYBER["text3"], bg=CYBER["bg0"]).pack(anchor=tk.W, pady=(0, 8))

        card = tk.Frame(f, bg=CYBER["card"], padx=20, pady=20,
                        highlightbackground=CYBER["border"], highlightthickness=1)
        card.pack(fill=tk.X)

        # 用户名
        tk.Label(card, text="用户名", font=('Microsoft YaHei UI', 10),
                 fg=CYBER["text2"], bg=CYBER["card"]).pack(anchor=tk.W)
        self.admin_user_entry = tk.Entry(card, font=('Consolas', 12),
                                         bg=CYBER["bg2"], fg=CYBER["text"],
                                         insertbackground=CYBER["green"],
                                         relief=tk.FLAT,
                                         highlightbackground=CYBER["border"],
                                         highlightthickness=1)
        self.admin_user_entry.insert(0, self.admin_user)
        self.admin_user_entry.pack(fill=tk.X, pady=(4, 14), ipady=6)

        # 密码
        tk.Label(card, text="密码", font=('Microsoft YaHei UI', 10),
                 fg=CYBER["text2"], bg=CYBER["card"]).pack(anchor=tk.W)
        self.admin_pass_entry = tk.Entry(card, font=('Consolas', 12),
                                         bg=CYBER["bg2"], fg=CYBER["text"],
                                         insertbackground=CYBER["green"],
                                         relief=tk.FLAT,
                                         highlightbackground=CYBER["border"],
                                         highlightthickness=1,
                                         show="•")
        self.admin_pass_entry.pack(fill=tk.X, pady=(4, 14), ipady=6)

        # 确认密码
        tk.Label(card, text="确认密码", font=('Microsoft YaHei UI', 10),
                 fg=CYBER["text2"], bg=CYBER["card"]).pack(anchor=tk.W)
        self.admin_pass2_entry = tk.Entry(card, font=('Consolas', 12),
                                          bg=CYBER["bg2"], fg=CYBER["text"],
                                          insertbackground=CYBER["green"],
                                          relief=tk.FLAT,
                                          highlightbackground=CYBER["border"],
                                          highlightthickness=1,
                                          show="•")
        self.admin_pass2_entry.pack(fill=tk.X, pady=(4, 0), ipady=6)

        self.step_frames.append(f)

    def _build_step4(self, parent):
        """步骤4：安装进度"""
        f = tk.Frame(parent, bg=CYBER["bg0"])

        title = tk.Label(f, text="🚀 开始安装", font=('Microsoft YaHei UI', 13, 'bold'),
                         fg=CYBER["text"], bg=CYBER["bg0"])
        title.pack(anchor=tk.W, pady=(0, 6))

        tk.Label(f, text="确认以下配置后，点击「开始安装」", font=('Microsoft YaHei UI', 9),
                 fg=CYBER["text3"], bg=CYBER["bg0"]).pack(anchor=tk.W, pady=(0, 8))

        # 安装摘要
        self.summary_card = tk.Frame(f, bg=CYBER["card"], padx=20, pady=10,
                                      highlightbackground=CYBER["border"], highlightthickness=1)
        self.summary_card.pack(fill=tk.X)

        self.summary_text = tk.Label(self.summary_card, text="", font=('Consolas', 10),
                                      fg=CYBER["text2"], bg=CYBER["card"], justify=tk.LEFT)
        self.summary_text.pack(anchor=tk.W)

        # 进度条
        self.progress_frame = tk.Frame(f, bg=CYBER["bg0"])
        self.progress_frame.pack(fill=tk.X, pady=(16, 0))

        self.progress_bar = tk.Frame(self.progress_frame, bg=CYBER["border"], height=4)
        self.progress_bar.pack(fill=tk.X)
        self.progress_fill = tk.Frame(self.progress_bar, bg=CYBER["green"], height=4, width=0)
        self.progress_fill.place(x=0, y=0, height=4)

        self.progress_label = tk.Label(self.progress_frame, text="", font=('Microsoft YaHei UI', 9),
                                        fg=CYBER["text3"], bg=CYBER["bg0"])
        self.progress_label.pack(anchor=tk.W, pady=(4, 0))

        # 完成状态
        self.done_frame = tk.Frame(f, bg=CYBER["bg0"])

        self.step_frames.append(f)

    def _build_footer(self):
        ft = tk.Frame(self.root, bg=CYBER["bg1"], height=54)
        ft.pack(fill=tk.X, side=tk.BOTTOM)
        ft.pack_propagate(False)

        inner = tk.Frame(ft, bg=CYBER["bg1"])
        inner.pack(side=tk.RIGHT, padx=24, pady=10)

        self.btn_cancel = tk.Button(inner, text="取消", font=('Microsoft YaHei UI', 10),
                                    bg=CYBER["bg2"], fg=CYBER["text2"],
                                    activebackground=CYBER["card2"], activeforeground=CYBER["text"],
                                    relief=tk.FLAT, padx=22, pady=6, cursor="hand2",
                                    command=self._on_close)
        self.btn_cancel.pack(side=tk.LEFT, padx=(0, 8))

        self.btn_prev = tk.Button(inner, text="◂ 上一步", font=('Microsoft YaHei UI', 10),
                                  bg=CYBER["bg2"], fg=CYBER["text2"],
                                  activebackground=CYBER["card2"], activeforeground=CYBER["text"],
                                  relief=tk.FLAT, padx=22, pady=6, cursor="hand2",
                                  command=self._prev_step)
        self.btn_prev.pack(side=tk.LEFT, padx=4)

        self.btn_next = tk.Button(inner, text="下一步 ▸", font=('Microsoft YaHei UI', 10),
                                  bg=CYBER["greendim"], fg=CYBER["green"],
                                  activebackground=CYBER["green"], activeforeground="#000",
                                  relief=tk.FLAT, padx=22, pady=6, cursor="hand2",
                                  command=self._next_step)
        self.btn_next.pack(side=tk.LEFT, padx=4)

    # ── 步骤导航 ──
    def _show_step(self, n):
        for i, f in enumerate(self.step_frames):
            if i == n:
                f.pack(fill=tk.BOTH, expand=True)
            else:
                f.pack_forget()

        self.current_step = n

        # 更新步骤指示器
        for i, (num, lbl) in enumerate(self.step_labels):
            if i < n:
                num.config(bg=CYBER["greendim"], fg=CYBER["green"],
                           highlightbackground=CYBER["green"])
                lbl.config(fg=CYBER["green"])
            elif i == n:
                num.config(bg=CYBER["green"], fg="#000",
                           highlightbackground=CYBER["green"])
                lbl.config(fg=CYBER["green"])
            else:
                num.config(bg=CYBER["bg2"], fg=CYBER["text3"],
                           highlightbackground=CYBER["border"])
                lbl.config(fg=CYBER["text3"])

        # 更新底部按钮
        self.btn_prev.config(state=tk.DISABLED if n == 0 else tk.NORMAL)
        if n == 0:
            self.btn_prev.pack_forget()
        else:
            self.btn_prev.pack(side=tk.LEFT, padx=4, before=self.btn_next)

        if n == 3:
            self.btn_next.config(text="🚀 开始安装", bg="#003315", fg=CYBER["green2"])
            self._update_summary()
            # 隐藏进度
            self.progress_frame.pack_forget()
            for w in self.done_frame.winfo_children():
                w.destroy()
            self.done_frame.pack_forget()
        else:
            self.btn_next.config(text="下一步 ▸", bg=CYBER["greendim"], fg=CYBER["green"])

    def _update_summary(self):
        lines = [
            f"📁 安装目录:  {self.install_dir}",
            f"💾 数据目录:  {self.data_dir}",
            f"🔌 服务端口:  {self.port}",
            f"👤 管理员:    {self.admin_user}",
            f"🖥️ 桌面快捷:  {'是' if self.create_desktop.get() else '否'}",
            f"📋 开始菜单:  {'是' if self.create_startmenu.get() else '否'}",
            f"🔄 开机自启:  {'是' if self.auto_start.get() else '否'}",
        ]
        if self.node_ok:
            lines.insert(0, f"✅ Node.js:    {self.node_ver}")
        else:
            lines.insert(0, "⚠️  Node.js:  未安装（需手动安装）")
        self.summary_text.config(text="\n".join(lines))

    def _prev_step(self):
        if self.current_step > 0:
            self._show_step(self.current_step - 1)

    def _next_step(self):
        # 验证当前步骤
        if self.current_step == 0:
            # 环境检测 - 警告但允许继续
            if not self.node_ok:
                r = messagebox.askyesno("提示",
                    "未检测到 Node.js。\n\n"
                    "FIG 云盘需要 Node.js 才能运行。\n"
                    "安装程序将继续，但您需要手动安装 Node.js。\n\n"
                    "下载地址: https://nodejs.org\n\n"
                    "是否继续？")
                if not r:
                    return
            self._show_step(1)

        elif self.current_step == 1:
            # 验证配置
            self.install_dir = Path(self.field_install_dir.get().strip())
            self.data_dir = Path(self.field_data_dir.get().strip())
            try:
                self.port = int(self.field_port.get().strip())
                if not (1 <= self.port <= 65535):
                    raise ValueError
            except ValueError:
                messagebox.showerror("错误", "端口必须是 1-65535 的整数")
                return
            self._show_step(2)

        elif self.current_step == 2:
            # 验证账户
            self.admin_user = self.admin_user_entry.get().strip()
            p1 = self.admin_pass_entry.get()
            p2 = self.admin_pass2_entry.get()

            if not self.admin_user:
                messagebox.showerror("错误", "请输入管理员用户名")
                return
            if not p1:
                messagebox.showerror("错误", "请输入密码")
                return
            if p1 != p2:
                messagebox.showerror("错误", "两次密码不一致")
                return
            self.admin_pass = p1
            self._show_step(3)

        elif self.current_step == 3:
            # 开始安装
            if not self.installing:
                self._do_install()

    # ── 安装逻辑 ──
    def _do_install(self):
        if self.installing:
            return
        self.installing = True
        self.btn_next.config(state=tk.DISABLED)
        self.btn_prev.config(state=tk.DISABLED)
        self.btn_cancel.config(state=tk.DISABLED)

        self.progress_frame.pack(fill=tk.X, pady=(16, 0))
        self._set_progress(0, "准备安装...")

        threading.Thread(target=self._install_thread, daemon=True).start()

    def _install_thread(self):
        steps = [
            (10, "创建安装目录...", lambda: self._mkdir(self.install_dir)),
            (20, "创建数据目录...", lambda: self._mkdir(self.data_dir)),
            (40, "复制服务端文件...", lambda: self._copy_files()),
            (55, "写入配置文件...", lambda: self._write_config()),
            (65, "创建用户数据...", lambda: self._write_users()),
            (75, "创建桌面快捷方式...", lambda: self._create_desktop_shortcut()),
            (85, "创建开始菜单...", lambda: self._create_startmenu()),
            (90, "设置开机自启...", lambda: self._setup_autostart()),
            (100, "安装完成！", lambda: None),
        ]

        errors = []
        for pct, desc, fn in steps:
            self.root.after(0, lambda p=pct, d=desc: self._set_progress(p, d))
            try:
                if fn:
                    fn()
            except Exception as e:
                errors.append(f"{desc} → {e}")
            time.sleep(0.15)

        if errors:
            self.root.after(0, lambda: self._install_failed(errors))
        else:
            self.root.after(0, self._install_done)

    def _mkdir(self, path):
        path.mkdir(parents=True, exist_ok=True)

    def _copy_files(self):
        """复制 server.js 和主程序到安装目录"""
        # 复制 server.js
        if SOURCE_JS.exists():
            shutil.copy2(str(SOURCE_JS), str(self.install_dir / "server.js"))
        # 复制主程序 EXE
        if SOURCE_EXE.exists():
            shutil.copy2(str(SOURCE_EXE), str(self.install_dir / "FIG云盘V6A.exe"))

    def _write_config(self):
        config = {
            "port": str(self.port),
            "data_dir": str(self.data_dir),
            "node_path": self.node_path or "node",
        }
        cfg = self.install_dir / "config.json"
        cfg.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding='utf-8')

    def _write_users(self):
        users = {self.admin_user: self.admin_pass}
        uf = self.data_dir / ".users.json"
        self._mkdir(self.data_dir)
        uf.write_text(json.dumps(users, ensure_ascii=False, indent=2), encoding='utf-8')

    def _create_desktop_shortcut(self):
        if not self.create_desktop.get():
            return
        try:
            import pythoncom
            from win32com.client import Dispatch
            pythoncom.CoInitialize()
        except:
            # 无 win32com，用 PowerShell 创建
            self._create_shortcut_ps("Desktop")
            return

        try:
            desktop = Path(os.environ["USERPROFILE"]) / "Desktop"
            lnk_path = str(desktop / f"{APP_NAME}.lnk")
            target = str(self.install_dir / "FIG云盘V6A.exe")

            shell = Dispatch("WScript.Shell")
            shortcut = shell.CreateShortcut(lnk_path)
            shortcut.TargetPath = target
            shortcut.WorkingDirectory = str(self.install_dir)
            shortcut.Description = APP_NAME
            shortcut.Save()
        except:
            self._create_shortcut_ps("Desktop")

    def _create_startmenu(self):
        if not self.create_startmenu.get():
            return
        self._create_shortcut_ps("StartMenu")

    def _create_shortcut_ps(self, location):
        """用 PowerShell 创建快捷方式"""
        try:
            if location == "Desktop":
                target_dir = os.path.join(os.environ["USERPROFILE"], "Desktop")
            elif location == "StartMenu":
                target_dir = os.path.join(os.environ["APPDATA"], "Microsoft", "Windows", "Start Menu", "Programs")
            else:
                return

            os.makedirs(target_dir, exist_ok=True)
            lnk = os.path.join(target_dir, f"{APP_NAME}.lnk")
            target = str(self.install_dir / "FIG云盘V6A.exe")
            workdir = str(self.install_dir)

            # 用单引号包裹路径，避免 PowerShell 变量解析问题
            ps = (
                f"$WshShell = New-Object -ComObject WScript.Shell; "
                f"$Shortcut = $WshShell.CreateShortcut('{lnk}'); "
                f"$Shortcut.TargetPath = '{target}'; "
                f"$Shortcut.WorkingDirectory = '{workdir}'; "
                f"$Shortcut.Description = '{APP_NAME}'; "
                f"$Shortcut.Save()"
            )
            subprocess.run(["powershell", "-NoProfile", "-Command", ps],
                           capture_output=True, timeout=10)
        except Exception as e:
            print(f"快捷方式创建失败 ({location}): {e}")

    def _setup_autostart(self):
        if not self.auto_start.get():
            return
        try:
            startup = Path(os.environ["APPDATA"]) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
            self._mkdir(startup)
            lnk = str(startup / f"{APP_NAME}.lnk")
            target = str(self.install_dir / "FIG云盘V6A.exe")
            workdir = str(self.install_dir)

            ps = (
                f"$WshShell = New-Object -ComObject WScript.Shell; "
                f"$Shortcut = $WshShell.CreateShortcut('{lnk}'); "
                f"$Shortcut.TargetPath = '{target}'; "
                f"$Shortcut.WorkingDirectory = '{workdir}'; "
                f"$Shortcut.Save()"
            )
            subprocess.run(["powershell", "-NoProfile", "-Command", ps],
                           capture_output=True, timeout=10)
        except Exception as e:
            print(f"开机自启设置失败: {e}")

    def _set_progress(self, pct, text):
        bar = self.progress_bar
        w = bar.winfo_width()
        if w < 10:
            w = self.step_area.winfo_width() - 56
        self.progress_fill.config(width=int(w * pct / 100))
        self.progress_label.config(text=f"  {text} ({pct}%)")

    def _install_done(self):
        # 隐藏进度
        self.progress_frame.pack_forget()
        self.progress_label.pack_forget()

        # 显示完成
        self.done_frame.pack(fill=tk.BOTH, expand=True)
        for w in self.done_frame.winfo_children():
            w.destroy()

        tk.Label(self.done_frame, text="✅", font=('Segoe UI Emoji', 48),
                 fg=CYBER["green"], bg=CYBER["bg0"]).pack(pady=(10, 6))

        tk.Label(self.done_frame, text="安装完成！", font=('Microsoft YaHei UI', 15, 'bold'),
                 fg=CYBER["green"], bg=CYBER["bg0"]).pack()

        ip = get_local_ip()
        info = (
            f"📁 程序目录: {self.install_dir}\n"
            f"💾 数据目录: {self.data_dir}\n"
            f"🌐 访问地址: http://{ip}:{self.port}\n"
            f"👤 管理员:   {self.admin_user}"
        )
        tk.Label(self.done_frame, text=info, font=('Consolas', 10),
                 fg=CYBER["text2"], bg=CYBER["bg0"], justify=tk.LEFT).pack(pady=(8, 0))

        # 启动按钮 + 关闭按钮
        btn_row = tk.Frame(self.done_frame, bg=CYBER["bg0"])
        btn_row.pack(pady=(16, 0))

        tk.Button(btn_row, text="🚀 立即启动", font=('Microsoft YaHei UI', 10, 'bold'),
                  bg=CYBER["green"], fg="#000",
                  activebackground=CYBER["green2"], activeforeground="#000",
                  relief=tk.FLAT, padx=24, pady=8, cursor="hand2",
                  command=self._launch_app).pack(side=tk.LEFT, padx=4)

        tk.Button(btn_row, text="关闭", font=('Microsoft YaHei UI', 10),
                  bg=CYBER["bg2"], fg=CYBER["text2"],
                  relief=tk.FLAT, padx=24, pady=8, cursor="hand2",
                  command=self._on_close).pack(side=tk.LEFT, padx=4)

        self.btn_cancel.pack_forget()
        self.btn_prev.pack_forget()
        self.btn_next.pack_forget()

    def _install_failed(self, errors):
        self.progress_frame.pack_forget()

        self.done_frame.pack(fill=tk.BOTH, expand=True)
        for w in self.done_frame.winfo_children():
            w.destroy()

        tk.Label(self.done_frame, text="⚠️", font=('Segoe UI Emoji', 48),
                 fg=CYBER["amber"], bg=CYBER["bg0"]).pack(pady=(10, 6))

        tk.Label(self.done_frame, text="安装完成，但有以下警告",
                 font=('Microsoft YaHei UI', 13, 'bold'),
                 fg=CYBER["amber"], bg=CYBER["bg0"]).pack()

        err_text = "\n".join(f"  • {e}" for e in errors[:5])
        tk.Label(self.done_frame, text=err_text, font=('Consolas', 9),
                 fg=CYBER["text2"], bg=CYBER["bg0"], justify=tk.LEFT).pack(pady=(8, 16))

        tk.Button(self.done_frame, text="关闭", font=('Microsoft YaHei UI', 10),
                  bg=CYBER["bg2"], fg=CYBER["text2"],
                  relief=tk.FLAT, padx=24, pady=8, cursor="hand2",
                  command=self._on_close).pack()

        self.btn_cancel.pack_forget()
        self.btn_prev.pack_forget()
        self.btn_next.pack_forget()

    def _launch_app(self):
        exe = self.install_dir / "FIG云盘V6A.exe"
        if exe.exists():
            subprocess.Popen([str(exe)], cwd=str(self.install_dir), shell=True)
        self._on_close()

    def _on_close(self):
        if self.installing:
            if not messagebox.askyesno("确认", "安装正在进行中，确定退出吗？"):
                return
        self.root.destroy()
        os._exit(0)

    def run(self):
        self.root.mainloop()


# ═══════════════════════════════════════════════════════
# 入口
# ═══════════════════════════════════════════════════════
if __name__ == "__main__":
    wizard = InstallerWizard()
    wizard.run()
