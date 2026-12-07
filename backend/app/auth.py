import base64
import hashlib
import hmac
import secrets
import time

from fastapi import HTTPException, Request

from . import config, db

COOKIE_NAME = "ndm_session"


def _secret() -> bytes:
    if config.SECRET_KEY:
        return config.SECRET_KEY.encode()
    stored = db.get_setting("secret_key")
    if not stored:
        stored = secrets.token_hex(32)
        db.set_setting("secret_key", stored)
    return stored.encode()


def auth_enabled() -> bool:
    return bool(config.APP_PASSWORD)


def check_password(password: str) -> bool:
    return hmac.compare_digest(password.encode(), config.APP_PASSWORD.encode())


def issue_token() -> str:
    expires = int(time.time()) + config.SESSION_DAYS * 86400
    payload = f"{expires}.{secrets.token_hex(8)}"
    sig = hmac.new(_secret(), payload.encode(), hashlib.sha256).digest()
    return f"{payload}.{base64.urlsafe_b64encode(sig).decode().rstrip('=')}"


def valid_token(token: str | None) -> bool:
    if not token:
        return False
    try:
        expires, nonce, sig = token.split(".")
        expected = hmac.new(_secret(), f"{expires}.{nonce}".encode(), hashlib.sha256).digest()
        expected_b64 = base64.urlsafe_b64encode(expected).decode().rstrip("=")
        return hmac.compare_digest(sig, expected_b64) and int(expires) > time.time()
    except ValueError:
        return False


def is_authenticated(request: Request) -> bool:
    return not auth_enabled() or valid_token(request.cookies.get(COOKIE_NAME))


def require_auth(request: Request) -> None:
    if not is_authenticated(request):
        raise HTTPException(status_code=401, detail="Not signed in")
