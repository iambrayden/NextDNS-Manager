import asyncio
import contextlib
import ipaddress
import logging
import time
from contextlib import asynccontextmanager

import httpx
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from pydantic import BaseModel

from . import auth, config, db, nextdns, unifi

log = logging.getLogger("nextdns-manager")

PASSTHROUGH_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"]


async def run_unifi_sync() -> dict:
    cfg = unifi.get_config(include_secrets=True)
    clients = await unifi.fetch_clients(cfg)
    items = [
        {"kind": "ip", "key": s["key"], "name": s["suggested"], "source": "unifi"}
        for s in unifi.ip_suggestions(clients)
    ]
    devices_matched = 0
    if nextdns.api_key():
        profiles = (await nextdns.get_json("/profiles")).get("data", [])
        for profile in profiles:
            devices = (
                await nextdns.get_json(
                    f"/profiles/{profile['id']}/analytics/devices", {"from": "-30d", "limit": 500}
                )
            ).get("data", [])
            for match in unifi.match_devices(clients, devices):
                items.append({"kind": "device", "key": match["key"], "name": match["suggested"], "source": "unifi"})
                devices_matched += 1
    changed = db.upsert_aliases(items, overwrite_manual=False)
    result = {
        "at": int(time.time()),
        "ok": True,
        "clients": len(clients),
        "devicesMatched": devices_matched,
        "changed": changed,
    }
    db.set_setting("unifi_last_sync", result)
    return result


async def unifi_sync_loop() -> None:
    while True:
        minutes = 0
        try:
            cfg = unifi.get_config(include_secrets=True)
            minutes = cfg.get("syncMinutes") or 0
            last = db.get_setting("unifi_last_sync") or {}
            due = time.time() - last.get("at", 0) >= minutes * 60
            if minutes > 0 and unifi.is_configured(cfg) and due:
                await run_unifi_sync()
        except Exception as exc:
            log.warning("UniFi sync failed: %s", exc)
            db.set_setting("unifi_last_sync", {"at": int(time.time()), "ok": False, "message": str(exc)})
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.connect()
    task = asyncio.create_task(unifi_sync_loop())
    yield
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
    await nextdns.close()


app = FastAPI(title="NextDNS Manager", lifespan=lifespan, docs_url=None, redoc_url=None)


@app.exception_handler(nextdns.NotConfigured)
async def not_configured_handler(_: Request, __: nextdns.NotConfigured):
    return JSONResponse({"detail": "NextDNS API key is not configured"}, status_code=503)


@app.exception_handler(unifi.UnifiError)
async def unifi_error_handler(_: Request, exc: unifi.UnifiError):
    return JSONResponse({"detail": str(exc)}, status_code=502)


@app.exception_handler(httpx.HTTPError)
async def upstream_error_handler(_: Request, exc: httpx.HTTPError):
    if isinstance(exc, httpx.HTTPStatusError):
        return JSONResponse(
            {"detail": f"NextDNS returned HTTP {exc.response.status_code}"}, status_code=502
        )
    return JSONResponse({"detail": f"Could not reach NextDNS: {exc}"}, status_code=502)


@app.get("/api/health")
async def health():
    return {"ok": True}


class LoginBody(BaseModel):
    password: str


@app.get("/api/auth/status")
async def auth_status(request: Request):
    return {"authEnabled": auth.auth_enabled(), "authenticated": auth.is_authenticated(request)}


@app.post("/api/auth/login")
async def login(body: LoginBody, response: Response):
    if not auth.auth_enabled():
        return {"ok": True}
    if not auth.check_password(body.password):
        await asyncio.sleep(1)
        raise HTTPException(status_code=401, detail="Wrong password")
    response.set_cookie(
        auth.COOKIE_NAME,
        auth.issue_token(),
        max_age=config.SESSION_DAYS * 86400,
        httponly=True,
        samesite="lax",
        secure=config.COOKIE_SECURE,
    )
    return {"ok": True}


@app.post("/api/auth/logout")
async def logout(response: Response):
    response.delete_cookie(auth.COOKIE_NAME)
    return {"ok": True}


protected = [Depends(auth.require_auth)]


@app.get("/api/config", dependencies=protected)
async def get_config():
    cfg = unifi.get_config()
    return {
        "nextdnsKey": nextdns.key_source(),
        "unifiConfigured": unifi.is_configured(unifi.get_config(include_secrets=True)),
        "unifiSyncMinutes": cfg["syncMinutes"],
    }


class ApiKeyBody(BaseModel):
    apiKey: str


@app.put("/api/config/nextdns", dependencies=protected)
async def set_nextdns_key(body: ApiKeyBody):
    if config.NEXTDNS_API_KEY:
        raise HTTPException(status_code=409, detail="The API key is set by the NEXTDNS_API_KEY environment variable")
    key = body.apiKey.strip()
    resp = await nextdns.client().get("/profiles", headers={"X-Api-Key": key})
    if resp.status_code != 200:
        raise HTTPException(status_code=400, detail="NextDNS rejected that API key")
    db.set_setting("nextdns_api_key", key)
    return {"ok": True}


@app.delete("/api/config/nextdns", dependencies=protected)
async def clear_nextdns_key():
    db.delete_setting("nextdns_api_key")
    return {"ok": True}


class AliasItem(BaseModel):
    kind: str
    key: str
    name: str
    source: str = "manual"


class AliasBulk(BaseModel):
    items: list[AliasItem]


@app.get("/api/aliases", dependencies=protected)
async def get_aliases():
    return {"data": db.list_aliases()}


@app.post("/api/aliases", dependencies=protected)
async def save_aliases(body: AliasBulk):
    for item in body.items:
        if item.kind not in db.ALIAS_KINDS:
            raise HTTPException(status_code=400, detail=f"Unknown alias kind: {item.kind}")
    changed = db.upsert_aliases([i.model_dump() for i in body.items])
    return {"changed": changed, "data": db.list_aliases()}


@app.delete("/api/aliases/{kind}/{key:path}", dependencies=protected)
async def remove_alias(kind: str, key: str):
    if not db.delete_alias(kind, key):
        raise HTTPException(status_code=404, detail="Alias not found")
    return {"data": db.list_aliases()}


class NoteBody(BaseModel):
    note: str = ""


def _check_list(list_name: str) -> None:
    if list_name not in db.NOTE_LISTS:
        raise HTTPException(status_code=404, detail="Unknown list")


@app.get("/api/notes/{profile}/{list_name}", dependencies=protected)
async def get_notes(profile: str, list_name: str):
    _check_list(list_name)
    return {"data": db.list_notes(profile, list_name)}


@app.put("/api/notes/{profile}/{list_name}/{domain}", dependencies=protected)
async def put_note(profile: str, list_name: str, domain: str, body: NoteBody):
    _check_list(list_name)
    note = body.note.strip()[:1000]
    db.set_note(profile, list_name, domain.strip().lower(), note)
    return {"data": db.list_notes(profile, list_name)}


class BlockContextBody(BaseModel):
    reasons: list[str] | None = None
    blockedAt: str | None = None


@app.get("/api/block-context/{profile}", dependencies=protected)
async def get_block_context(profile: str):
    return {"data": db.list_block_context(profile)}


@app.put("/api/block-context/{profile}/{domain}", dependencies=protected)
async def put_block_context(profile: str, domain: str, body: BlockContextBody):
    reasons = None if body.reasons is None else [r.strip()[:200] for r in body.reasons if r.strip()][:10]
    db.set_block_context(profile, domain.strip().lower(), reasons, body.blockedAt)
    return {"data": db.list_block_context(profile)}


class GroupBody(BaseModel):
    name: str | None = None
    color: int | None = None
    subnets: list[str] | None = None
    position: int | None = None


class MemberBody(BaseModel):
    kind: str
    key: str
    groupId: int | None = None


def _clean_group(body: GroupBody) -> dict:
    fields = body.model_dump(exclude_none=True)
    if "name" in fields:
        fields["name"] = fields["name"].strip()
        if not fields["name"]:
            raise HTTPException(status_code=400, detail="Group name is required")
    if "color" in fields:
        fields["color"] = min(max(fields["color"], 1), 8)
    if "subnets" in fields:
        cleaned = []
        for raw in fields["subnets"]:
            raw = raw.strip()
            if not raw:
                continue
            try:
                cleaned.append(str(ipaddress.ip_network(raw, strict=False)))
            except ValueError:
                raise HTTPException(status_code=400, detail=f"Not a valid subnet: {raw}")
        fields["subnets"] = cleaned
    return fields


@app.get("/api/groups", dependencies=protected)
async def get_groups():
    return {"data": db.list_groups()}


@app.post("/api/groups", dependencies=protected)
async def add_group(body: GroupBody):
    fields = _clean_group(body)
    if "name" not in fields:
        raise HTTPException(status_code=400, detail="Group name is required")
    db.create_group(fields["name"], fields.get("color", 1), fields.get("subnets", []))
    return {"data": db.list_groups()}


@app.patch("/api/groups/{group_id}", dependencies=protected)
async def edit_group(group_id: int, body: GroupBody):
    if not db.update_group(group_id, _clean_group(body)):
        raise HTTPException(status_code=404, detail="Group not found")
    return {"data": db.list_groups()}


@app.delete("/api/groups/{group_id}", dependencies=protected)
async def remove_group(group_id: int):
    if not db.delete_group(group_id):
        raise HTTPException(status_code=404, detail="Group not found")
    return {"data": db.list_groups()}


@app.put("/api/groups/members", dependencies=protected)
async def assign_member(body: MemberBody):
    if body.kind not in db.ALIAS_KINDS or not body.key.strip():
        raise HTTPException(status_code=400, detail="Invalid member")
    if body.groupId is not None and not any(g["id"] == body.groupId for g in db.list_groups()):
        raise HTTPException(status_code=404, detail="Group not found")
    db.set_member(body.kind, body.key.strip(), body.groupId)
    return {"data": db.list_groups()}


class UnifiConfigBody(BaseModel):
    url: str | None = None
    apiKey: str | None = None
    username: str | None = None
    password: str | None = None
    site: str | None = None
    verifySsl: bool | None = None
    syncMinutes: int | None = None
    clearApiKey: bool = False
    clearPassword: bool = False


@app.get("/api/unifi/config", dependencies=protected)
async def get_unifi_config():
    cfg = unifi.get_config()
    cfg["lastSync"] = db.get_setting("unifi_last_sync")
    return cfg


@app.put("/api/unifi/config", dependencies=protected)
async def put_unifi_config(body: UnifiConfigBody):
    update = body.model_dump(exclude_none=True)
    if "url" in update:
        update["url"] = update["url"].strip().rstrip("/")
    if "syncMinutes" in update:
        update["syncMinutes"] = max(0, update["syncMinutes"])
    unifi.save_config(update)
    return unifi.get_config()


@app.post("/api/unifi/test", dependencies=protected)
async def test_unifi():
    clients = await unifi.fetch_clients()
    named = sum(1 for c in clients if c["displayName"])
    return {"ok": True, "clients": len(clients), "named": named}


@app.get("/api/unifi/preview", dependencies=protected)
async def unifi_preview(profile: str | None = None, since: str = "-30d"):
    clients = await unifi.fetch_clients()
    devices: list[dict] = []
    if profile:
        devices = (
            await nextdns.get_json(f"/profiles/{profile}/analytics/devices", {"from": since, "limit": 500})
        ).get("data", [])
    return {
        "clients": clients,
        "devices": unifi.match_devices(clients, devices),
        "ips": unifi.ip_suggestions(clients),
    }


@app.post("/api/unifi/sync", dependencies=protected)
async def unifi_sync_now():
    try:
        return await run_unifi_sync()
    except unifi.UnifiError as exc:
        db.set_setting("unifi_last_sync", {"at": int(time.time()), "ok": False, "message": str(exc)})
        raise


def _check_path(path: str) -> str:
    if not path.startswith("profiles") or ".." in path:
        raise HTTPException(status_code=404, detail="Not found")
    return "/" + path


@app.get("/api/nextdns/profiles/{profile}/logs/stream", dependencies=protected)
async def stream_logs(profile: str, request: Request):
    params = dict(request.query_params)
    upstream = nextdns.client().build_request(
        "GET",
        f"/profiles/{profile}/logs/stream",
        params=params,
        headers={**nextdns.headers(), "Accept": "text/event-stream"},
        timeout=httpx.Timeout(None, connect=10.0),
    )
    resp = await nextdns.client().send(upstream, stream=True)
    if resp.status_code != 200:
        body = await resp.aread()
        await resp.aclose()
        return Response(body, status_code=resp.status_code, media_type="application/json")

    async def relay():
        try:
            async for chunk in resp.aiter_raw():
                if await request.is_disconnected():
                    break
                yield chunk
        finally:
            await resp.aclose()

    return StreamingResponse(
        relay(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.get("/api/nextdns/profiles/{profile}/logs/download", dependencies=protected)
async def download_logs(profile: str):
    resp = await nextdns.request("GET", f"/profiles/{profile}/logs/download", follow_redirects=False)
    if resp.is_redirect:
        return {"url": resp.headers["location"]}
    if resp.status_code == 200 and resp.headers.get("content-type", "").startswith("application/json"):
        data = resp.json().get("data", {})
        if isinstance(data, dict) and data.get("url"):
            return {"url": data["url"]}
    raise HTTPException(status_code=502, detail=f"NextDNS returned HTTP {resp.status_code} for the log download")


@app.api_route("/api/nextdns/{path:path}", methods=PASSTHROUGH_METHODS, dependencies=protected)
async def passthrough(path: str, request: Request):
    target = _check_path(path)
    body = await request.body()
    resp = await nextdns.request(
        request.method,
        target,
        params=request.query_params.multi_items(),
        content=body or None,
        extra_headers={"Content-Type": "application/json"} if body else None,
    )
    if resp.status_code == 204 or not resp.content:
        return Response(status_code=resp.status_code)
    return Response(
        resp.content,
        status_code=resp.status_code,
        media_type=resp.headers.get("content-type", "application/json"),
    )


@app.api_route("/api/{path:path}", methods=PASSTHROUGH_METHODS)
async def api_not_found(path: str):
    raise HTTPException(status_code=404, detail="Not found")


@app.get("/{path:path}", include_in_schema=False)
async def spa(path: str):
    static = config.STATIC_DIR.resolve()
    candidate = (static / path).resolve()
    if path and candidate.is_file() and static in candidate.parents:
        return FileResponse(candidate)
    index = static / "index.html"
    if not index.exists():
        return JSONResponse({"detail": "Frontend is not built"}, status_code=404)
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
