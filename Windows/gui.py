#!/usr/bin/env python3
# ═══════════════════════════════════════════════════════
# ☁️ FIG 云盘 V6A — Windows 本地管理端
# tkinter GUI · 管理云盘服务器
# ═══════════════════════════════════════════════════════
import tkinter as tk
from tkinter import ttk, messagebox, scrolledtext
import subprocess, os, sys, json, signal, time, threading, secrets
import socket, psutil, requests
from pathlib import Path

# ── 高 DPI 适配（必须在创建 Tk 之前调用）──
if sys.platform == 'win32':
    try:
        import ctypes
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass

# ── 配置 ──
APP_NAME = "FIG 云盘 V6A"
APP_DIR = Path(os.path.dirname(os.path.abspath(sys.argv[0]))) if getattr(sys,'frozen',False) else Path(__file__).parent
SERVER_JS = APP_DIR / "server.js"
CFG_FILE = APP_DIR / "config.json"
def _load_cfg():
    """加载 config.json，失败返回空 dict"""
    try:
        return json.loads(CFG_FILE.read_text(encoding='utf-8'))
    except Exception:
        return {}
_CFG = _load_cfg()
# 环境变量优先，其次 config.json，最后默认值
DATA_DIR = Path(os.environ.get("CLOUD_ROOT", _CFG.get("data_dir", str(APP_DIR / "data"))))
PORT = int(os.environ.get("CLOUD_PORT", _CFG.get("port", "8080")))
NODE_PATH = os.environ.get("CLOUD_NODE", _CFG.get("node_path", "node"))
LOG_MAX_LINES = 200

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

# ── 服务器进程管理 ──
server_proc = None
stop_event = threading.Event()
log_buffer = []
stats = {"pid": 0, "uptime": "-", "mem": "-", "mem_pct": "0", "conns": 0, "status": "stopped", "port": PORT}
# 本地管理密钥：GUI 与 server.js 之间的可信信道（仅 loopback）
ADMIN_TOKEN = secrets.token_hex(24)
def _admin_headers():
    return {"X-Admin-Token": ADMIN_TOKEN}

def log(msg):
    log_buffer.append(msg)
    if len(log_buffer) > LOG_MAX_LINES:
        log_buffer.pop(0)

def start_server():
    global server_proc
    if server_proc and server_proc.poll() is None:
        return False, "服务器已在运行"
    try:
        env = os.environ.copy()
        env["CLOUD_ROOT"] = str(DATA_DIR)
        env["CLOUD_PORT"] = str(PORT)
        env["CLOUD_ADMIN_TOKEN"] = ADMIN_TOKEN
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        server_proc = subprocess.Popen(
            [NODE_PATH, str(SERVER_JS)],
            env=env,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
            text=True, bufsize=1, encoding='utf-8', errors='replace',
            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == 'win32' else 0
        )
        log(f"[系统] 服务器启动中 (PID: {server_proc.pid})")
        stats["status"] = "running"
        stats["pid"] = server_proc.pid
        threading.Thread(target=_read_stdout, daemon=True).start()
        return True, f"服务器已启动 (PID: {server_proc.pid})"
    except Exception as e:
        log(f"[错误] 启动失败: {e}")
        stats["status"] = "error"
        return False, f"启动失败: {e}"

def _read_stdout():
    try:
        for line in server_proc.stdout:
            if stop_event.is_set(): break
            log(line.rstrip('\r\n'))
    except Exception as e:
        log(f"[错误] 读取输出失败: {e}")
    if server_proc:
        server_proc.wait()
        log(f"[系统] 服务器已退出 (code: {server_proc.returncode})")
        if not stop_event.is_set():
            stats["status"] = "stopped"
            stats["pid"] = 0

def stop_server():
    global server_proc
    if not server_proc or server_proc.poll() is not None:
        stats["status"] = "stopped"
        stats["pid"] = 0
        return False, "服务器未运行"
    try:
        log("[系统] 正在停止服务器...")
        if sys.platform == 'win32':
            server_proc.terminate()
        else:
            server_proc.send_signal(signal.SIGTERM)
        try:
            server_proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            server_proc.kill()
            server_proc.wait()
        log("[系统] 服务器已停止")
        stats["status"] = "stopped"
        stats["pid"] = 0
        server_proc = None
        return True, "服务器已停止"
    except Exception as e:
        return False, f"停止失败: {e}"

def restart_server():
    msg1 = stop_server()
    time.sleep(1)
    msg2 = start_server()
    return msg2

def is_server_running():
    if server_proc and server_proc.poll() is None:
        return True
    try:
        r = requests.get(f"http://127.0.0.1:{PORT}/api/proc", timeout=2, headers=_admin_headers())
        return r.status_code == 200
    except:
        return False

def fetch_stats():
    """通过 HTTP API 获取服务器状态"""
    try:
        r = requests.get(f"http://127.0.0.1:{PORT}/api/proc", timeout=3, headers=_admin_headers())
        if r.status_code == 200:
            d = r.json()
            stats["pid"] = d.get("pid", 0)
            stats["uptime"] = d.get("uptime", "-")
            stats["mem"] = d.get("memRSS", "-")
            stats["mem_pct"] = d.get("memPercent", "0")
            stats["conns"] = d.get("conns", 0)
            stats["status"] = "running"
            return True
    except:
        if server_proc and server_proc.poll() is None:
            stats["status"] = "running"
        else:
            stats["status"] = "stopped"
            stats["pid"] = 0
    return False

def get_local_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()

# ── 系统监控 ──
def get_sys_info():
    try:
        cpu = psutil.cpu_percent(interval=0.1)
        mem = psutil.virtual_memory()
        disk = psutil.disk_usage(str(DATA_DIR))
        return {
            "cpu": cpu,
            "mem_total": mem.total,
            "mem_used": mem.used,
            "mem_pct": mem.percent,
            "disk_total": disk.total,
            "disk_used": disk.used,
            "disk_pct": round(disk.used/disk.total*100, 1) if disk.total > 0 else 0,
            "node_pid": stats.get("pid", 0),
        }
    except:
        return None

def get_user_storage():
    """获取各用户目录占用"""
    users = {}
    userfile = DATA_DIR / ".users.json"
    if userfile.exists():
        try:
            users = json.loads(userfile.read_text(encoding='utf-8'))
        except:
            pass
    result = []
    for username in users:
        udir = DATA_DIR / username
        sz = 0
        if udir.exists():
            for f in udir.rglob('*'):
                if f.is_file():
                    try: sz += f.stat().st_size
                    except: pass
        result.append({"name": username, "size": sz, "is_admin": username == "zh208522"})
    result.sort(key=lambda x: x["size"], reverse=True)
    return result

def get_active_connections():
    try:
        r = requests.get(f"http://127.0.0.1:{PORT}/api/ps", timeout=3, headers=_admin_headers())
        if r.status_code == 200:
            return r.json()
    except:
        pass
    return []

# ── 用户管理 ──
def load_users():
    userfile = DATA_DIR / ".users.json"
    if userfile.exists():
        try:
            return json.loads(userfile.read_text(encoding='utf-8'))
        except:
            pass
    return {}

def save_users(users):
    userfile = DATA_DIR / ".users.json"
    userfile.write_text(json.dumps(users, ensure_ascii=False, indent=2), encoding='utf-8')

# ── 启动时查找 node ──
def find_node():
    global NODE_PATH
    exe = "node.exe" if sys.platform == 'win32' else "node"
    # 从 PATH 中搜索
    for p in os.environ.get("PATH", "").split(os.pathsep):
        if not p:
            continue
        candidate = os.path.join(p, exe)
        if os.path.isfile(candidate):
            NODE_PATH = candidate
            return True
    # 常见安装位置
    for p in [r"C:\Program Files\nodejs\node.exe", r"C:\Program Files (x86)\nodejs\node.exe"]:
        if os.path.isfile(p):
            NODE_PATH = p
            return True
    # 回退：直接尝试运行 node（PATH 中可能以非文件形式可用）
    try:
        subprocess.run([NODE_PATH, "--version"], capture_output=True, timeout=5, check=True,
                       creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == 'win32' else 0)
        return True
    except Exception:
        return False

# ═══════════════════════════════════════════════════════
# GUI
# ═══════════════════════════════════════════════════════
class CloudDriveApp:
    def __init__(self, root):
        self.root = root
        self.root.title(APP_NAME)
        # 默认尺寸，但不超过屏幕工作区（减去任务栏 ~80px）
        sw, sh = root.winfo_screenwidth(), root.winfo_screenheight()
        w, h = 1000, 720
        if h > sh - 80: h = sh - 80
        if w > sw - 40: w = sw - 40
        root.geometry(f"{w}x{h}+{max(0,(sw-w)//2)}+{max(0,(sh-h)//2)}")
        self.root.minsize(820, 600)
        self.root.configure(bg=CYBER["bg0"])

        # 样式
        style = ttk.Style()
        style.theme_use('clam')
        style.configure('.', background=CYBER["bg0"], foreground=CYBER["text"])
        style.configure('TFrame', background=CYBER["bg0"])
        style.configure('TNotebook', background=CYBER["bg0"], borderwidth=0)
        style.configure('TNotebook.Tab', background=CYBER["bg1"], foreground=CYBER["text2"],
                        padding=[16, 8], font=('Microsoft YaHei UI', 10), borderwidth=0)
        style.map('TNotebook.Tab', background=[('selected', CYBER["card2"])],
                  foreground=[('selected', CYBER["green"])])

        self._build_ui()
        self._start_monitor()

        # 关闭窗口时处理
        self.root.protocol("WM_DELETE_WINDOW", self._on_close)

    def _build_ui(self):
        # ── 顶部标题栏 ──
        topbar = tk.Frame(self.root, bg=CYBER["bg1"], height=48)
        topbar.pack(fill=tk.X, side=tk.TOP)
        topbar.pack_propagate(False)

        tk.Label(topbar, text="⬡  FIG 云盘", font=('Consolas', 14, 'bold'),
                 fg=CYBER["green"], bg=CYBER["bg1"]).pack(side=tk.LEFT, padx=16, pady=10)
        tk.Label(topbar, text="V6A", font=('Consolas', 9, 'bold'),
                 fg=CYBER["green"], bg=CYBER["greendim"]).pack(side=tk.LEFT, padx=6)

        # IP 地址
        self.lb_ip = tk.Label(topbar, text="", font=('Consolas', 9),
                              fg=CYBER["text3"], bg=CYBER["bg1"])
        self.lb_ip.pack(side=tk.LEFT, padx=18)

        # 状态指示器
        self.status_frame = tk.Frame(topbar, bg=CYBER["bg1"])
        self.status_frame.pack(side=tk.RIGHT, padx=14)
        self.lb_status_dot = tk.Label(self.status_frame, text="●", font=('', 16),
                                       fg=CYBER["red"], bg=CYBER["bg1"])
        self.lb_status_dot.pack(side=tk.LEFT, padx=(0, 6))
        self.lb_status = tk.Label(self.status_frame, text="未运行", font=('Microsoft YaHei UI', 10, 'bold'),
                                  fg=CYBER["red"], bg=CYBER["bg1"])
        self.lb_status.pack(side=tk.LEFT)

        # 控制按钮
        self.btn_frame = tk.Frame(topbar, bg=CYBER["bg1"])
        self.btn_frame.pack(side=tk.RIGHT, padx=10)

        self.btn_start = tk.Button(self.btn_frame, text="▶ 启动", font=('Microsoft YaHei UI', 9),
                                    bg=CYBER["greendim"], fg=CYBER["green"],
                                    activebackground=CYBER["green"], activeforeground="#000",
                                    relief=tk.FLAT, padx=16, pady=3, cursor="hand2",
                                    command=self._start)
        self.btn_start.pack(side=tk.LEFT, padx=3)

        self.btn_stop = tk.Button(self.btn_frame, text="■ 停止", font=('Microsoft YaHei UI', 9),
                                   bg="#2a0a0a", fg=CYBER["red"],
                                   activebackground=CYBER["red"], activeforeground="#fff",
                                   relief=tk.FLAT, padx=16, pady=3, cursor="hand2",
                                   command=self._stop, state=tk.DISABLED)
        self.btn_stop.pack(side=tk.LEFT, padx=3)

        # ── 笔记本（标签页） ──
        self.notebook = ttk.Notebook(self.root)
        self.notebook.pack(fill=tk.BOTH, expand=True, padx=2, pady=(0, 2))

        # Tab 1: 仪表盘
        self.tab_dash = tk.Frame(self.notebook, bg=CYBER["bg0"])
        self.notebook.add(self.tab_dash, text="  仪表盘  ")
        self._build_dashboard()

        # Tab 2: 系统监控
        self.tab_mon = tk.Frame(self.notebook, bg=CYBER["bg0"])
        self.notebook.add(self.tab_mon, text="  系统监控  ")
        self._build_monitor()

        # Tab 3: 用户管理
        self.tab_users = tk.Frame(self.notebook, bg=CYBER["bg0"])
        self.notebook.add(self.tab_users, text="  用户管理  ")
        self._build_users()

        # Tab 4: 连接管理
        self.tab_conn = tk.Frame(self.notebook, bg=CYBER["bg0"])
        self.notebook.add(self.tab_conn, text="  连接管理  ")
        self._build_connections()

        # Tab 5: 日志
        self.tab_log = tk.Frame(self.notebook, bg=CYBER["bg0"])
        self.notebook.add(self.tab_log, text="  实时日志  ")
        self._build_log()

        # Tab 6: 设置
        self.tab_settings = tk.Frame(self.notebook, bg=CYBER["bg0"])
        self.notebook.add(self.tab_settings, text="  设置  ")
        self._build_settings()

    # ── 仪表盘 ──
    def _build_dashboard(self):
        f = tk.Frame(self.tab_dash, bg=CYBER["bg0"])
        f.pack(fill=tk.BOTH, expand=True, padx=20, pady=16)

        # 状态卡片行
        row1 = tk.Frame(f, bg=CYBER["bg0"])
        row1.pack(fill=tk.X, pady=(0, 12))

        cards = [
            ("端口", str(PORT), CYBER["green"]),
            ("PID", "-", CYBER["cyan"]),
            ("运行时间", "-", CYBER["text2"]),
            ("内存占用", "-", CYBER["amber"]),
        ]
        self.dash_cards = {}
        for i, (label, val, color) in enumerate(cards):
            card = tk.Frame(row1, bg=CYBER["card"], padx=16, pady=12,
                           highlightbackground=CYBER["border"], highlightthickness=1)
            card.pack(side=tk.LEFT, padx=(0 if i == 0 else 10, 0), fill=tk.X, expand=True)
            tk.Label(card, text=label, font=('Microsoft YaHei UI', 9),
                    fg=CYBER["text3"], bg=CYBER["card"]).pack(anchor=tk.W)
            self.dash_cards[label] = tk.Label(card, text=val, font=('Consolas', 18, 'bold'),
                                              fg=color, bg=CYBER["card"])
            self.dash_cards[label].pack(anchor=tk.W, pady=(4, 0))

        # 连接数和访问地址
        row2 = tk.Frame(f, bg=CYBER["bg0"])
        row2.pack(fill=tk.X, pady=(0, 12))
        card_conn = tk.Frame(row2, bg=CYBER["card"], padx=16, pady=12,
                            highlightbackground=CYBER["border"], highlightthickness=1)
        card_conn.pack(side=tk.LEFT, fill=tk.X, expand=True)
        tk.Label(card_conn, text="活跃连接", font=('Microsoft YaHei UI', 9),
                fg=CYBER["text3"], bg=CYBER["card"]).pack(anchor=tk.W)
        self.dash_cards["连接数"] = tk.Label(card_conn, text="0", font=('Consolas', 18, 'bold'),
                                          fg=CYBER["purple"], bg=CYBER["card"])
        self.dash_cards["连接数"].pack(anchor=tk.W, pady=(4, 0))

        card_addr = tk.Frame(row2, bg=CYBER["card"], padx=16, pady=12,
                            highlightbackground=CYBER["border"], highlightthickness=1)
        card_addr.pack(side=tk.LEFT, padx=(10, 0), fill=tk.X, expand=True)
        tk.Label(card_addr, text="内网访问地址", font=('Microsoft YaHei UI', 9),
                fg=CYBER["text3"], bg=CYBER["card"]).pack(anchor=tk.W)
        ip = get_local_ip()
        self.dash_url = tk.Label(card_addr, text=f"http://{ip}:{PORT}",
                                 font=('Consolas', 13, 'bold'),
                                 fg=CYBER["cyan"], bg=CYBER["card"], cursor="hand2")
        self.dash_url.pack(anchor=tk.W, pady=(4, 0))
        self.dash_url.bind("<Button-1>", lambda e: os.startfile(f"http://{ip}:{PORT}") if sys.platform == 'win32' else None)

        # 内存进度条
        bar_frame = tk.Frame(f, bg=CYBER["bg0"])
        bar_frame.pack(fill=tk.X, pady=(0, 12))
        tk.Label(bar_frame, text="内存使用", font=('Microsoft YaHei UI', 9),
                fg=CYBER["text3"], bg=CYBER["bg0"]).pack(anchor=tk.W)
        self.dash_bar_canvas = tk.Canvas(bar_frame, height=8, bg=CYBER["bg2"],
                                          highlightthickness=0, bd=0)
        self.dash_bar_canvas.pack(fill=tk.X, pady=(6, 0))
        self.dash_bar = self.dash_bar_canvas.create_rectangle(0, 0, 0, 8, fill=CYBER["green"], width=0)

        # 用户存储概览
        tk.Label(f, text="用户存储概览", font=('Microsoft YaHei UI', 10, 'bold'),
                fg=CYBER["green"], bg=CYBER["bg0"]).pack(anchor=tk.W, pady=(8, 8))
        self.user_usage_frame = tk.Frame(f, bg=CYBER["bg0"])
        self.user_usage_frame.pack(fill=tk.X)

    def _build_monitor(self):
        f = tk.Frame(self.tab_mon, bg=CYBER["bg0"])
        f.pack(fill=tk.BOTH, expand=True, padx=20, pady=16)

        # 系统信息
        self.mon_sys = tk.Label(f, text="加载中...", font=('Consolas', 10),
                                fg=CYBER["text2"], bg=CYBER["bg0"], justify=tk.LEFT)
        self.mon_sys.pack(anchor=tk.W)

        tk.Frame(f, height=1, bg=CYBER["border"]).pack(fill=tk.X, pady=12)

        # CPU
        tk.Label(f, text="CPU 使用率", font=('Microsoft YaHei UI', 9, 'bold'),
                fg=CYBER["text3"], bg=CYBER["bg0"]).pack(anchor=tk.W)
        self.mon_cpu_canvas = tk.Canvas(f, height=12, bg=CYBER["bg2"], highlightthickness=0, bd=0)
        self.mon_cpu_canvas.pack(fill=tk.X, pady=(4, 12))
        self.mon_cpu_bar = self.mon_cpu_canvas.create_rectangle(0, 0, 0, 12, fill=CYBER["cyan"], width=0)
        self.mon_cpu_pct = tk.Label(f, text="0%", font=('Consolas', 9),
                                     fg=CYBER["text3"], bg=CYBER["bg0"])
        self.mon_cpu_pct.place(in_=self.mon_cpu_canvas, relx=0.5, rely=0.5, anchor=tk.CENTER)

        # 内存
        tk.Label(f, text="内存使用率", font=('Microsoft YaHei UI', 9, 'bold'),
                fg=CYBER["text3"], bg=CYBER["bg0"]).pack(anchor=tk.W)
        self.mon_mem_canvas = tk.Canvas(f, height=12, bg=CYBER["bg2"], highlightthickness=0, bd=0)
        self.mon_mem_canvas.pack(fill=tk.X, pady=(4, 12))
        self.mon_mem_bar = self.mon_mem_canvas.create_rectangle(0, 0, 0, 12, fill=CYBER["green"], width=0)
        self.mon_mem_pct = tk.Label(f, text="0%", font=('Consolas', 9),
                                     fg=CYBER["text3"], bg=CYBER["bg0"])
        self.mon_mem_pct.place(in_=self.mon_mem_canvas, relx=0.5, rely=0.5, anchor=tk.CENTER)

        # 磁盘
        tk.Label(f, text="云盘存储使用率", font=('Microsoft YaHei UI', 9, 'bold'),
                fg=CYBER["text3"], bg=CYBER["bg0"]).pack(anchor=tk.W)
        self.mon_disk_canvas = tk.Canvas(f, height=12, bg=CYBER["bg2"], highlightthickness=0, bd=0)
        self.mon_disk_canvas.pack(fill=tk.X, pady=(4, 6))
        self.mon_disk_bar = self.mon_disk_canvas.create_rectangle(0, 0, 0, 12, fill=CYBER["purple"], width=0)
        self.mon_disk_pct = tk.Label(f, text="0%", font=('Consolas', 9),
                                      fg=CYBER["text3"], bg=CYBER["bg0"])
        self.mon_disk_pct.place(in_=self.mon_disk_canvas, relx=0.5, rely=0.5, anchor=tk.CENTER)

    def _build_users(self):
        f = tk.Frame(self.tab_users, bg=CYBER["bg0"])
        f.pack(fill=tk.BOTH, expand=True, padx=20, pady=16)

        # 添加用户
        add_frame = tk.Frame(f, bg=CYBER["card"], padx=14, pady=12,
                            highlightbackground=CYBER["border"], highlightthickness=1)
        add_frame.pack(fill=tk.X, pady=(0, 14))

        tk.Label(add_frame, text="添加用户", font=('Microsoft YaHei UI', 10, 'bold'),
                fg=CYBER["green"], bg=CYBER["card"]).grid(row=0, column=0, columnspan=4,
                                                            sticky=tk.W, pady=(0, 8))

        tk.Label(add_frame, text="用户名", bg=CYBER["card"], fg=CYBER["text2"],
                font=('Microsoft YaHei UI', 9)).grid(row=1, column=0, padx=(0, 6), sticky=tk.W)
        self.entry_newuser = tk.Entry(add_frame, bg=CYBER["bg2"], fg=CYBER["text"],
                                       insertbackground=CYBER["green"], relief=tk.FLAT,
                                       font=('Microsoft YaHei UI', 10), width=14,
                                       highlightbackground=CYBER["border"], highlightthickness=1)
        self.entry_newuser.grid(row=1, column=1, padx=(0, 10), ipady=4)

        tk.Label(add_frame, text="密码", bg=CYBER["card"], fg=CYBER["text2"],
                font=('Microsoft YaHei UI', 9)).grid(row=1, column=2, padx=(0, 6), sticky=tk.W)
        self.entry_newpass = tk.Entry(add_frame, bg=CYBER["bg2"], fg=CYBER["text"],
                                       insertbackground=CYBER["green"], relief=tk.FLAT,
                                       font=('Microsoft YaHei UI', 10), width=14,
                                       highlightbackground=CYBER["border"], highlightthickness=1)
        self.entry_newpass.grid(row=1, column=3, padx=(0, 10), ipady=4)

        btn_add = tk.Button(add_frame, text="+ 添加", font=('Microsoft YaHei UI', 9),
                           bg=CYBER["greendim"], fg=CYBER["green"],
                           activebackground=CYBER["green"], activeforeground="#000",
                           relief=tk.FLAT, padx=18, pady=4, cursor="hand2",
                           command=self._add_user)
        btn_add.grid(row=1, column=4)

        # 用户列表
        self.users_tree = ttk.Treeview(f, columns=("name", "storage", "admin"), show="headings",
                                       style="Cyber.Treeview")
        self.users_tree.heading("name", text="用户名")
        self.users_tree.heading("storage", text="存储占用")
        self.users_tree.heading("admin", text="权限")
        self.users_tree.column("name", width=160)
        self.users_tree.column("storage", width=120)
        self.users_tree.column("admin", width=80)

        vsb = ttk.Scrollbar(f, orient=tk.VERTICAL, command=self.users_tree.yview)
        self.users_tree.configure(yscrollcommand=vsb.set)

        # 自定义 Treeview 样式
        style = ttk.Style()
        style.configure("Cyber.Treeview", background=CYBER["card"], foreground=CYBER["text"],
                        fieldbackground=CYBER["card"], borderwidth=0, font=('Microsoft YaHei UI', 10))
        style.configure("Cyber.Treeview.Heading", background=CYBER["bg1"], foreground=CYBER["green"],
                        font=('Microsoft YaHei UI', 9, 'bold'), borderwidth=0)
        style.map("Cyber.Treeview", background=[('selected', CYBER["greendim"])],
                  foreground=[('selected', CYBER["green"])])

        self.users_tree.pack(fill=tk.BOTH, expand=True, side=tk.LEFT)
        vsb.pack(side=tk.RIGHT, fill=tk.Y)

        # 右键菜单 / 操作按钮
        btn_frame = tk.Frame(f, bg=CYBER["bg0"])
        btn_frame.pack(fill=tk.X, pady=(10, 0))
        tk.Button(btn_frame, text="🔑 修改密码", font=('Microsoft YaHei UI', 9),
                 bg=CYBER["bg2"], fg=CYBER["text2"], relief=tk.FLAT,
                 padx=14, pady=4, cursor="hand2",
                 command=self._change_password).pack(side=tk.LEFT, padx=(0, 8))
        tk.Button(btn_frame, text="✕ 删除用户", font=('Microsoft YaHei UI', 9),
                 bg="#2a0a0a", fg=CYBER["red"], relief=tk.FLAT,
                 padx=14, pady=4, cursor="hand2",
                 command=self._delete_user).pack(side=tk.LEFT)

    def _build_connections(self):
        f = tk.Frame(self.tab_conn, bg=CYBER["bg0"])
        f.pack(fill=tk.BOTH, expand=True, padx=20, pady=16)

        tk.Label(f, text="活跃连接", font=('Microsoft YaHei UI', 10, 'bold'),
                fg=CYBER["green"], bg=CYBER["bg0"]).pack(anchor=tk.W, pady=(0, 10))

        self.conn_tree = ttk.Treeview(f, columns=("client", "duration"), show="headings",
                                      style="Cyber.Treeview")
        self.conn_tree.heading("client", text="来源地址")
        self.conn_tree.heading("duration", text="在线时长")
        self.conn_tree.column("client", width=400)
        self.conn_tree.column("duration", width=150)

        vsb = ttk.Scrollbar(f, orient=tk.VERTICAL, command=self.conn_tree.yview)
        self.conn_tree.configure(yscrollcommand=vsb.set)

        self.conn_tree.pack(fill=tk.BOTH, expand=True, side=tk.LEFT)
        vsb.pack(side=tk.RIGHT, fill=tk.Y)

        btn_frame = tk.Frame(f, bg=CYBER["bg0"])
        btn_frame.pack(fill=tk.X, pady=(10, 0))
        tk.Button(btn_frame, text="⟳ 刷新", font=('Microsoft YaHei UI', 9),
                 bg=CYBER["bg2"], fg=CYBER["cyan"], relief=tk.FLAT,
                 padx=14, pady=4, cursor="hand2",
                 command=self._refresh_connections).pack(side=tk.LEFT)

    def _build_log(self):
        self.log_text = scrolledtext.ScrolledText(self.tab_log, bg=CYBER["bg1"], fg=CYBER["text2"],
                                                   insertbackground=CYBER["green"],
                                                   font=('Consolas', 9), wrap=tk.WORD,
                                                   relief=tk.FLAT, borderwidth=0,
                                                   padx=10, pady=10)
        self.log_text.pack(fill=tk.BOTH, expand=True, padx=14, pady=14)
        self.log_text.tag_config("green", foreground=CYBER["green"])
        self.log_text.tag_config("red", foreground=CYBER["red"])
        self.log_text.tag_config("cyan", foreground=CYBER["cyan"])
        self.log_text.tag_config("dim", foreground=CYBER["text3"])

    def _build_settings(self):
        f = tk.Frame(self.tab_settings, bg=CYBER["bg0"])
        f.pack(fill=tk.BOTH, expand=True, padx=20, pady=16)

        sections = [
            ("服务端口", str(PORT), "Web 服务监听端口"),
            ("数据目录", str(DATA_DIR), "用户文件存储位置"),
            ("Node.js", NODE_PATH, "Node.js 执行路径"),
        ]

        self.settings_entries = {}
        for i, (label, value, desc) in enumerate(sections):
            card = tk.Frame(f, bg=CYBER["card"], padx=14, pady=12,
                           highlightbackground=CYBER["border"], highlightthickness=1)
            card.pack(fill=tk.X, pady=(0, 8))

            tk.Label(card, text=label, font=('Microsoft YaHei UI', 10, 'bold'),
                    fg=CYBER["green"], bg=CYBER["card"]).pack(anchor=tk.W)
            tk.Label(card, text=desc, font=('Microsoft YaHei UI', 8),
                    fg=CYBER["text3"], bg=CYBER["card"]).pack(anchor=tk.W, pady=(2, 6))

            entry = tk.Entry(card, bg=CYBER["bg2"], fg=CYBER["text"],
                            insertbackground=CYBER["green"], relief=tk.FLAT,
                            font=('Consolas', 10), width=50,
                            highlightbackground=CYBER["border"], highlightthickness=1)
            entry.insert(0, value)
            entry.pack(anchor=tk.W, ipady=6, fill=tk.X)
            self.settings_entries[label] = entry

        # 按钮
        btn_frame = tk.Frame(f, bg=CYBER["bg0"])
        btn_frame.pack(fill=tk.X, pady=(14, 0))
        tk.Button(btn_frame, text="💾 保存设置（重启生效）", font=('Microsoft YaHei UI', 10, 'bold'),
                 bg=CYBER["greendim"], fg=CYBER["green"],
                 activebackground=CYBER["green"], activeforeground="#000",
                 relief=tk.FLAT, padx=20, pady=8, cursor="hand2",
                 command=self._save_settings).pack(side=tk.LEFT)

    # ── 操作 ──
    def _start(self):
        ok, msg = start_server()
        if ok:
            self.btn_start.config(state=tk.DISABLED)
            self.btn_stop.config(state=tk.NORMAL)
            self.lb_status_dot.config(fg=CYBER["green"])
            self.lb_status.config(text="运行中", fg=CYBER["green"])
        else:
            messagebox.showerror("启动失败", msg)

    def _stop(self):
        ok, msg = stop_server()
        if ok:
            self.btn_start.config(state=tk.NORMAL)
            self.btn_stop.config(state=tk.DISABLED)
            self.lb_status_dot.config(fg=CYBER["red"])
            self.lb_status.config(text="已停止", fg=CYBER["red"])
        else:
            messagebox.showwarning("停止", msg)
        self._update_dashboard()
        self._update_monitor()

    def _add_user(self):
        user = self.entry_newuser.get().strip()
        pwd = self.entry_newpass.get().strip()
        if not user or not pwd:
            messagebox.showwarning("提示", "请填写用户名和密码")
            return
        # 服务器运行时通过 API 添加（同步内存 + 创建目录），否则直接写文件
        if server_proc and server_proc.poll() is None:
            try:
                r = requests.post(f"http://127.0.0.1:{PORT}/api/admin/adduser",
                                  json={"user": user, "pass": pwd},
                                  headers=_admin_headers(), timeout=5)
                d = r.json()
                if not d.get("ok"):
                    messagebox.showwarning("提示", d.get("err", "添加失败"))
                    return
            except Exception as e:
                messagebox.showerror("错误", f"无法连接服务器：{e}")
                return
        else:
            users = load_users()
            if user in users:
                messagebox.showwarning("提示", "用户已存在")
                return
            users[user] = pwd
            save_users(users)
            (DATA_DIR / user).mkdir(parents=True, exist_ok=True)
        self.entry_newuser.delete(0, tk.END)
        self.entry_newpass.delete(0, tk.END)
        self._refresh_users()

    def _delete_user(self):
        sel = self.users_tree.selection()
        if not sel:
            messagebox.showwarning("提示", "请选择一个用户")
            return
        username = self.users_tree.item(sel[0], "values")[0]
        if username == "zh208522":
            messagebox.showwarning("提示", "不能删除管理员")
            return
        if not messagebox.askyesno("确认", f"确定删除用户 {username}？"):
            return
        if server_proc and server_proc.poll() is None:
            try:
                r = requests.post(f"http://127.0.0.1:{PORT}/api/admin/deluser",
                                  json={"user": username},
                                  headers=_admin_headers(), timeout=5)
                d = r.json()
                if not d.get("ok"):
                    messagebox.showwarning("提示", d.get("err", "删除失败"))
                    return
            except Exception as e:
                messagebox.showerror("错误", f"无法连接服务器：{e}")
                return
        else:
            users = load_users()
            users.pop(username, None)
            save_users(users)
        self._refresh_users()

    def _change_password(self):
        sel = self.users_tree.selection()
        if not sel:
            messagebox.showwarning("提示", "请选择一个用户")
            return
        username = self.users_tree.item(sel[0], "values")[0]

        # 简单弹窗
        dlg = tk.Toplevel(self.root)
        dlg.title("修改密码")
        dlg.geometry("300x140")
        dlg.configure(bg=CYBER["card"])
        dlg.resizable(False, False)

        tk.Label(dlg, text=f"修改 {username} 的密码", bg=CYBER["card"],
                fg=CYBER["text"], font=('Microsoft YaHei UI', 10)).pack(pady=(12, 8))

        pw_entry = tk.Entry(dlg, bg=CYBER["bg2"], fg=CYBER["text"],
                           insertbackground=CYBER["green"], relief=tk.FLAT,
                           font=('Microsoft YaHei UI', 10), width=25,
                           highlightbackground=CYBER["border"], highlightthickness=1)
        pw_entry.pack(pady=(0, 10), ipady=4)
        pw_entry.focus()

        def do_save():
            pwd = pw_entry.get().strip()
            if not pwd:
                messagebox.showwarning("提示", "请输入新密码", parent=dlg)
                return
            if server_proc and server_proc.poll() is None:
                try:
                    r = requests.post(f"http://127.0.0.1:{PORT}/api/admin/chpass",
                                      json={"user": username, "pass": pwd},
                                      headers=_admin_headers(), timeout=5)
                    d = r.json()
                    if not d.get("ok"):
                        messagebox.showwarning("提示", d.get("err", "修改失败"), parent=dlg)
                        return
                except Exception as e:
                    messagebox.showerror("错误", f"无法连接服务器：{e}", parent=dlg)
                    return
            else:
                users = load_users()
                users[username] = pwd
                save_users(users)
            dlg.destroy()

        btn_frame = tk.Frame(dlg, bg=CYBER["card"])
        btn_frame.pack()
        tk.Button(btn_frame, text="取消", bg=CYBER["bg2"], fg=CYBER["text2"],
                 relief=tk.FLAT, padx=14, pady=3, command=dlg.destroy).pack(side=tk.LEFT, padx=4)
        tk.Button(btn_frame, text="确定", bg=CYBER["greendim"], fg=CYBER["green"],
                 relief=tk.FLAT, padx=14, pady=3, command=do_save).pack(side=tk.LEFT, padx=4)

    def _refresh_connections(self):
        self._update_connections()

    def _save_settings(self):
        port_str = self.settings_entries["服务端口"].get().strip()
        try:
            port_val = int(port_str)
            if not (1 <= port_val <= 65535):
                raise ValueError
        except ValueError:
            messagebox.showerror("错误", "端口必须是 1-65535 的整数")
            return
        data_dir_str = self.settings_entries["数据目录"].get().strip()
        node_path_str = self.settings_entries["Node.js"].get().strip()
        config = {"port": str(port_val), "data_dir": data_dir_str, "node_path": node_path_str}
        try:
            CFG_FILE.write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding='utf-8')
        except Exception as e:
            messagebox.showerror("错误", f"保存配置失败: {e}")
            return
        messagebox.showinfo("提示", "设置已保存。修改端口/数据目录/Node.js 路径后，需重启管理端生效。")

    def _on_close(self):
        if server_proc and server_proc.poll() is None:
            if messagebox.askyesno("确认", "服务器仍在运行，确定要关闭管理端吗？\n\n服务器将继续在后台运行。"):
                pass
            else:
                return
        stop_event.set()
        self.root.destroy()
        os._exit(0)

    # ── 定时刷新 ──
    def _start_monitor(self):
        for fn in (self._update_dashboard, self._update_monitor,
                   self._update_log, self._refresh_users, self._update_connections):
            try: fn()
            except Exception as e: log(f"[错误] {fn.__name__}: {e}")
        self.root.after(2000, self._poll)

    def _poll(self):
        if not self.root.winfo_exists():
            return
        try: fetch_stats()
        except Exception as e: log(f"[错误] fetch_stats: {e}")
        try: self._update_dashboard()
        except Exception as e: log(f"[错误] _update_dashboard: {e}")
        try: self._update_monitor()
        except Exception as e: log(f"[错误] _update_monitor: {e}")
        try: self._update_log()
        except Exception as e: log(f"[错误] _update_log: {e}")
        try:
            if self.notebook.index(self.notebook.select()) == 3:
                self._update_connections()
        except Exception as e: log(f"[错误] _update_connections: {e}")
        self.root.after(2000, self._poll)

    def _update_dashboard(self):
        try:
            s = stats
            status = s.get("status", "stopped")

            # 状态点
            if status == "running":
                if not is_server_running():
                    # 检查本地进程
                    if server_proc and server_proc.poll() is None:
                        pass
                    else:
                        status = "stopped"

            self.dash_cards["端口"].config(text=str(PORT))
            self.dash_cards["PID"].config(text=str(s.get("pid", 0)))
            self.dash_cards["运行时间"].config(text=s.get("uptime", "-"))
            self.dash_cards["内存占用"].config(text=s.get("mem", "-"))
            self.dash_cards["连接数"].config(text=str(s.get("conns", 0)))

            # 内存进度条
            pct = float(s.get("mem_pct", "0") or "0")
            cw = self.dash_bar_canvas.winfo_width()
            if cw > 10:
                self.dash_bar_canvas.coords(self.dash_bar, 0, 0, cw * pct / 100, 8)
                color = CYBER["green"] if pct < 60 else (CYBER["amber"] if pct < 85 else CYBER["red"])
                self.dash_bar_canvas.itemconfig(self.dash_bar, fill=color)

            # 更新按钮状态
            running = (server_proc and server_proc.poll() is None) or status == "running"
            if running:
                self.btn_start.config(state=tk.DISABLED)
                self.btn_stop.config(state=tk.NORMAL)
                self.lb_status_dot.config(fg=CYBER["green"])
                self.lb_status.config(text="运行中", fg=CYBER["green"])
            else:
                self.btn_start.config(state=tk.NORMAL)
                self.btn_stop.config(state=tk.DISABLED)
                self.lb_status_dot.config(fg=CYBER["red"])
                self.lb_status.config(text="未运行", fg=CYBER["red"])

            # 更新用户概览
            self._update_dash_users()
        except:
            pass

    def _update_dash_users(self):
        for w in self.user_usage_frame.winfo_children():
            w.destroy()

        users = get_user_storage()
        if not users:
            tk.Label(self.user_usage_frame, text="无用户数据", fg=CYBER["text3"],
                    bg=CYBER["bg0"]).pack()
            return

        for u in users:
            row = tk.Frame(self.user_usage_frame, bg=CYBER["bg0"])
            row.pack(fill=tk.X, pady=2)

            tag = " [管]" if u["is_admin"] else ""
            tk.Label(row, text=f"▸ {u['name']}{tag}", font=('Microsoft YaHei UI', 10),
                    fg=CYBER["text"], bg=CYBER["bg0"], width=14, anchor=tk.W).pack(side=tk.LEFT)

            sz = self._fmt_size(u["size"])
            tk.Label(row, text=sz, font=('Consolas', 9),
                    fg=CYBER["text3"], bg=CYBER["bg0"], width=12, anchor=tk.E).pack(side=tk.LEFT)

            # 迷你进度条
            total = sum(x["size"] for x in users)
            pct = (u["size"] / total * 100) if total > 0 else 0
            bar = tk.Canvas(row, height=6, bg=CYBER["bg2"], highlightthickness=0, bd=0, width=120)
            bar.pack(side=tk.LEFT, padx=(8, 0))
            bar.create_rectangle(0, 0, pct * 1.2, 6, fill=CYBER["green"], width=0)

    def _update_monitor(self):
        info = get_sys_info()
        if not info:
            self.mon_sys.config(text="无法获取系统信息")
            return

        mem_fmt = self._fmt_size
        text = (
            f"系统内存:  {mem_fmt(info['mem_used'])} / {mem_fmt(info['mem_total'])}  "
            f"({info['mem_pct']:.1f}%)\n"
            f"云盘磁盘:  {mem_fmt(info['disk_used'])} / {mem_fmt(info['disk_total'])}  "
            f"({info['disk_pct']:.1f}%)\n"
            f"Node PID:  {info['node_pid'] or '-'}"
        )
        self.mon_sys.config(text=text)

        # CPU bar
        cw = self.mon_cpu_canvas.winfo_width()
        if cw > 10:
            self.mon_cpu_canvas.coords(self.mon_cpu_bar, 0, 0, cw * info["cpu"] / 100, 12)
            self.mon_cpu_pct.config(text=f"CPU {info['cpu']:.1f}%")

        # Memory bar
        cw = self.mon_mem_canvas.winfo_width()
        if cw > 10:
            self.mon_mem_canvas.coords(self.mon_mem_bar, 0, 0, cw * info["mem_pct"] / 100, 12)
            self.mon_mem_pct.config(text=f"内存 {info['mem_pct']:.1f}%")

        # Disk bar
        cw = self.mon_disk_canvas.winfo_width()
        if cw > 10:
            self.mon_disk_canvas.coords(self.mon_disk_bar, 0, 0, cw * info["disk_pct"] / 100, 12)
            self.mon_disk_pct.config(text=f"磁盘 {info['disk_pct']:.1f}%")

    def _update_log(self):
        self.log_text.delete(1.0, tk.END)
        for line in log_buffer[-200:]:
            if not isinstance(line, str):
                continue
            if "[错误]" in line or "error" in line.lower():
                self.log_text.insert(tk.END, line + "\n", "red")
            elif "[系统]" in line or "启动" in line or "已停止" in line:
                self.log_text.insert(tk.END, line + "\n", "green")
            elif "端口" in line or "http" in line.lower():
                self.log_text.insert(tk.END, line + "\n", "cyan")
            else:
                self.log_text.insert(tk.END, line + "\n", "dim")
        self.log_text.see(tk.END)

    def _refresh_users(self):
        self.users_tree.delete(*self.users_tree.get_children())
        users = get_user_storage()
        for u in users:
            sz = self._fmt_size(u["size"])
            perm = "管理员" if u["is_admin"] else "普通用户"
            self.users_tree.insert("", tk.END, values=(u["name"], sz, perm))

    def _update_connections(self):
        self.conn_tree.delete(*self.conn_tree.get_children())
        conns = get_active_connections()
        if not conns:
            self.conn_tree.insert("", tk.END, values=("暂无活跃连接", ""))
        else:
            for c in conns:
                self.conn_tree.insert("", tk.END, values=(c.get("client", ""), c.get("duration", "")))

    @staticmethod
    def _fmt_size(n):
        if n == 0:
            return "0 B"
        for u in ["B", "KB", "MB", "GB", "TB"]:
            if n < 1024:
                return f"{n:.1f} {u}" if u != "B" else f"{n} B"
            n /= 1024
        return f"{n:.1f} PB"

# ═══════════════════════════════════════════════════════
# Main
# ═══════════════════════════════════════════════════════
def main():
    if not find_node():
        messagebox.showerror("错误", "未找到 Node.js，请先安装 Node.js\n\nhttps://nodejs.org")
        sys.exit(1)

    # 确保数据目录存在
    DATA_DIR.mkdir(parents=True, exist_ok=True)

    root = tk.Tk()
    app = CloudDriveApp(root)

    # 开机自启动检查
    # 如果 server.js 在同一目录，自动启动
    if SERVER_JS.exists():
        root.after(500, lambda: app._start())

    root.mainloop()

if __name__ == "__main__":
    main()
