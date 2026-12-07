import re
from typing import Any

import httpx

from . import config, db


class UnifiError(Exception):
    pass


def get_config(include_secrets: bool = False) -> dict[str, Any]:
    stored = db.get_setting("unifi", {}) or {}
    cfg = {
        "url": stored.get("url") or config.UNIFI_URL,
        "apiKey": stored.get("apiKey") or config.UNIFI_API_KEY,
        "username": stored.get("username") or config.UNIFI_USERNAME,
        "password": stored.get("password") or config.UNIFI_PASSWORD,
        "site": stored.get("site") or config.UNIFI_SITE,
        "verifySsl": stored.get("verifySsl", config.UNIFI_VERIFY_SSL),
        "syncMinutes": int(stored.get("syncMinutes", config.UNIFI_SYNC_MINUTES) or 0),
    }
    cfg["url"] = (cfg["url"] or "").rstrip("/")
    if not include_secrets:
        cfg["hasApiKey"] = bool(cfg.pop("apiKey"))
        cfg["hasPassword"] = bool(cfg.pop("password"))
    return cfg


def save_config(update: dict[str, Any]) -> None:
    stored = db.get_setting("unifi", {}) or {}
    for field in ("url", "username", "site", "verifySsl", "syncMinutes"):
        if field in update:
            stored[field] = update[field]
    for secret in ("apiKey", "password"):
        if update.get(secret):
            stored[secret] = update[secret]
        elif update.get(f"clear{secret[0].upper()}{secret[1:]}"):
            stored.pop(secret, None)
    db.set_setting("unifi", stored)


def is_configured(cfg: dict[str, Any]) -> bool:
    return bool(cfg.get("url") and (cfg.get("apiKey") or (cfg.get("username") and cfg.get("password"))))


def _display_name(c: dict[str, Any]) -> str:
    return (c.get("name") or c.get("hostname") or "").strip()


def _merge(clients: dict[str, dict], mac: str, **fields: Any) -> None:
    mac = (mac or "").lower()
    if not mac:
        return
    entry = clients.setdefault(
        mac, {"mac": mac, "name": "", "hostname": "", "ip": "", "fixedIp": "", "online": False, "oui": ""}
    )
    for key, value in fields.items():
        if value and not entry.get(key):
            entry[key] = value
        elif key == "online" and value:
            entry[key] = True


async def _classic(c: httpx.AsyncClient, prefix: str, site: str, headers: dict[str, str]) -> dict[str, dict]:
    clients: dict[str, dict] = {}
    active = await c.get(f"{prefix}/api/s/{site}/stat/sta", headers=headers)
    active.raise_for_status()
    for item in active.json().get("data", []):
        _merge(
            clients,
            item.get("mac"),
            name=item.get("name"),
            hostname=item.get("hostname"),
            ip=item.get("ip") or item.get("last_ip"),
            fixedIp=item.get("fixed_ip") if item.get("use_fixedip") else "",
            online=True,
            oui=item.get("oui"),
        )
    known = await c.get(f"{prefix}/api/s/{site}/rest/user", headers=headers)
    if known.status_code == 200:
        for item in known.json().get("data", []):
            _merge(
                clients,
                item.get("mac"),
                name=item.get("name"),
                hostname=item.get("hostname"),
                ip=item.get("last_ip"),
                fixedIp=item.get("fixed_ip") if item.get("use_fixedip") else "",
                oui=item.get("oui"),
            )
    return clients


async def _integration(c: httpx.AsyncClient, site: str, headers: dict[str, str]) -> dict[str, dict]:
    base = "/proxy/network/integration/v1"
    resp = await c.get(f"{base}/sites", headers=headers, params={"limit": 200})
    resp.raise_for_status()
    sites = resp.json().get("data", [])
    if not sites:
        raise UnifiError("The UniFi controller returned no sites")
    match = next(
        (s for s in sites if site in (s.get("internalReference"), s.get("name"), s.get("id"))),
        sites[0],
    )
    clients: dict[str, dict] = {}
    offset = 0
    while True:
        page = await c.get(
            f"{base}/sites/{match['id']}/clients", headers=headers, params={"offset": offset, "limit": 200}
        )
        page.raise_for_status()
        body = page.json()
        items = body.get("data", [])
        for item in items:
            _merge(
                clients,
                item.get("macAddress"),
                name=item.get("name"),
                ip=item.get("ipAddress"),
                online=True,
            )
        offset += len(items)
        if not items or offset >= body.get("totalCount", 0):
            break
    return clients


async def fetch_clients(cfg: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    cfg = cfg or get_config(include_secrets=True)
    if not is_configured(cfg):
        raise UnifiError("UniFi is not configured")
    site = cfg.get("site") or "default"
    try:
        async with httpx.AsyncClient(
            base_url=cfg["url"], verify=bool(cfg.get("verifySsl")), timeout=20.0, follow_redirects=True
        ) as c:
            if cfg.get("apiKey"):
                headers = {"X-API-KEY": cfg["apiKey"], "Accept": "application/json"}
                try:
                    clients = await _classic(c, "/proxy/network", site, headers)
                except httpx.HTTPStatusError:
                    clients = await _integration(c, site, headers)
            else:
                creds = {"username": cfg["username"], "password": cfg["password"], "remember": True}
                login = await c.post("/api/auth/login", json=creds)
                if login.status_code == 200:
                    prefix = "/proxy/network"
                    token = login.headers.get("x-updated-csrf-token") or login.headers.get("x-csrf-token")
                    headers = {"X-CSRF-Token": token} if token else {}
                else:
                    login = await c.post("/api/login", json=creds)
                    if login.status_code != 200:
                        raise UnifiError("UniFi login failed. Check the username and password.")
                    prefix, headers = "", {}
                clients = await _classic(c, prefix, site, headers)
    except httpx.HTTPStatusError as exc:
        raise UnifiError(f"UniFi returned HTTP {exc.response.status_code} for {exc.request.url.path}") from exc
    except httpx.HTTPError as exc:
        raise UnifiError(f"Could not reach UniFi: {exc}") from exc

    result = []
    for entry in clients.values():
        entry["displayName"] = _display_name(entry)
        result.append(entry)
    result.sort(key=lambda e: (e["displayName"] or e["mac"]).lower())
    return result


def _normalize(name: str) -> str:
    name = (name or "").lower()
    name = re.sub(r"\.(local|lan|home|localdomain|home\.arpa)$", "", name)
    return re.sub(r"[^a-z0-9]", "", name)


def match_devices(clients: list[dict], devices: list[dict]) -> list[dict]:
    by_ip: dict[str, dict] = {}
    by_name: dict[str, dict] = {}
    for client in clients:
        if not client["displayName"]:
            continue
        for ip in (client.get("fixedIp"), client.get("ip")):
            if ip:
                by_ip.setdefault(ip, client)
        for raw in (client.get("hostname"), client.get("name")):
            key = _normalize(raw)
            if key:
                by_name.setdefault(key, client)

    suggestions = []
    for device in devices:
        if not device.get("id") or device["id"].startswith("__"):
            continue
        client, matched_by = None, None
        if device.get("localIp") and device["localIp"] in by_ip:
            client, matched_by = by_ip[device["localIp"]], "ip"
        elif _normalize(device.get("name", "")) in by_name:
            client, matched_by = by_name[_normalize(device["name"])], "hostname"
        if client:
            suggestions.append(
                {
                    "kind": "device",
                    "key": device["id"],
                    "current": device.get("name") or "",
                    "localIp": device.get("localIp") or "",
                    "suggested": client["displayName"],
                    "mac": client["mac"],
                    "matchedBy": matched_by,
                }
            )
    return suggestions


def ip_suggestions(clients: list[dict]) -> list[dict]:
    seen: dict[str, dict] = {}
    for client in clients:
        if not client["displayName"]:
            continue
        for ip in (client.get("fixedIp"), client.get("ip")):
            if ip and ip not in seen:
                seen[ip] = {
                    "kind": "ip",
                    "key": ip,
                    "suggested": client["displayName"],
                    "mac": client["mac"],
                    "fixed": ip == client.get("fixedIp"),
                    "online": client.get("online", False),
                }
    return sorted(seen.values(), key=lambda s: tuple(int(p) if p.isdigit() else 0 for p in s["key"].split(".")))
