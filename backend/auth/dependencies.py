from __future__ import annotations

from datetime import datetime, timezone
from fastapi import Cookie, Depends, Header, HTTPException, Query, status
from sqlalchemy.orm import Session as SASession
from backend.auth.security import hash_token
from backend.database.engine import get_db
from backend.database.models import Session as AuthSession, User


def _extract_raw_token(
    authorization: str | None = Header(default=None),
    zoonie_session: str | None = Cookie(default=None),
    token: str | None = Query(default=None),
) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip()
    if zoonie_session:
        return zoonie_session.strip()
    if token:
        return token.strip()
    return None


def resolve_session(db: SASession, raw_token: str | None) -> tuple[User, AuthSession] | None:
    if not raw_token:
        return None
    token_hash = hash_token(raw_token)
    sess = db.query(AuthSession).filter(AuthSession.token_hash == token_hash).first()
    if not sess or sess.revoked_at is not None:
        return None
    now = datetime.now(timezone.utc)
    exp = sess.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        return None
    user = db.query(User).filter(User.id == sess.user_id, User.is_active.is_(True)).first()
    if not user:
        return None
    sess.last_active_at = now
    db.commit()
    return user, sess


def get_current_auth(
    raw_token: str | None = Depends(_extract_raw_token),
    db: SASession = Depends(get_db),
) -> tuple[User, AuthSession]:
    resolved = resolve_session(db, raw_token)
    if not resolved:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Please log in locally.",
        )
    return resolved


def get_current_user(auth: tuple[User, AuthSession] = Depends(get_current_auth)) -> User:
    return auth[0]
