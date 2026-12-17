"""服务端进程生命周期与本地管理 API 封装。"""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import psutil
import requests

from .config import AppConfig
from .logbus import LogBus
from .nodeutil import find_node
from .paths import server_entry, server_root
from .version import APP_VERSION

NO_WINDOW = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0


class ServerManager:
    def __init__(self, config: AppConfig, logs: LogBus) -> None:
        self.config = config
        self.logs = logs
        self._lock = threading.RLock()
        self._proc: subprocess.Popen[str] | None = None
        self._stopping = False
        self._external = False
        self._stats: dict[str, Any] = self._empty_stats()
        self._session = requests.Session()
        self._session.trust_env = False

    @staticmethod
    def _empty_stats() -> dict[str, Any]:
        return {
            "status": "stopped",
            "pid": 0,
            "uptime": "-",
            "mem": "-",
            "mem_pct": "0",
            "conns": 0,
            "version": APP_VERSION,
            "port": "-",
            "data_dir": "-",
            "admin": "-",
        }

    # ── 基础状态 ──
    @property
    def process(self) -> subprocess.Popen[str] | None:
        with self._lock:
            return self._proc

    @property
    def external(self) -> bool:
        with self._lock:
            return self._external

    def stats(self) -> dict[str, Any]:
        with self._lock:
            return dict(self._stats)

    def is_owned_process_alive(self) -> bool:
        proc = self.process
        return bool(proc and proc.poll() is None)

    def is_running(self) -> bool:
        return self.is_owned_process_alive() or self.health() is not None

    # ── HTTP ──
    def _url(self, route: str) -> str:
        return f"http://127.0.0.1:{self.config.port}{route}"

    def _headers(self) -> dict[str, str]:
        return {"X-Admin-Token": self.config.admin_token}

    def health(self, timeout: float = 1.2) -> dict[str, Any] | None:
        try:
            response = self._session.get(self._url("/api/proc"), headers=self._headers(), timeout=timeout)
        except requests.RequestException:
            return None
        if response.status_code != 200:
            return None
        try:
            data = response.json()
        except ValueError:
            return None
        return data if isinstance(data, dict) and data.get("ok") else None

    def refresh(self) -> dict[str, Any]:
        """非阻塞状态刷新；由后台线程调用，避免卡住界面。"""
        data = self.health()
        with self._lock:
            if data:
                self._external = not self.is_owned_process_alive()
                self._apply_stats(data, running=True)
            elif self.is_owned_process_alive():
                self._stats["status"] = "running"
                self._stats["pid"] = self._proc.pid if self._proc else 0
            else:
                self._external = False
                self._stats = self._empty_stats()
                self._stats["port"] = self.config.port
            return dict(self._stats)

    def _apply_stats(self, data: dict[str, Any], running: bool) -> None:
        self._stats.update(
            {
                "status": "running" if running else "stopped",
                "pid": int(data.get("pid") or 0),
                "uptime": data.get("uptime") or "-",
                "mem": data.get("memRSS") or "-",
                "mem_pct": str(data.get("memPercent") or "0"),
                "conns": int(data.get("conns") or 0),
                "version": data.get("version") or APP_VERSION,
                "port": data.get("port") or self.config.port,
                "data_dir": data.get("dataDir") or str(self.config.data_dir),
                "admin": data.get("admin") or self.config.admin_user,
            }
        )

    # ── 启动 / 停止 ──
    def start(self, timeout: float = 10.0) -> tuple[bool, str]:
        with self._lock:
            if self.is_owned_process_alive():
                return False, "服务已在运行"

        existing = self.health()
        if existing:
            with self._lock:
                self._external = True
                self._apply_stats(existing, running=True)
            self.logs.add("[系统] 已连接到正在运行的服务")
            return True, "已连接到运行中的服务"

        node = find_node(self.config.node_path)
        if not node:
            return False, "未找到 Node.js，请先安装 Node.js 16 或更高版本"
        if not node.supported:
            return False, f"Node.js 版本过低（{node.version}），需要 16 或更高版本"
        entry = server_entry()
        if not entry.is_file():
            return False, f"缺少服务端文件：{entry}"

        try:
            self.config.data_dir.mkdir(parents=True, exist_ok=True)
        except OSError as error:
            return False, f"无法创建数据目录：{error}"

        env = os.environ.copy()
        env["CLOUD_ROOT"] = str(self.config.data_dir)
        env["CLOUD_PORT"] = str(self.config.port)
        env["CLOUD_ADMIN"] = self.config.admin_user
        env["CLOUD_ADMIN_TOKEN"] = self.config.admin_token
        env["CLOUD_NODE"] = node.path
        env["CLOUD_NAME"] = self.config.server_name
        env["CLOUD_INTERNAL_URL"] = self.config.internal_url
        env["CLOUD_EXTERNAL_URL"] = self.config.external_url
        env["CLOUD_DISCOVERY_PORT"] = str(self.config.discovery_port)
        env["CLOUD_VERSION"] = APP_VERSION

        try:
            proc = subprocess.Popen(
                [node.path, str(entry)],
                cwd=str(server_root()),
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
                encoding="utf-8",
                errors="replace",
                creationflags=NO_WINDOW,
            )
        except OSError as error:
            return False, f"启动服务失败：{error}"

        with self._lock:
            self._proc = proc
            self._external = False
            self._stopping = False
            self._stats = self._empty_stats()
            self._stats["status"] = "starting"
            self._stats["pid"] = proc.pid
            self._stats["port"] = self.config.port
        self.logs.add(f"[系统] 正在启动服务 (PID {proc.pid})")
        threading.Thread(target=self._reader, args=(proc,), daemon=True).start()

        ok, message = self._wait_healthy(proc, timeout)
        if not ok:
            self.stop()
            return False, message
        return True, f"服务已启动 (PID {proc.pid})"

    def _wait_healthy(self, proc: subprocess.Popen[str], timeout: float) -> tuple[bool, str]:
        deadline = time.time() + timeout
        while time.time() < deadline:
            if proc.poll() is not None:
                break
            data = self.health(timeout=0.8)
            if data:
                with self._lock:
                    self._apply_stats(data, running=True)
                return True, "服务已启动"
            time.sleep(0.2)

        if proc.poll() is None:
            return False, "服务启动超时，请查看「实时日志」中的错误信息"

        detail = "；".join(self.logs.snapshot()[-3:])
        if "端口" in detail and "占用" in detail:
            return False, f"端口 {self.config.port} 已被占用，请在「设置」中更换端口"
        if detail:
            return False, f"服务启动失败：{detail}"
        return False, "服务启动失败，请查看「实时日志」"

    def _reader(self, proc: subprocess.Popen[str]) -> None:
        try:
            stream = proc.stdout
            if stream is None:
                return
            for line in iter(stream.readline, ""):
                if not line:
                    break
                self.logs.add(line.rstrip("\r\n"))
        except (OSError, ValueError):
            pass
        finally:
            try:
                code = proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                code = -1
            self.logs.add(f"[系统] 服务进程已退出（代码 {code}）")
            with self._lock:
                if self._proc is proc:
                    self._proc = None
                    self._external = False
                    if not self._stopping:
                        self._stats = self._empty_stats()
                        self._stats["port"] = self.config.port

    def stop(self) -> tuple[bool, str]:
        with self._lock:
            proc = self._proc
            external = self._external
            self._stopping = True

        if external:
            data = self.health() or self.stats()
            pid = int(data.get("pid") or 0)
            if pid and pid != os.getpid():
                try:
                    process = psutil.Process(pid)
                    if process.name().lower() not in {"node.exe", "node"}:
                        return False, "无法确认运行中的服务进程，请手动结束"
                    process.terminate()
                    try:
                        process.wait(timeout=5)
                    except psutil.TimeoutExpired:
                        process.kill()
                except (psutil.Error, OSError) as error:
                    return False, f"停止外部服务失败：{error}"
            with self._lock:
                self._external = False
                self._stats = self._empty_stats()
                self._stats["port"] = self.config.port
            self.logs.add("[系统] 已停止服务")
            return True, "服务已停止"

        if not proc or proc.poll() is not None:
            with self._lock:
                self._proc = None
                self._external = False
                self._stats = self._empty_stats()
                self._stats["port"] = self.config.port
            return False, "服务未运行"

        self.logs.add("[系统] 正在停止服务…")
        try:
            if sys.platform == "win32":
                proc.terminate()
            else:
                proc.send_signal(signal.SIGTERM)
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=3)
        except (OSError, subprocess.SubprocessError) as error:
            return False, f"停止失败：{error}"
        finally:
            with self._lock:
                if self._proc is proc:
                    self._proc = None
                self._external = False
                self._stats = self._empty_stats()
                self._stats["port"] = self.config.port
            self.logs.add("[系统] 服务已停止")
        return True, "服务已停止"

    def restart(self) -> tuple[bool, str]:
        self.stop()
        time.sleep(0.6)
        return self.start()

    # ── 管理接口 ──
    def _post(self, route: str, payload: dict[str, Any]) -> tuple[bool, str]:
        try:
            response = self._session.post(
                self._url(route),
                json=payload,
                headers=self._headers(),
                timeout=8,
            )
        except requests.RequestException as error:
            return False, f"无法连接服务：{error}"
        try:
            data = response.json()
        except ValueError:
            return False, "服务响应异常"
        if response.status_code == 200 and data.get("ok"):
            return True, ""
        return False, str(data.get("err") or f"操作失败（HTTP {response.status_code}）")

    def add_user(self, username: str, password: str) -> tuple[bool, str]:
        return self._post("/api/admin/adduser", {"user": username, "pass": password})

    def delete_user(self, username: str) -> tuple[bool, str]:
        return self._post("/api/admin/deluser", {"user": username})

    def change_password(self, username: str, password: str) -> tuple[bool, str]:
        return self._post("/api/admin/chpass", {"user": username, "pass": password})

    def get_connections(self) -> list[dict[str, str]]:
        try:
            response = self._session.get(self._url("/api/ps"), headers=self._headers(), timeout=4)
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, list):
                    return data
        except (requests.RequestException, ValueError):
            pass
        return []

    def get_sizes(self) -> dict[str, str]:
        try:
            response = self._session.get(self._url("/api/sizes"), headers=self._headers(), timeout=8)
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, dict) and data.get("ok"):
                    return {str(k): str(v) for k, v in (data.get("sizes") or {}).items() if v}
        except (requests.RequestException, ValueError):
            pass
        return {}
