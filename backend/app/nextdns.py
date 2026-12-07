import httpx

from . import config, db


class NotConfigured(Exception):
    pass


def api_key() -> str:
    return config.NEXTDNS_API_KEY or db.get_setting("nextdns_api_key", "") or ""


def key_source() -> str | None:
    if config.NEXTDNS_API_KEY:
        return "env"
    if db.get_setting("nextdns_api_key"):
        return "app"
    return None


_client: httpx.AsyncClient | None = None


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            base_url=config.NEXTDNS_API_BASE,
            timeout=httpx.Timeout(30.0, connect=10.0),
            headers={"User-Agent": "nextdns-manager"},
        )
    return _client


def headers() -> dict[str, str]:
    key = api_key()
    if not key:
        raise NotConfigured()
    return {"X-Api-Key": key}


async def request(method: str, path: str, extra_headers: dict | None = None, **kwargs) -> httpx.Response:
    return await client().request(method, path, headers={**headers(), **(extra_headers or {})}, **kwargs)


async def get_json(path: str, params: dict | None = None) -> dict:
    resp = await request("GET", path, params=params)
    resp.raise_for_status()
    return resp.json()


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None
