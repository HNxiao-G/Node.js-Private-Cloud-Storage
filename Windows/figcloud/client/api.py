"""桌面客户端使用的云盘 HTTP API。"""

from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path
from typing import Callable, Iterable
from urllib.parse import urlsplit, urlunsplit

import requests

from ..version import APP_VERSION


class ClientError(Exception):
    pass


class SessionExpired(ClientError):
    pass


def normalize_server(text: str, default_port: int | None = None) -> str:
    value = (text or "").strip()
    if not value:
        raise ClientError("请输入服务器地址")
    if not re.match(r"^https?://", value, re.IGNORECASE):
        value = "http://" + value
    parsed = urlsplit(value)
    if not parsed.hostname:
        raise ClientError("服务器地址无效")
    scheme = (parsed.scheme or "http").lower()
    try:
        if parsed.port is not None:
            port = parsed.port
        elif scheme == "https":
            port = 443
        elif default_port is not None:
            port = int(default_port)
        else:
            port = 8080
    except ValueError as error:
        raise ClientError(f"服务器端口无效：{error}") from error
    host = parsed.hostname
    if ":" in host and not host.startswith("["):
        host = f"[{host}]"
    netloc = f"{host}:{port}"
    return urlunsplit((parsed.scheme or "http", netloc, "", "", "")).rstrip("/")


def safe_filename(name: str) -> str:
    value = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", str(name or "")).strip()
    if not value or value in {".", ".."}:
        value = "download"
    return value[:180]


class CloudClient:
    def __init__(self, server: str) -> None:
        self.server = normalize_server(server)
        self.username = ""
        self.session = requests.Session()
        self.session.trust_env = False
        self.session.headers.update({"User-Agent": f"FIGCloudClient/{APP_VERSION}"})

    # ── 基础 ──
    def _url(self, route: str) -> str:
        return self.server + route

    def close(self) -> None:
        try:
            self.session.close()
        except Exception:
            pass

    def session_token(self) -> str:
        return self.session.cookies.get("session") or ""

    def set_session_token(self, token: str) -> None:
        self.session.cookies.clear()
        token = (token or "").strip()
        if not token:
            return
        host = urlsplit(self.server).hostname or ""
        self.session.cookies.set("session", token, domain=host, path="/")

    def is_alive(self, timeout: float = 5) -> bool:
        try:
            response = self.session.get(self._url("/login"), timeout=timeout)
            return response.status_code == 200
        except requests.RequestException:
            return False

    def _json(self, response: requests.Response) -> dict:
        try:
            data = response.json()
            return data if isinstance(data, dict) else {}
        except ValueError:
            return {}

    def _raise_http(self, response: requests.Response) -> None:
        if response.status_code == 401:
            raise SessionExpired("登录已失效，请重新登录")
        data = self._json(response)
        message = str(data.get("err") or "")
        if not message:
            message = f"服务器返回错误（HTTP {response.status_code}）"
        raise ClientError(message)

    # ── 登录 ──
    def login(self, username: str, password: str) -> None:
        username = (username or "").strip()
        if not username or not password:
            raise ClientError("请输入用户名和密码")
        try:
            response = self.session.post(
                self._url("/login"),
                data={"user": username, "password": password},
                timeout=(6, 20),
                allow_redirects=True,
            )
        except requests.RequestException as error:
            raise ClientError(f"无法连接服务器：{error}") from error

        page = response.text or ""
        if "尝试次数过多" in page:
            raise ClientError("尝试次数过多，请稍后再试")
        if "用户名或密码错误" in page:
            raise ClientError("用户名或密码错误")
        if response.status_code >= 500:
            raise ClientError(f"服务器异常（HTTP {response.status_code}）")

        try:
            probe = self.session.get(
                self._url("/api/ls"),
                params={"path": "/", "limit": 1},
                timeout=(6, 20),
            )
        except requests.RequestException as error:
            raise ClientError(f"无法连接服务器：{error}") from error

        if probe.status_code == 200:
            data = self._json(probe)
            if data.get("ok"):
                self.username = username
                return
        if probe.status_code in (401, 403):
            raise ClientError("用户名或密码错误")
        raise ClientError("登录失败，请检查服务器地址和账户")

    def restore_session(self, token: str) -> bool:
        if not token:
            return False
        self.set_session_token(token)
        try:
            response = self.session.get(
                self._url("/api/ls"),
                params={"path": "/", "limit": 1},
                timeout=(6, 20),
            )
        except requests.RequestException as error:
            raise ClientError(f"无法连接服务器：{error}") from error
        if response.status_code == 200 and self._json(response).get("ok"):
            return True
        self.set_session_token("")
        return False

    def logout(self) -> None:
        try:
            self.session.get(self._url("/logout"), timeout=(5, 10), allow_redirects=False)
        except requests.RequestException:
            pass
        self.session.cookies.clear()
        self.username = ""

    # ── 文件列表与管理 ──
    def list_dir(self, path: str, sort: str, order: str, page: int, limit: int) -> dict:
        try:
            response = self.session.get(
                self._url("/api/ls"),
                params={
                    "path": path,
                    "sort": sort,
                    "order": order,
                    "page": page,
                    "limit": limit,
                },
                timeout=(6, 30),
            )
        except requests.RequestException as error:
            raise ClientError(f"无法连接服务器：{error}") from error
        if response.status_code != 200:
            self._raise_http(response)
        data = self._json(response)
        if not data.get("ok"):
            raise SessionExpired("登录已失效，请重新登录") if response.status_code in (401, 403) else ClientError(
                str(data.get("err") or "读取目录失败")
            )
        return data

    def _post(self, route: str, payload: dict) -> dict:
        try:
            response = self.session.post(self._url(route), json=payload, timeout=(6, 60))
        except requests.RequestException as error:
            raise ClientError(f"无法连接服务器：{error}") from error
        if response.status_code != 200:
            self._raise_http(response)
        data = self._json(response)
        if not data.get("ok"):
            raise ClientError(str(data.get("err") or "操作失败"))
        return data

    def mkdir(self, path: str, name: str) -> None:
        self._post("/api/mkdir", {"path": path, "name": name})

    def rename(self, path: str, old: str, new: str) -> None:
        self._post("/api/rename", {"path": path, "old": old, "new": new})

    def delete(self, path: str) -> None:
        self._post("/api/del", {"path": path})

    def batch_delete(self, path: str, names: list[str]) -> int:
        data = self._post("/api/bdel", {"path": path, "names": names})
        return int(data.get("count") or 0)

    # ── 上传 / 下载 ──
    def upload_files(
        self,
        path: str,
        items: Iterable[tuple[Path, str]],
        progress: Callable[[int, int, str], None] | None = None,
    ) -> tuple[int, list[str]]:
        items = list(items)
        total = len(items)
        count = 0
        errors: list[str] = []
        for index, (file_path, relative_name) in enumerate(items):
            name = relative_name or file_path.name
            if progress:
                progress(index, total, name)
            try:
                with Path(file_path).open("rb") as handle:
                    response = self.session.post(
                        self._url("/upload"),
                        params={"path": path},
                        files={"files": (name, handle, "application/octet-stream")},
                        timeout=(10, 1800),
                    )
            except requests.RequestException as error:
                errors.append(f"{name}: {error}")
                continue
            if response.status_code == 401:
                raise SessionExpired("登录已失效，请重新登录")
            try:
                data = self._json(response)
            except Exception:
                data = {}
            if response.status_code == 200 and data.get("ok"):
                count += int(data.get("count") or 0)
                for error in data.get("errors") or []:
                    errors.append(str(error))
            else:
                errors.append(f"{name}: {data.get('err') or '上传失败'}")
        if progress:
            progress(total, total, "完成")
        return count, errors

    def _stream_to_file(
        self,
        route: str,
        params: dict,
        destination: Path,
        progress: Callable[[int, int], None] | None = None,
    ) -> None:
        try:
            response = self.session.get(
                self._url(route),
                params=params,
                stream=True,
                timeout=(10, 120),
            )
        except requests.RequestException as error:
            raise ClientError(f"无法连接服务器：{error}") from error
        if response.status_code == 401:
            raise SessionExpired("登录已失效，请重新登录")
        if response.status_code != 200:
            try:
                data = response.json()
                message = str(data.get("err") or "")
            except ValueError:
                message = ""
            raise ClientError(message or f"下载失败（HTTP {response.status_code}）")

        destination = Path(destination)
        destination.parent.mkdir(parents=True, exist_ok=True)
        total = int(response.headers.get("Content-Length") or 0)
        handle, temp_name = tempfile.mkstemp(prefix=destination.name + ".", suffix=".part", dir=str(destination.parent))
        downloaded = 0
        try:
            with os.fdopen(handle, "wb") as output:
                for chunk in response.iter_content(chunk_size=128 * 1024):
                    if not chunk:
                        continue
                    output.write(chunk)
                    downloaded += len(chunk)
                    if progress:
                        progress(downloaded, total)
            os.replace(temp_name, destination)
        except Exception:
            try:
                os.unlink(temp_name)
            except OSError:
                pass
            raise

    def download(
        self,
        path: str,
        destination: Path,
        progress: Callable[[int, int], None] | None = None,
    ) -> None:
        self._stream_to_file("/dl", {"path": path}, destination, progress)

    def download_zip(
        self,
        path: str,
        names: list[str],
        destination: Path,
        progress: Callable[[int, int], None] | None = None,
    ) -> None:
        self._stream_to_file(
            "/api/zip",
            {"path": path, "names": "\n".join(names)},
            destination,
            progress,
        )

    def fetch_preview(self, path: str, max_bytes: int = 24 * 1024 * 1024) -> tuple[bytes, str]:
        try:
            response = self.session.get(
                self._url("/preview"),
                params={"path": path},
                stream=True,
                timeout=(10, 60),
            )
        except requests.RequestException as error:
            raise ClientError(f"无法连接服务器：{error}") from error
        if response.status_code == 401:
            raise SessionExpired("登录已失效，请重新登录")
        if response.status_code != 200:
            raise ClientError(f"预览失败（HTTP {response.status_code}）")
        chunks: list[bytes] = []
        size = 0
        for chunk in response.iter_content(chunk_size=128 * 1024):
            if not chunk:
                continue
            size += len(chunk)
            if size > max_bytes:
                raise ClientError("文件过大，请下载后查看")
            chunks.append(chunk)
        return b"".join(chunks), response.headers.get("Content-Type") or ""

    def download_temp(self, path: str, name: str) -> Path:
        folder = Path(tempfile.gettempdir()) / "FIGCloudClient"
        folder.mkdir(parents=True, exist_ok=True)
        destination = folder / safe_filename(name)
        counter = 1
        while destination.exists():
            destination = folder / f"{safe_filename(name)}.{counter}"
            counter += 1
        self.download(path, destination)
        return destination
