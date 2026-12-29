# NextDNS Manager

A self-hosted dashboard for managing NextDNS through its API. Runs as a single Docker container.

- **Overview**: query totals, queries over time, top and blocked domains, block reasons, devices, query types, protocols, encryption, DNSSEC, IP versions, destination countries and big tech traffic. Filter by time range and device.
- **Logs**: search and filter by status and device, page through history, live tail, one-click allow or block, download, clear.
- **Devices**: custom names for every device, by NextDNS device ID or by local IP. Names apply across the overview, logs and filters.
- **UniFi import**: pull client names from a UniFi controller and match them to NextDNS devices, on demand or on a schedule.
- **Security, Privacy, Parental control**: every toggle, blocklists, native tracking protection, blocked TLDs, services, categories and the recreation schedule.
- **Denylist, Allowlist, Rewrites**: add, enable, disable, remove.
- **Settings**: log retention, storage location, IP and domain dropping, block page, performance options, Web3, profile name.
- **Setup**: DoH, DoT and linked IP endpoints with copy buttons.
- **Profiles**: create, duplicate with all settings, delete. Switch profiles from the sidebar.

Your NextDNS API key stays on the server. The browser only talks to this app.

## Quick start

```bash
cp .env.example .env
docker compose up -d
```

Open `http://<host>:8080`. Get your API key from the bottom of the account page on [my.nextdns.io](https://my.nextdns.io/account). Put it in `NEXTDNS_API_KEY`, or paste it into **Integrations** once the app is running.

## Deploying on Komodo

1. In Komodo, create a **Stack** and point it at this repository (`iambrayden/NextDNS-Manager`, branch `main`). The stack uses `compose.yaml` by default.
2. Under **Environment**, add at least:
   ```
   NEXTDNS_API_KEY=your-key
   APP_PASSWORD=a-strong-password
   ```
   Add the `UNIFI_*` variables too if you want them set from the environment rather than in the app.
3. Deploy. The stack pulls `ghcr.io/iambrayden/nextdns-manager:latest`, which GitHub Actions builds for amd64 and arm64 on every push to `main`.
4. To update, redeploy the stack, or turn on Komodo's image update polling for automatic updates.

To build on the Komodo host instead of pulling from GHCR, set the stack's compose files to `compose.yaml` and `compose.build.yaml`.

The first image push creates the package on GHCR. If Komodo can't pull it, open the package settings on GitHub and set its visibility to public, or add a GHCR registry account in Komodo.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8080` | Host port in `compose.yaml` |
| `NEXTDNS_API_KEY` | | NextDNS API key. If empty, set it in the app under Integrations. |
| `APP_PASSWORD` | | Password for the dashboard. **Set this** unless something else in front of the app handles access control. |
| `SECRET_KEY` | generated | Signs session cookies. Generated and stored in `/data` when empty. |
| `COOKIE_SECURE` | `false` | Set to `true` when serving over HTTPS. |
| `SESSION_DAYS` | `30` | How long a sign-in lasts |
| `UNIFI_URL` | | UniFi console or controller URL, e.g. `https://192.168.1.1` |
| `UNIFI_API_KEY` | | UniFi Network API key (recommended) |
| `UNIFI_USERNAME` / `UNIFI_PASSWORD` | | Local UniFi account, used when no API key is set |
| `UNIFI_SITE` | `default` | UniFi site name |
| `UNIFI_VERIFY_SSL` | `false` | Verify the controller's TLS certificate |
| `UNIFI_SYNC_MINUTES` | `0` | Automatic UniFi sync interval in minutes. `0` turns it off. |

UniFi settings saved in the app take priority over the environment variables.

Device names, settings saved in the app, and the session secret live in SQLite at `/data/manager.db`. Keep the `/data` volume. If you bind-mount a host folder instead of the named volume, make it writable by UID 1000.

## Device names and UniFi

NextDNS identifies a device only when the device reports a name: the NextDNS apps, a DoH URL ending in a device name (`https://dns.nextdns.io/<profile>/Living-Room-TV`), a DoT/DoQ hostname prefix, or the [NextDNS CLI](https://github.com/nextdns/nextdns) on your router with `report-client-info` on. Anything else shows up as "Unidentified".

There are two kinds of custom name:

- **Device names** attach to a NextDNS device ID. They take priority.
- **IP names** attach to a local IP. They label any log entry that reports that IP, which helps with devices NextDNS sees but can't name. They work best with fixed IPs.

**Import from UniFi** on the Devices page reads every client UniFi knows about, including offline clients with fixed IPs. It matches clients to NextDNS devices by local IP first, then by hostname, and shows a preview before anything is saved. Automatic sync does the same on a schedule, and never overwrites a name you typed yourself.

For a UniFi API key, open UniFi Network and go to **Settings → Control Plane → Integrations**. A read-only local account works as well.

When UniFi forwards all DNS to NextDNS over DoH itself, NextDNS sees every query as coming from the gateway. Per-device names then need the NextDNS CLI on the gateway, or NextDNS configured on each device.

## Development

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
DATA_DIR=./data NEXTDNS_API_KEY=your-key uvicorn app.main:app --reload --port 8000
```

```bash
cd frontend
npm install
npm run dev
```

Vite serves the UI on port 5173 and proxies `/api` to the backend on port 8000.

## How it works

- `backend/` is a FastAPI app. It proxies `/api/nextdns/*` to `https://api.nextdns.io` with your API key, relays the live log stream, stores device names in SQLite, and talks to UniFi.
- `frontend/` is a React + TypeScript app built with Vite and served by the backend.

### Groups

Create groups such as Infrastructure, Phones or Kids on the **Groups** page. Assign devices by hand, or give a group one or more subnets (for example `172.16.15.0/24`) so every device in that range joins it automatically. Groups appear as a pie and stat tiles on the overview, as tags and a filter in logs, and as a column on the Devices page.

### Devices hiding in unidentified traffic

The Devices page lists device types it recognizes in unidentified traffic (Roku, Apple, Samsung TV, Echo, Xbox, Windows PCs and more), based on the domains they look up, with when each was last seen.

### Notes on denylist and allowlist entries

Each denylist and allowlist entry can have a note explaining why it is there. Add one when you add the domain, edit it later from the list, or type a reason when you block or allow a domain from the logs or overview. Notes are stored in this app's database (in `/data`), since NextDNS itself has no place for them.

Allowlist entries also show what was blocking the domain (for example a blocklist, a security feature or a parental control category). It is saved when you allow a domain from the logs or overview, and looked up once in your logs for entries that were already on the list.
