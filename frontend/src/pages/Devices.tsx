import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, nd, qs, type Alias, type Device, type Envelope, type LogEntry } from "../api";
import { BarList } from "../components/charts";
import { GroupSelect } from "../components/groups";
import { Card, Empty, ErrorBox, Loading, Modal, PageHeader, Segmented, formatNumber, formatPercent, timeAgo } from "../components/ui";
import { matchFingerprint, type Fingerprint } from "../fingerprints";
import { useApp, useAsync } from "../state";
import { RANGES, rangeFrom } from "./Overview";

interface DeviceMatch {
  kind: "device";
  key: string;
  current: string;
  localIp: string;
  suggested: string;
  mac: string;
  matchedBy: "ip" | "hostname";
}

interface IpMatch {
  kind: "ip";
  key: string;
  suggested: string;
  mac: string;
  fixed: boolean;
  online: boolean;
}

interface Preview {
  clients: unknown[];
  devices: DeviceMatch[];
  ips: IpMatch[];
}

function AliasInput({ initial, placeholder, onSave }: { initial: string; placeholder: string; onSave: (v: string) => Promise<void> }) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const dirty = value.trim() !== initial;
  const save = async () => {
    if (!dirty) return;
    setBusy(true);
    try {
      await onSave(value.trim());
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="row gap-s"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <input value={value} placeholder={placeholder} onChange={(e) => setValue(e.target.value)} aria-label="Custom name" />
      {dirty && (
        <button className="btn small primary" disabled={busy}>
          Save
        </button>
      )}
    </form>
  );
}

function UnifiImport({ pid, onClose }: { pid: string; onClose: () => void }) {
  const { aliases, setAliases, toast } = useApp();
  const preview = useAsync(() => api<Preview>(`/api/unifi/preview${qs({ profile: pid })}`), [pid]);
  const existing = useMemo(() => new Map(aliases.map((a) => [`${a.kind}:${a.key}`, a])), [aliases]);
  const [selected, setSelected] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => [...(preview.data?.devices ?? []), ...(preview.data?.ips ?? [])], [preview.data]);
  const effective =
    selected ??
    new Set(
      rows
        .filter((r) => {
          const cur = existing.get(`${r.kind}:${r.key}`);
          return !cur || (cur.source !== "manual" && cur.name !== r.suggested);
        })
        .map((r) => `${r.kind}:${r.key}`),
    );

  const toggle = (id: string) => {
    const next = new Set(effective);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const apply = async () => {
    setBusy(true);
    try {
      const items = rows
        .filter((r) => effective.has(`${r.kind}:${r.key}`))
        .map((r) => ({ kind: r.kind, key: r.key, name: r.suggested, source: "unifi" }));
      const res = await api<{ changed: number; data: Alias[] }>("/api/aliases", { method: "POST", body: { items } });
      setAliases(res.data);
      toast(`Imported ${items.length} name${items.length === 1 ? "" : "s"} from UniFi`);
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const currentName = (kind: string, key: string) => existing.get(`${kind}:${key}`)?.name;

  return (
    <Modal
      title="Import device names from UniFi"
      onClose={onClose}
      wide
      footer={
        <>
          <span className="muted small grow">{effective.size} selected</span>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={apply} disabled={busy || !effective.size}>
            Import selected
          </button>
        </>
      }
    >
      {preview.loading ? (
        <Loading label="Reading clients from UniFi" />
      ) : preview.error ? (
        <ErrorBox message={preview.error} onRetry={preview.reload} />
      ) : (
        <>
          <p className="muted small">
            Found {preview.data?.clients.length ?? 0} UniFi clients. Devices are matched to NextDNS by local IP first, then by hostname. IP
            names label any log entry that reports that local IP, which also covers devices NextDNS cannot identify on its own.
          </p>
          <h3>NextDNS devices</h3>
          {!preview.data?.devices.length ? (
            <Empty>No NextDNS devices matched a UniFi client.</Empty>
          ) : (
            <table className="table compact">
              <thead>
                <tr>
                  <th />
                  <th>NextDNS device</th>
                  <th>UniFi name</th>
                  <th>Matched by</th>
                </tr>
              </thead>
              <tbody>
                {preview.data.devices.map((r) => {
                  const id = `device:${r.key}`;
                  return (
                    <tr key={id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={effective.has(id)}
                          onChange={() => toggle(id)}
                          aria-label={`Import ${r.suggested}`}
                        />
                      </td>
                      <td>
                        {currentName("device", r.key) ?? r.current ?? r.key}
                        <div className="muted small">{r.localIp}</div>
                      </td>
                      <td>{r.suggested}</td>
                      <td className="muted small">{r.matchedBy === "ip" ? "Local IP" : "Hostname"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <h3>IP addresses</h3>
          {!preview.data?.ips.length ? (
            <Empty>UniFi did not return any named clients with an IP address.</Empty>
          ) : (
            <table className="table compact">
              <thead>
                <tr>
                  <th />
                  <th>IP</th>
                  <th>UniFi name</th>
                  <th>Current name</th>
                </tr>
              </thead>
              <tbody>
                {preview.data.ips.map((r) => {
                  const id = `ip:${r.key}`;
                  return (
                    <tr key={id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={effective.has(id)}
                          onChange={() => toggle(id)}
                          aria-label={`Import ${r.suggested}`}
                        />
                      </td>
                      <td className="mono">
                        {r.key}
                        {r.fixed && <span className="tag">fixed</span>}
                      </td>
                      <td>{r.suggested}</td>
                      <td className="muted">{currentName("ip", r.key) ?? "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </>
      )}
    </Modal>
  );
}

interface SourceIp {
  ip: string;
  queries: number;
  network?: { isp?: string; asn?: number; cellular?: boolean; vpn?: boolean };
  geo?: { city?: string; countryCode?: string };
}

const PLAIN_PROTOCOLS = new Set(["UDP", "TCP"]);

function UnidentifiedBreakdown({ pid, range, queries, total }: { pid: string; range: string; queries: number; total: number }) {
  const data = useAsync(async () => {
    const p = qs({ from: rangeFrom(range), device: "__UNIDENTIFIED__", limit: 10 });
    const get = <T,>(path: string) =>
      nd<Envelope<T[]>>(`profiles/${pid}/analytics/${path}${p}`)
        .then((r) => r.data)
        .catch(() => [] as T[]);
    const [protocols, ips, domains] = await Promise.all([
      get<{ protocol: string; queries: number }>("protocols"),
      get<SourceIp>("ips"),
      get<{ domain: string; queries: number }>("domains"),
    ]);
    return { protocols, ips, domains };
  }, [pid, range]);

  const d = data.data;
  const plain = (d?.protocols ?? []).filter((p) => PLAIN_PROTOCOLS.has(p.protocol)).reduce((n, p) => n + p.queries, 0);
  const encrypted = (d?.protocols ?? []).reduce((n, p) => n + p.queries, 0) - plain;

  return (
    <Card
      title="Where unidentified queries come from"
      subtitle={`${formatNumber(queries)} queries (${formatPercent(queries, total)} of all traffic) reached NextDNS without a device name or local IP, so custom names can't be attached to them.`}
    >
      {data.loading && !d ? (
        <Loading />
      ) : data.error ? (
        <ErrorBox message={data.error} onRetry={data.reload} />
      ) : (
        <>
          <div className="grid-3">
            <div>
              <h3>By protocol</h3>
              <BarList total={queries} items={(d?.protocols ?? []).map((r) => ({ key: r.protocol, label: r.protocol, value: r.queries }))} />
            </div>
            <div>
              <h3>By source IP</h3>
              <BarList
                total={queries}
                items={(d?.ips ?? []).map((r) => ({
                  key: r.ip,
                  label: <span className="mono">{r.ip}</span>,
                  sub: [r.network?.isp, r.geo?.city, r.network?.cellular ? "cellular" : null, r.network?.vpn ? "VPN" : null].filter(Boolean).join(" · "),
                  value: r.queries,
                }))}
              />
            </div>
            <div>
              <h3>Top domains</h3>
              <BarList total={queries} items={(d?.domains ?? []).map((r) => ({ key: r.domain, label: r.domain, value: r.queries }))} />
            </div>
          </div>
          <div className="hint-list">
            {plain > 0 && (
              <p>
                <strong>{formatPercent(plain, queries)} is plain DNS (UDP/TCP).</strong> That traffic arrives through your linked IP, which never carries
                device details. Usually something on the network is using the NextDNS IPv4 servers directly, or the gateway is forwarding to them.
              </p>
            )}
            {encrypted > 0 && (
              <p>
                <strong>{formatPercent(encrypted, queries)} is encrypted but unnamed.</strong> A router or device is using this profile's DoH/DoT endpoint
                without a device name, so NextDNS sees one anonymous client. UniFi's built-in Encrypted DNS works this way: every client behind it
                shows up as unidentified.
              </p>
            )}
            <p className="muted small">
              To name these devices, route their DNS through the NextDNS CLI with client reporting on (for example on the UDM Pro, or the host already
              reporting local IPs), and point every network and VLAN at it.
            </p>
          </div>
        </>
      )}
    </Card>
  );
}

interface Detected {
  fp: Fingerprint;
  queries: number;
  domains: { domain: string; queries: number }[];
  lastSeen: string | null;
}

function DetectedDevices({ pid, range }: { pid: string; range: string }) {
  const data = useAsync(async () => {
    const [domains, logs] = await Promise.all([
      nd<Envelope<{ domain: string; queries: number }[]>>(
        `profiles/${pid}/analytics/domains${qs({ from: rangeFrom(range), device: "__UNIDENTIFIED__", limit: 500 })}`,
      )
        .then((r) => r.data)
        .catch(() => []),
      nd<Envelope<LogEntry[]>>(`profiles/${pid}/logs${qs({ device: "__UNIDENTIFIED__", limit: 1000 })}`)
        .then((r) => r.data)
        .catch(() => [] as LogEntry[]),
    ]);
    const found = new Map<string, Detected>();
    for (const row of domains) {
      const fp = matchFingerprint(row.domain);
      if (!fp) continue;
      const entry = found.get(fp.id) ?? { fp, queries: 0, domains: [], lastSeen: null };
      entry.queries += row.queries;
      entry.domains.push(row);
      found.set(fp.id, entry);
    }
    for (const log of logs) {
      const fp = matchFingerprint(log.domain);
      if (!fp) continue;
      const entry = found.get(fp.id) ?? { fp, queries: 0, domains: [], lastSeen: null };
      if (!entry.lastSeen || log.timestamp > entry.lastSeen) entry.lastSeen = log.timestamp;
      found.set(fp.id, entry);
    }
    return [...found.values()].sort((a, b) => b.queries - a.queries);
  }, [pid, range]);

  return (
    <Card
      title="Devices detected in unidentified traffic"
      subtitle="Guessed from the domains unidentified clients look up. This tells you which kinds of devices are hiding in that traffic, not how many of each."
    >
      {data.loading && !data.data ? (
        <Loading label="Looking for known devices" />
      ) : data.error ? (
        <ErrorBox message={data.error} onRetry={data.reload} />
      ) : !data.data?.length ? (
        <Empty>No known device types found in unidentified traffic.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table compact">
            <thead>
              <tr>
                <th>Looks like</th>
                <th>Kind</th>
                <th>Matched domains</th>
                <th className="right">Queries</th>
                <th className="right">Last seen</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((d) => (
                <tr key={d.fp.id}>
                  <td>{d.fp.name}</td>
                  <td className="muted small">{d.fp.kind}</td>
                  <td className="small mono">
                    {d.domains
                      .sort((a, b) => b.queries - a.queries)
                      .slice(0, 3)
                      .map((x) => x.domain)
                      .join(", ") || "–"}
                    {d.domains.length > 3 && <span className="muted"> +{d.domains.length - 3}</span>}
                  </td>
                  <td className="right">{d.queries ? formatNumber(d.queries) : "–"}</td>
                  <td className="right nowrap muted small">{d.lastSeen ? timeAgo(d.lastSeen) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default function Devices() {
  const { pid = "" } = useParams();
  const { aliases, setAliases, config, toast } = useApp();
  const [range, setRange] = useState<string>("-30d");
  const [importing, setImporting] = useState(false);
  const [newIp, setNewIp] = useState({ ip: "", name: "" });
  const devices = useAsync(
    () => nd<Envelope<Device[]>>(`profiles/${pid}/analytics/devices${qs({ from: rangeFrom(range), limit: 500 })}`).then((r) => r.data),
    [pid, range],
  );

  const aliasMap = useMemo(() => new Map(aliases.map((a) => [`${a.kind}:${a.key}`, a])), [aliases]);
  const ipAliases = aliases.filter((a) => a.kind === "ip");

  const saveAlias = async (kind: "device" | "ip", key: string, name: string) => {
    try {
      const res = name
        ? await api<{ data: Alias[] }>("/api/aliases", { method: "POST", body: { items: [{ kind, key, name }] } })
        : await api<{ data: Alias[] }>(`/api/aliases/${kind}/${encodeURIComponent(key)}`, { method: "DELETE" });
      setAliases(res.data);
      toast(name ? `Saved “${name}”` : "Custom name removed");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <>
      <PageHeader
        title="Devices"
        description="Give devices names you will recognise. Custom names show up on the overview, in logs and in filters."
        actions={
          config?.unifiConfigured ? (
            <button className="btn primary" onClick={() => setImporting(true)}>
              Import from UniFi
            </button>
          ) : (
            <Link className="btn" to="/integrations">
              Connect UniFi
            </Link>
          )
        }
      />

      <Card
        title="Devices seen by NextDNS"
        actions={<Segmented label="Time range" value={range} options={[...RANGES]} onChange={setRange} />}
      >
        {devices.error && <ErrorBox message={devices.error} onRetry={devices.reload} />}
        {devices.loading && !devices.data ? (
          <Loading />
        ) : !devices.data?.length ? (
          <Empty>No devices have sent queries in this period.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Custom name</th>
                  <th>NextDNS name</th>
                  <th>Model</th>
                  <th>Local IP</th>
                  <th>Group</th>
                  <th className="right">Queries</th>
                </tr>
              </thead>
              <tbody>
                {devices.data.map((d) => {
                  const unidentified = d.id === "__UNIDENTIFIED__";
                  const alias = aliasMap.get(`device:${d.id}`);
                  const ipAlias = d.localIp ? aliasMap.get(`ip:${d.localIp}`) : undefined;
                  return (
                    <tr key={d.id}>
                      <td>
                        {unidentified ? (
                          <span className="muted">Unidentified devices</span>
                        ) : (
                          <>
                            <AliasInput
                              key={`${d.id}-${alias?.name ?? ""}`}
                              initial={alias?.name ?? ""}
                              placeholder={ipAlias?.name ?? d.name ?? "Add a name"}
                              onSave={(v) => saveAlias("device", d.id, v)}
                            />
                            {alias?.source === "unifi" && <span className="tag">from UniFi</span>}
                            {!alias && ipAlias && <span className="tag">IP name</span>}
                          </>
                        )}
                      </td>
                      <td>{d.name || <span className="muted">–</span>}</td>
                      <td className="muted">{d.model || "–"}</td>
                      <td className="mono">{d.localIp || "–"}</td>
                      <td>{unidentified ? <span className="muted">–</span> : <GroupSelect device={d} />}</td>
                      <td className="right">{formatNumber(d.queries)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small pad-top">
          NextDNS identifies a device when it connects with its own name: the NextDNS app, a DoH link ending in a device name, a DoT/DoQ
          hostname prefix, or the NextDNS CLI on your router with client reporting on. Everything else appears as “Unidentified”. Leave a
          custom name empty and save to remove it.
        </p>
      </Card>

      {(() => {
        const unidentified = devices.data?.find((d) => d.id === "__UNIDENTIFIED__");
        const total = (devices.data ?? []).reduce((n, d) => n + d.queries, 0);
        return unidentified && unidentified.queries > 0 ? (
          <>
            <UnidentifiedBreakdown pid={pid} range={range} queries={unidentified.queries} total={total} />
            <DetectedDevices pid={pid} range={range} />
          </>
        ) : null;
      })()}

      <Card
        title="Names by local IP"
        subtitle="Used when a log entry includes a local IP and the device has no custom name. Works best with fixed IPs."
      >
        <form
          className="row gap-s wrap pad-bottom"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newIp.ip.trim() || !newIp.name.trim()) return;
            await saveAlias("ip", newIp.ip.trim(), newIp.name.trim());
            setNewIp({ ip: "", name: "" });
          }}
        >
          <input
            placeholder="192.168.1.20"
            value={newIp.ip}
            onChange={(e) => setNewIp({ ...newIp, ip: e.target.value })}
            aria-label="IP address"
          />
          <input
            placeholder="Living room TV"
            value={newIp.name}
            onChange={(e) => setNewIp({ ...newIp, name: e.target.value })}
            aria-label="Name"
          />
          <button className="btn primary">Add</button>
        </form>
        {!ipAliases.length ? (
          <Empty>No IP names yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table compact">
              <thead>
                <tr>
                  <th>IP</th>
                  <th>Name</th>
                  <th>Source</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {ipAliases.map((a) => (
                  <tr key={a.key}>
                    <td className="mono">{a.key}</td>
                    <td>
                      <AliasInput
                        key={`${a.key}-${a.name}`}
                        initial={a.name}
                        placeholder="Name"
                        onSave={(v) => saveAlias("ip", a.key, v)}
                      />
                    </td>
                    <td className="muted small">{a.source === "unifi" ? "UniFi" : "Manual"}</td>
                    <td className="right">
                      <button className="btn tiny ghost" onClick={() => saveAlias("ip", a.key, "")}>
                        Remove
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {importing && (
        <UnifiImport
          pid={pid}
          onClose={() => {
            setImporting(false);
            devices.reload();
          }}
        />
      )}
    </>
  );
}
