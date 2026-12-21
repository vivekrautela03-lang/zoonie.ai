from __future__ import annotations

import base64
import hashlib
import secrets
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from cryptography.hazmat.primitives import hashes

# Argon2id tuned for responsive local desktop security
_ph = PasswordHasher(
    time_cost=3,
    memory_cost=65536,  # 64 MiB
    parallelism=2,
    hash_len=32,
    salt_len=16,
)

# Crockford-like human-readable alphabet (no 0/O, 1/I/L confusion)
_RECOVERY_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return _ph.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError, Exception):
        return False


def needs_rehash(password_hash: str) -> bool:
    try:
        return _ph.check_needs_rehash(password_hash)
    except Exception:
        return False


def generate_session_token() -> tuple[str, str]:
    """Return (raw_token, sha256_hash)."""
    raw = secrets.token_urlsafe(48)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return raw, digest


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_csrf_token() -> str:
    return secrets.token_hex(24)


def generate_recovery_key() -> tuple[str, str, str]:
    """Generate a high-entropy formatted recovery key: ZOONIE-XXXX-XXXX-XXXX-XXXX.
    Returns (plaintext_key, argon2_hash, masked_hint).
    """
    groups = ["".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(4)) for _ in range(4)]
    key = "ZOONIE-" + "-".join(groups)
    hashed = hash_password(normalize_recovery_key(key))
    hint = f"ZOONIE-{groups[0][:2]}**-****-****-**{groups[-1][-2:]}"
    return key, hashed, hint


def normalize_recovery_key(raw_key: str) -> str:
    return raw_key.strip().upper().replace(" ", "")


def verify_recovery_key(raw_key: str, key_hash: str) -> bool:
    return verify_password(normalize_recovery_key(raw_key), key_hash)


def _derive_fernet_key(passphrase: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=240_000,
    )
    return base64.urlsafe_b64encode(kdf.derive(passphrase.encode("utf-8")))


def encrypt_bytes(data: bytes, passphrase: str) -> bytes:
    salt = secrets.token_bytes(16)
    f = Fernet(_derive_fernet_key(passphrase, salt))
    token = f.encrypt(data)
    return b"ZBK1" + salt + token


def decrypt_bytes(blob: bytes, passphrase: str) -> bytes:
    if len(blob) < 24 or blob[:4] != b"ZBK1":
        raise ValueError("Invalid ZOONIE encrypted backup format.")
    salt = blob[4:20]
    token = blob[20:]
    f = Fernet(_derive_fernet_key(passphrase, salt))
    try:
        return f.decrypt(token)
    except InvalidToken as exc:
        raise ValueError("Incorrect backup passphrase or corrupted backup file.") from exc
