import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api, nd, qs, type Device, type Envelope, type LogEntry } from "../api";
import { ConfirmButton, Empty, ErrorBox, Loading, PageHeader, Segmented, StatusBadge, Toggle } from "../components/ui";
import { useApp, useAsync } from "../state";

const STATUS_OPTIONS = [
  { value: "", label: "All" },
  { value: "blocked", label: "Blocked" },
  { value: "allowed", label: "Allowed" },
];

const LIVE_LIMIT = 500;

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export default function Logs() {
  const { pid = "" } = useParams();
  const { deviceName, hasAlias, toast } = useApp();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [device, setDevice] = useState("");
  const [raw, setRaw] = useState(false);
  const [live, setLive] = useState(false);
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = useDebounced(search.trim(), 400);
  const seq = useRef(0);

  const devices = useAsync(
    () => nd<Envelope<Device[]>>(`profiles/${pid}/analytics/devices${qs({ from: "-30d", limit: 200 })}`).then((r) => r.data),
    [pid],
  );

  const filters = useCallback(
    (extra: Record<string, string | number | undefined> = {}) =>
      qs({ search: q || undefined, status: status || undefined, device: device || undefined, raw: raw ? 1 : undefined, ...extra }),
    [q, status, device, raw],
  );

  const load = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const res = await nd<Envelope<LogEntry[]>>(`profiles/${pid}/logs${filters({ limit: 100 })}`);
      if (id !== seq.current) return;
      setEntries(res.data);
      setCursor(res.meta?.pagination?.cursor ?? null);
      setError(null);
    } catch (e) {
      if (id === seq.current) setError((e as Error).message);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [pid, filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!live) return;
    const source = new EventSource(`/api/nextdns/profiles/${pid}/logs/stream${filters()}`);
    source.onmessage = (ev) => {
      try {
        const entry = JSON.parse(ev.data) as LogEntry;
        setEntries((prev) => [entry, ...prev].slice(0, LIVE_LIMIT));
      } catch {
        return;
      }
    };
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) {
        toast("The live log stream was closed", "error");
        setLive(false);
      }
    };
    return () => source.close();
  }, [live, pid, filters, toast]);

  const loadMore = async () => {
    if (!cursor) return;
    setLoadingMore(true);
    try {
      const res = await nd<Envelope<LogEntry[]>>(`profiles/${pid}/logs${filters({ limit: 100, cursor })}`);
      setEntries((prev) => [...prev, ...res.data]);
      setCursor(res.meta?.pagination?.cursor ?? null);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setLoadingMore(false);
    }
  };

  const addToList = async (list: "denylist" | "allowlist", domain: string) => {
    try {
      await nd(`profiles/${pid}/${list}`, { method: "POST", body: { id: domain, active: true } });
      toast(`${domain} added to the ${list}`);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const download = async () => {
    try {
      const res = await api<{ url: string }>(`/api/nextdns/profiles/${pid}/logs/download`);
      window.location.href = res.url;
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const clear = async () => {
    try {
      await nd(`profiles/${pid}/logs`, { method: "DELETE" });
      toast("Logs cleared");
      setEntries([]);
      setCursor(null);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <>
      <PageHeader
        title="Logs"
        actions={
          <>
            <button className="btn" onClick={download}>
              Download
            </button>
            <ConfirmButton
              title="Clear all logs"
              message="This permanently deletes every query log stored for this profile. Analytics are cleared too."
              confirmLabel="Clear logs"
              onConfirm={clear}
            >
              Clear logs
            </ConfirmButton>
          </>
        }
      />
      <div className="toolbar">
        <input
          type="search"
          placeholder="Search domains"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          aria-label="Search domains"
        />
        <Segmented label="Status" value={status} options={STATUS_OPTIONS} onChange={setStatus} />
        <select value={device} onChange={(e) => setDevice(e.target.value)} aria-label="Device">
          <option value="">All devices</option>
          {(devices.data ?? []).map((d) => (
            <option key={d.id} value={d.id}>
              {deviceName(d)}
            </option>
          ))}
        </select>
        <label className="row gap-s small">
          <Toggle checked={raw} onChange={setRaw} label="Show all queries" /> All query types
        </label>
        <label className="row gap-s small">
          <Toggle checked={live} onChange={setLive} label="Live" />
          {live ? <span className="live-dot">Live</span> : "Live"}
        </label>
      </div>

      {error && <ErrorBox message={error} onRetry={load} />}
      {loading && !entries.length ? (
        <Loading />
      ) : !entries.length ? (
        <Empty>No queries match these filters.</Empty>
      ) : (
        <div className={`table-wrap${loading ? " stale" : ""}`}>
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Domain</th>
                <th>Device</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <tr key={`${e.timestamp}-${e.domain}-${i}`}>
                  <td className="nowrap muted small" title={new Date(e.timestamp).toLocaleString()}>
                    {new Date(e.timestamp).toLocaleTimeString()}
                    <div>{new Date(e.timestamp).toLocaleDateString()}</div>
                  </td>
                  <td>
                    <div className="domain">{e.domain}</div>
                    <div className="muted small">
                      {[e.type, e.protocol, e.encrypted === false ? "unencrypted" : null, e.tracker ? `tracker: ${e.tracker}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </td>
                  <td>
                    <div className={hasAlias(e.device) ? "alias" : ""}>{deviceName(e.device)}</div>
                    <div className="muted small">{[e.device?.localIp, e.clientIp].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td>
                    <StatusBadge status={e.status} />
                    {e.reasons?.length ? <div className="muted small">{e.reasons.map((r) => r.name).join(", ")}</div> : null}
                  </td>
                  <td className="nowrap right">
                    {e.status === "blocked" ? (
                      <button className="btn tiny ghost" onClick={() => addToList("allowlist", e.domain)}>
                        Allow
                      </button>
                    ) : (
                      <button className="btn tiny ghost" onClick={() => addToList("denylist", e.domain)}>
                        Block
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {cursor && !live && (
            <div className="center pad">
              <button className="btn" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Loading…" : "Load more"}
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}
