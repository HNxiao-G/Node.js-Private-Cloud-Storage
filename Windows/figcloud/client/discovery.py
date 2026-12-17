"""局域网 FIG 云盘服务自动发现（UDP 广播）。"""

from __future__ import annotations

import json
import socket
import time

DISCOVERY_PORT = 8098
REQUEST = {"app": "FIGCloud", "action": "discover"}


def _url_rank(url: str) -> int:
    if "127.0.0.1" in url or "localhost" in url:
        return 9
    if "192.168." in url:
        return 0
    if "://10." in url:
        return 1
    if "://172." in url:
        return 2
    return 5


def _broadcast_targets() -> list[str]:
    targets = {"255.255.255.255", "127.0.0.1"}
    try:
        hostname = socket.gethostname()
        for ip in socket.gethostbyname_ex(hostname)[2]:
            if ip.startswith("127."):
                continue
            parts = ip.split(".")
            if len(parts) == 4:
                targets.add(".".join(parts[:3] + ["255"]))
    except OSError:
        pass
    return list(targets)


def discover_servers(timeout: float = 1.8, port: int = DISCOVERY_PORT) -> list[dict]:
    payload = json.dumps(REQUEST, ensure_ascii=False).encode("utf-8")
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    sock.bind(("", 0))
    sock.settimeout(0.35)
    results: dict[tuple, dict] = {}
    try:
        targets = _broadcast_targets()
        for _ in range(2):
            for target in targets:
                try:
                    sock.sendto(payload, (target, port))
                except OSError:
                    continue
            time.sleep(0.12)

        deadline = time.time() + max(0.5, timeout)
        while time.time() < deadline:
            try:
                data, address = sock.recvfrom(65535)
            except socket.timeout:
                continue
            except OSError:
                break
            try:
                info = json.loads(data.decode("utf-8"))
            except (ValueError, UnicodeDecodeError):
                continue
            if not isinstance(info, dict) or info.get("app") != "FIGCloud":
                continue
            internal = str(info.get("internalUrl") or "").strip()
            if not internal:
                internal = f"http://{address[0]}:{info.get('port') or 8080}"
            external = str(info.get("externalUrl") or "").strip()
            name = str(info.get("name") or "FIG 云盘")
            hostname = str(info.get("hostname") or address[0])
            key = (name, hostname, str(info.get("port") or 8080), external, str(info.get("version") or ""))
            candidate = {
                "name": name,
                "hostname": hostname,
                "version": str(info.get("version") or ""),
                "internal_url": internal,
                "external_url": external,
                "port": int(info.get("port") or 8080),
                "source": address[0],
            }
            existing = results.get(key)
            if existing is None or _url_rank(internal) < _url_rank(existing["internal_url"]):
                results[key] = candidate
        return sorted(results.values(), key=lambda item: (item["name"], item["internal_url"]))
    finally:
        sock.close()
