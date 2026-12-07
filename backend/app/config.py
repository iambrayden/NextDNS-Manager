import os
from pathlib import Path


def _bool(value: str | None, default: bool = False) -> bool:
    if value is None or value == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


DATA_DIR = Path(os.getenv("DATA_DIR", "/data"))
STATIC_DIR = Path(os.getenv("STATIC_DIR", Path(__file__).resolve().parent.parent / "static"))

NEXTDNS_API_KEY = os.getenv("NEXTDNS_API_KEY", "").strip()
NEXTDNS_API_BASE = os.getenv("NEXTDNS_API_BASE", "https://api.nextdns.io").rstrip("/")

APP_PASSWORD = os.getenv("APP_PASSWORD", "")
SECRET_KEY = os.getenv("SECRET_KEY", "")
COOKIE_SECURE = _bool(os.getenv("COOKIE_SECURE"), False)
SESSION_DAYS = int(os.getenv("SESSION_DAYS", "30"))

UNIFI_URL = os.getenv("UNIFI_URL", "").strip().rstrip("/")
UNIFI_API_KEY = os.getenv("UNIFI_API_KEY", "").strip()
UNIFI_USERNAME = os.getenv("UNIFI_USERNAME", "").strip()
UNIFI_PASSWORD = os.getenv("UNIFI_PASSWORD", "")
UNIFI_SITE = os.getenv("UNIFI_SITE", "default").strip() or "default"
UNIFI_VERIFY_SSL = _bool(os.getenv("UNIFI_VERIFY_SSL"), False)
UNIFI_SYNC_MINUTES = int(os.getenv("UNIFI_SYNC_MINUTES", "0") or 0)
