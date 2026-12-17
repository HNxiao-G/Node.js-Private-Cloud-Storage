"""与 server.js 完全一致的密码哈希（PBKDF2-HMAC-SHA256）。

兼容旧版明文密码：登录成功后可自动升级为哈希；读取时两种格式都能校验。
"""

from __future__ import annotations

import hashlib
import hmac
import os

ALGORITHM = "pbkdf2-sha256"
ITERATIONS = 120_000
PREFIX = "pbkdf2$"


def hash_password(password: str, iterations: int = ITERATIONS) -> str:
    salt = os.urandom(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations)
    return f"pbkdf2${iterations}${salt.hex()}${digest.hex()}"


def is_hashed(value: str) -> bool:
    return str(value).startswith(PREFIX)


def verify_password(stored: str, password: str) -> bool:
    stored = str(stored or "")
    if not stored:
        return False
    if not is_hashed(stored):
        return hmac.compare_digest(stored, password or "")
    try:
        _, iterations, salt_hex, digest_hex = stored.split("$", 3)
        digest = hashlib.pbkdf2_hmac(
            "sha256",
            (password or "").encode("utf-8"),
            bytes.fromhex(salt_hex),
            int(iterations),
        )
        return hmac.compare_digest(digest.hex(), digest_hex)
    except (ValueError, TypeError):
        return False
