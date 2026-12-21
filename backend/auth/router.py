from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import re
import secrets
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session as SASession

from backend.auth.dependencies import get_current_auth, get_current_user
from backend.auth.security import (
    generate_csrf_token,
    generate_recovery_key,
    generate_session_token,
    hash_password,
    verify_password,
    verify_recovery_key,
)
from backend.config import DEFAULT_SESSION_HOURS, GUEST_SESSION_HOURS, REMEMBER_SESSION_DAYS
from backend.database.engine import get_db
from backend.database.models import (
    ModelPreference,
    RecoveryKey,
    Session as AuthSession,
    User,
    UserSetting,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


class SignupRequest(BaseModel):
    full_name: str = Field(..., min_length=1, max_length=120)
    username: str = Field(..., min_length=3, max_length=32)
    email: str | None = Field(default=None, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)
    remember_device: bool = False
    device_label: str = "Local Browser"


class LoginRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)
    remember_device: bool = False
    device_label: str = "Local Browser"


class RecoverPasswordRequest(BaseModel):
    identifier: str = Field(..., min_length=1, max_length=255)
    recovery_key: str = Field(..., min_length=8, max_length=64)
    new_password: str = Field(..., min_length=8, max_length=128)
    confirm_password: str = Field(..., min_length=8, max_length=128)


class RegenerateKeyRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)


class ProfileUpdateRequest(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=120)
    email: str | None = Field(default=None, max_length=255)


def _validate_password_strength(password: str):
    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")
    if not any(c.islower() for c in password) or not any(c.isupper() for c in password):
        raise HTTPException(
            status_code=400, detail="Password must contain both uppercase and lowercase letters."
        )
    if not any(c.isdigit() or not c.isalnum() for c in password):
        raise HTTPException(
            status_code=400, detail="Password must include at least one number or special character."
        )


def _create_user_defaults(db: SASession, user_id: str):
    db.add(
        UserSetting(
            user_id=user_id,
            general_json=json.dumps(
                {"language": "en", "startup_screen": "chat", "auto_launch": False}
            ),
            appearance_json=json.dumps(
                {"theme": "light", "accent": "#5b5ce6", "font_size": "md", "sidebar_compact": False}
            ),
            ai_config_json=json.dumps(
                {"stream_responses": True, "show_metrics": True, "auto_title": True}
            ),
            memory_json=json.dumps({"enabled": True, "auto_extract": False}),
            voice_json=json.dumps(
                {"stt_model": "base", "tts_voice": "default", "auto_speak": False}
            ),
            privacy_json=json.dumps({"encrypt_backups": True, "local_only": True}),
        )
    )
    db.add(ModelPreference(user_id=user_id))


def _create_session(
    db: SASession,
    user: User,
    remember_device: bool,
    device_label: str,
    response: Response,
    is_guest: bool = False,
) -> tuple[str, AuthSession]:
    raw_token, token_hash = generate_session_token()
    csrf_token = generate_csrf_token()
    now = datetime.now(timezone.utc)
    if is_guest:
        expires_at = now + timedelta(hours=GUEST_SESSION_HOURS)
    elif remember_device:
        expires_at = now + timedelta(days=REMEMBER_SESSION_DAYS)
    else:
        expires_at = now + timedelta(hours=DEFAULT_SESSION_HOURS)

    sess = AuthSession(
        user_id=user.id,
        token_hash=token_hash,
        csrf_token=csrf_token,
        device_label=device_label[:160] or "Local Browser",
        remember_device=remember_device,
        expires_at=expires_at,
        last_active_at=now,
    )
    db.add(sess)
    db.commit()
    db.refresh(sess)

    max_age = int((expires_at - now).total_seconds())
    response.set_cookie(
        key="zoonie_session",
        value=raw_token,
        httponly=True,
        samesite="lax",
        secure=False,  # Localhost HTTP
        max_age=max_age,
        path="/",
    )
    return raw_token, sess


def _serialize_user(db: SASession, user: User) -> dict:
    rk = (
        db.query(RecoveryKey)
        .filter(RecoveryKey.user_id == user.id, RecoveryKey.used_at.is_(None))
        .order_by(RecoveryKey.created_at.desc())
        .first()
    )
    return {
        "id": user.id,
        "full_name": user.full_name,
        "username": user.username,
        "email": user.email,
        "email_verified": False,  # Always honest offline: never claim verified without verification
        "is_guest": user.is_guest,
        "created_at": user.created_at.isoformat(),
        "recovery_key_hint": rk.key_hint if rk else None,
        "recovery_key_confirmed": rk.is_confirmed if rk else False,
    }


@router.post("/signup", status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, response: Response, db: SASession = Depends(get_db)):
    username = payload.username.strip()
    if not USERNAME_RE.match(username):
        raise HTTPException(
            status_code=400,
            detail="Username must be 3-32 characters (letters, numbers, _, ., -).",
        )
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    _validate_password_strength(payload.password)

    email = payload.email.strip().lower() if payload.email and payload.email.strip() else None
    if email and not EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Please enter a valid email address or leave it blank.")

    existing_user = (
        db.query(User).filter(func.lower(User.username) == username.lower()).first()
    )
    if existing_user:
        raise HTTPException(status_code=409, detail="Username is already taken.")

    if email:
        existing_email = db.query(User).filter(func.lower(User.email) == email).first()
        if existing_email:
            raise HTTPException(status_code=409, detail="An account with this email already exists.")

    user = User(
        full_name=payload.full_name.strip(),
        username=username,
        email=email,
        email_verified=False,
        password_hash=hash_password(payload.password),
        is_guest=False,
    )
    db.add(user)
    db.flush()

    _create_user_defaults(db, user.id)
    plain_recovery_key, rk_hash, rk_hint = generate_recovery_key()
    db.add(
        RecoveryKey(
            user_id=user.id,
            key_hash=rk_hash,
            key_hint=rk_hint,
            is_confirmed=False,
        )
    )
    db.commit()
    db.refresh(user)

    raw_token, sess = _create_session(
        db, user, payload.remember_device, payload.device_label, response
    )
    return {
        "user": _serialize_user(db, user),
        "token": raw_token,
        "csrf_token": sess.csrf_token,
        "expires_at": sess.expires_at.isoformat(),
        "recovery_key": plain_recovery_key,
        "recovery_warning": (
            "Save this recovery key in a safe offline place. Because ZOONIE operates offline "
            "without cloud recovery, losing both your password and recovery key may make encrypted data unrecoverable."
        ),
    }


@router.post("/login")
def login(payload: LoginRequest, response: Response, db: SASession = Depends(get_db)):
    ident = payload.identifier.strip().lower()
    user = (
        db.query(User)
        .filter(
            User.is_active.is_(True),
            User.is_guest.is_(False),
            ((func.lower(User.username) == ident) | (func.lower(User.email) == ident)),
        )
        .first()
    )
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username/email or password.",
        )

    raw_token, sess = _create_session(
        db, user, payload.remember_device, payload.device_label, response
    )
    return {
        "user": _serialize_user(db, user),
        "token": raw_token,
        "csrf_token": sess.csrf_token,
        "expires_at": sess.expires_at.isoformat(),
    }


@router.post("/guest")
def guest_login(response: Response, db: SASession = Depends(get_db)):
    suffix = secrets.token_hex(4)
    user = User(
        full_name="Guest",
        username=f"guest_{suffix}",
        email=None,
        email_verified=False,
        password_hash=hash_password(secrets.token_urlsafe(32)),
        is_guest=True,
    )
    db.add(user)
    db.flush()
    _create_user_defaults(db, user.id)
    db.commit()
    db.refresh(user)

    raw_token, sess = _create_session(
        db, user, False, "Offline Guest Session", response, is_guest=True
    )
    return {
        "user": _serialize_user(db, user),
        "token": raw_token,
        "csrf_token": sess.csrf_token,
        "expires_at": sess.expires_at.isoformat(),
    }


@router.post("/logout")
def logout(
    response: Response,
    auth: tuple[User, AuthSession] = Depends(get_current_auth),
    db: SASession = Depends(get_db),
):
    _, sess = auth
    sess.revoked_at = datetime.now(timezone.utc)
    db.commit()
    response.delete_cookie("zoonie_session", path="/")
    return {"ok": True}


@router.get("/me")
def me(
    auth: tuple[User, AuthSession] = Depends(get_current_auth),
    db: SASession = Depends(get_db),
):
    user, sess = auth
    return {
        "user": _serialize_user(db, user),
        "session": {
            "id": sess.id,
            "device_label": sess.device_label,
            "remember_device": sess.remember_device,
            "expires_at": sess.expires_at.isoformat(),
            "last_active_at": sess.last_active_at.isoformat(),
        },
        "csrf_token": sess.csrf_token,
    }


@router.patch("/profile")
def update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    if user.is_guest:
        raise HTTPException(status_code=403, detail="Guest accounts cannot update profile settings.")
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.email is not None:
        cleaned = payload.email.strip().lower()
        if cleaned:
            if not EMAIL_RE.match(cleaned):
                raise HTTPException(status_code=400, detail="Invalid email format.")
            conflict = (
                db.query(User)
                .filter(func.lower(User.email) == cleaned, User.id != user.id)
                .first()
            )
            if conflict:
                raise HTTPException(status_code=409, detail="Email is already used by another local account.")
            user.email = cleaned
            user.email_verified = False
        else:
            user.email = None
            user.email_verified = False
    db.commit()
    db.refresh(user)
    return {"user": _serialize_user(db, user)}


@router.get("/sessions")
def list_sessions(
    auth: tuple[User, AuthSession] = Depends(get_current_auth),
    db: SASession = Depends(get_db),
):
    user, current = auth
    rows = (
        db.query(AuthSession)
        .filter(AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None))
        .order_by(AuthSession.last_active_at.desc())
        .all()
    )
    return {
        "sessions": [
            {
                "id": s.id,
                "device_label": s.device_label,
                "remember_device": s.remember_device,
                "created_at": s.created_at.isoformat(),
                "last_active_at": s.last_active_at.isoformat(),
                "expires_at": s.expires_at.isoformat(),
                "is_current": s.id == current.id,
            }
            for s in rows
        ]
    }


@router.delete("/sessions/{session_id}")
def revoke_session(
    session_id: str,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    sess = (
        db.query(AuthSession)
        .filter(AuthSession.id == session_id, AuthSession.user_id == user.id)
        .first()
    )
    if not sess:
        raise HTTPException(status_code=404, detail="Session not found.")
    sess.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True}


@router.post("/recovery-key/confirm")
def confirm_recovery_key(
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    rk = (
        db.query(RecoveryKey)
        .filter(RecoveryKey.user_id == user.id, RecoveryKey.used_at.is_(None))
        .order_by(RecoveryKey.created_at.desc())
        .first()
    )
    if not rk:
        raise HTTPException(status_code=404, detail="No active recovery key found.")
    rk.is_confirmed = True
    db.commit()
    return {"ok": True, "key_hint": rk.key_hint, "is_confirmed": True}


@router.post("/recovery-key/regenerate")
def regenerate_recovery_key(
    payload: RegenerateKeyRequest,
    user: User = Depends(get_current_user),
    db: SASession = Depends(get_db),
):
    if user.is_guest:
        raise HTTPException(status_code=403, detail="Guest accounts do not support recovery keys.")
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=401, detail="Current password is incorrect.")

    now = datetime.now(timezone.utc)
    db.query(RecoveryKey).filter(
        RecoveryKey.user_id == user.id, RecoveryKey.used_at.is_(None)
    ).update({"used_at": now})

    plain_key, rk_hash, rk_hint = generate_recovery_key()
    db.add(RecoveryKey(user_id=user.id, key_hash=rk_hash, key_hint=rk_hint, is_confirmed=False))
    db.commit()
    return {"recovery_key": plain_key, "key_hint": rk_hint}


@router.post("/recover-password")
def recover_password(payload: RecoverPasswordRequest, db: SASession = Depends(get_db)):
    if payload.new_password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="New passwords do not match.")
    _validate_password_strength(payload.new_password)

    ident = payload.identifier.strip().lower()
    user = (
        db.query(User)
        .filter(
            User.is_active.is_(True),
            User.is_guest.is_(False),
            ((func.lower(User.username) == ident) | (func.lower(User.email) == ident)),
        )
        .first()
    )
    if not user:
        raise HTTPException(status_code=400, detail="Invalid account or recovery key.")

    keys = (
        db.query(RecoveryKey)
        .filter(RecoveryKey.user_id == user.id, RecoveryKey.used_at.is_(None))
        .all()
    )
    matched: RecoveryKey | None = None
    for k in keys:
        if verify_recovery_key(payload.recovery_key, k.key_hash):
            matched = k
            break

    if not matched:
        raise HTTPException(status_code=400, detail="Invalid account or recovery key.")

    now = datetime.now(timezone.utc)
    matched.used_at = now
    user.password_hash = hash_password(payload.new_password)

    # Revoke all previous sessions for security
    db.query(AuthSession).filter(
        AuthSession.user_id == user.id, AuthSession.revoked_at.is_(None)
    ).update({"revoked_at": now})

    # Rotate to a fresh recovery key automatically
    new_plain_key, new_hash, new_hint = generate_recovery_key()
    db.add(
        RecoveryKey(user_id=user.id, key_hash=new_hash, key_hint=new_hint, is_confirmed=False)
    )
    db.commit()
    return {
        "ok": True,
        "message": "Password reset successfully. All previous sessions have been signed out.",
        "new_recovery_key": new_plain_key,
        "new_recovery_key_hint": new_hint,
    }
