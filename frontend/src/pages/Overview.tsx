import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { nd, qs, type Device, type Envelope } from "../api";
import { BarList, DonutChart, QueriesChart, type SeriesPoint } from "../components/charts";
import { Card, ErrorBox, Loading, PageHeader, Segmented, compactNumber, formatNumber, formatPercent } from "../components/ui";
import { GroupTag } from "../components/groups";
import { AddToListModal } from "../components/notes";
import { groupColor } from "../groups";
import { useApp, useAsync } from "../state";

export const RANGES = [
  { value: "-15min", label: "15 minutes" },
  { value: "-1h", label: "1 hour" },
  { value: "-1d", label: "24 hours" },
  { value: "-7d", label: "7 days" },
  { value: "-30d", label: "30 days" },
  { value: "-3M", label: "3 months" },
] as const;

type Range = (typeof RANGES)[number]["value"];

const SHORT_RANGES: Record<string, { minutes: number; interval: number }> = {
  "-15min": { minutes: 15, interval: 60 },
  "-1h": { minutes: 60, interval: 120 },
};

export function rangeFrom(range: string): string {
  const short = SHORT_RANGES[range];
  return short ? new Date(Date.now() - short.minutes * 60_000).toISOString() : range;
}

function seriesInterval(range: string): number | undefined {
  return SHORT_RANGES[range]?.interval;
}

interface Named {
  queries: number;
  [k: string]: unknown;
}

const countryNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(undefined, { type: "region" }) : null;

function countryName(code: string): string {
  try {
    return countryNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export default function Overview() {
  const { pid = "" } = useParams();
  const { deviceName, groups, groupOf } = useApp();
  const [range, setRange] = useState<Range>("-7d");
  const [device, setDevice] = useState("");

  const devices = useAsync(
    () => nd<Envelope<Device[]>>(`profiles/${pid}/analytics/devices${qs({ from: rangeFrom(range), limit: 100 })}`).then((r) => r.data),
    [pid, range],
  );

  const data = useAsync(async () => {
    const base = `profiles/${pid}/analytics`;
    const p = (extra: Record<string, string | number> = {}) => qs({ from: rangeFrom(range), device: device || undefined, ...extra });
    const get = (path: string, extra?: Record<string, string | number>) =>
      nd<Envelope<Named[]>>(`${base}/${path}${p(extra)}`).catch(() => ({ data: [] as Named[] }) as Envelope<Named[]>);
    const [status, series, top, blocked, reasons, types, protocols, encryption, dnssec, ipVersions, countries, gafam] =
      await Promise.all([
        get("status"),
        nd<Envelope<{ status: string; queries: number[] }[]>>(`${base}/status;series${p(seriesInterval(range) ? { interval: seriesInterval(range)! } : {})}`).catch(() => null),
        get("domains", { limit: 10 }),
        get("domains", { status: "blocked", limit: 10 }),
        get("reasons", { limit: 10 }),
        get("queryTypes", { limit: 10 }),
        get("protocols"),
        get("encryption"),
        get("dnssec"),
        get("ipVersions"),
        get("destinations", { type: "countries", limit: 10 }),
        get("destinations", { type: "gafam" }),
      ]);
    return { status, series, top, blocked, reasons, types, protocols, encryption, dnssec, ipVersions, countries, gafam };
  }, [pid, range, device]);

  const totals = useMemo(() => {
    const rows = data.data?.status.data ?? [];
    const by = (s: string) => (rows.find((r) => r.status === s)?.queries as number) ?? 0;
    const total = rows.reduce((sum, r) => sum + (r.queries ?? 0), 0);
    return { total, blocked: by("blocked"), allowed: by("allowed") };
  }, [data.data]);

  const series: SeriesPoint[] = useMemo(() => {
    const s = data.data?.series;
    const times = s?.meta?.series?.times ?? [];
    if (!s || !times.length) return [];
    return times.map((t, i) => {
      let total = 0;
      let blocked = 0;
      for (const row of s.data) {
        const v = row.queries[i] ?? 0;
        total += v;
        if (row.status === "blocked") blocked += v;
      }
      return { time: new Date(t).getTime(), total, blocked };
    });
  }, [data.data]);

  const namedDevices = useMemo(() => (devices.data ?? []).filter((dv) => dv.id !== "__UNIDENTIFIED__"), [devices.data]);

  const groupStats = useMemo(() => {
    const byGroup = new Map<number, { queries: number; devices: number }>();
    let none = 0;
    let unidentified = 0;
    let total = 0;
    for (const dv of devices.data ?? []) {
      total += dv.queries;
      if (dv.id === "__UNIDENTIFIED__") {
        unidentified += dv.queries;
        continue;
      }
      const g = groupOf(dv);
      if (g) {
        const cur = byGroup.get(g.id) ?? { queries: 0, devices: 0 };
        byGroup.set(g.id, { queries: cur.queries + dv.queries, devices: cur.devices + 1 });
      } else none += dv.queries;
    }
    const rows = groups
      .map((g) => ({ group: g, ...(byGroup.get(g.id) ?? { queries: 0, devices: 0 }) }))
      .sort((a, b) => b.queries - a.queries);
    const slices = [
      ...rows.map((r) => ({ key: `g${r.group.id}`, label: r.group.name, value: r.queries, color: groupColor(r.group.color) })),
      { key: "none", label: "No group", value: none, color: "var(--cat-other)" },
      { key: "unidentified", label: "Unidentified", value: unidentified, color: "var(--axis)" },
    ];
    return { rows, slices, total };
  }, [devices.data, groups, groupOf]);

  const [pending, setPending] = useState<{ list: "denylist" | "allowlist"; domain: string } | null>(null);
  const listAction = (list: "denylist" | "allowlist", domain: string) => setPending({ list, domain });

  const d = data.data;
  const slices = (rows: Named[] | undefined, label: (r: Named) => string, key: (r: Named) => string) =>
    [...(rows ?? [])].sort((a, b) => b.queries - a.queries).map((r) => ({ key: key(r), label: label(r), value: r.queries }));
  const simple = (rows: Named[] | undefined, label: (r: Named) => string, key: (r: Named) => string) =>
    (rows ?? []).map((r) => ({ key: key(r), label: label(r), value: r.queries }));

  return (
    <>
      <PageHeader
        title="Overview"
        actions={
          <>
            <select value={device} onChange={(e) => setDevice(e.target.value)} aria-label="Device">
              <option value="">All devices</option>
              {(devices.data ?? []).map((dv) => (
                <option key={dv.id} value={dv.id}>
                  {deviceName(dv)}
                </option>
              ))}
            </select>
            <Segmented label="Time range" value={range} options={[...RANGES]} onChange={setRange} />
          </>
        }
      />
      {data.error && <ErrorBox message={data.error} onRetry={data.reload} />}
      {data.loading && !d ? (
        <Loading />
      ) : (
        <div className={`stack-l${data.loading ? " stale" : ""}`}>
          <div className="stats">
            <div className="stat">
              <div className="stat-label">Queries</div>
              <div className="stat-value">{formatNumber(totals.total)}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Blocked</div>
              <div className="stat-value">{formatNumber(totals.blocked)}</div>
              <div className="muted small">{formatPercent(totals.blocked, totals.total)} of all queries</div>
            </div>
            <div className="stat">
              <div className="stat-label">Allowed by allowlist</div>
              <div className="stat-value">{formatNumber(totals.allowed)}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Devices seen</div>
              <div className="stat-value">{formatNumber(devices.data?.length ?? 0)}</div>
            </div>
          </div>

          {groups.length > 0 ? (
            <Card
              title="Groups"
              actions={
                <Link className="btn small" to={`/p/${pid}/groups`}>
                  Manage groups
                </Link>
              }
            >
              <div className="group-overview">
                <DonutChart wide items={groupStats.slices} />
                <div className="group-tiles">
                  {groupStats.rows.map((r) => (
                    <div key={r.group.id} className="group-tile" style={{ borderLeftColor: groupColor(r.group.color) }}>
                      <div className="stat-label">{r.group.name}</div>
                      <div className="stat-value">{compactNumber(r.queries)}</div>
                      <div className="muted small">
                        {formatPercent(r.queries, groupStats.total)} of queries · {r.devices} device{r.devices === 1 ? "" : "s"}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          ) : (
            <Card>
              <div className="row gap-s wrap">
                <span className="muted grow">Sort devices into groups like Infrastructure or Phones to see queries by group here.</span>
                <Link className="btn small" to={`/p/${pid}/groups`}>
                  Create groups
                </Link>
              </div>
            </Card>
          )}

          <Card title="Queries over time">
            <QueriesChart data={series} />
          </Card>

          <div className="grid-3">
            <Card title="Query status">
              <DonutChart
                items={[
                  { key: "default", label: "Resolved", value: totals.total - totals.blocked - totals.allowed, color: "var(--series-1)" },
                  { key: "blocked", label: "Blocked", value: totals.blocked, color: "var(--series-2)" },
                  { key: "allowed", label: "Allowed by allowlist", value: totals.allowed, color: "var(--cat-3)" },
                ]}
              />
            </Card>
            <Card title="Devices">
              <DonutChart items={namedDevices.map((dv) => ({ key: dv.id, label: deviceName(dv), value: dv.queries }))} />
            </Card>
            <Card title="Protocols">
              <DonutChart items={slices(d?.protocols.data, (r) => r.protocol as string, (r) => r.protocol as string)} />
            </Card>
            <Card title="Query types">
              <DonutChart items={slices(d?.types.data, (r) => (r.name as string) ?? String(r.type), (r) => String(r.type))} />
            </Card>
            <Card title="Big tech companies" subtitle="Google, Apple, Facebook, Amazon, Microsoft">
              <DonutChart
                items={slices(
                  d?.gafam.data,
                  (r) => {
                    const c = r.company as string;
                    return !c || c === "others" ? "Everyone else" : c.charAt(0).toUpperCase() + c.slice(1);
                  },
                  (r) => String(r.company),
                )}
              />
            </Card>
            <Card title="Traffic destinations" subtitle="Top countries">
              <DonutChart items={slices(d?.countries.data, (r) => countryName(r.code as string), (r) => r.code as string)} />
            </Card>
          </div>

          <div className="grid-2">
            <Card title="Top domains">
              <BarList
                total={totals.total}
                items={(d?.top.data ?? []).map((r) => ({
                  key: r.domain as string,
                  label: r.domain as string,
                  value: r.queries,
                  action: (
                    <button className="btn tiny ghost" onClick={() => listAction("denylist", r.domain as string)}>
                      Block
                    </button>
                  ),
                }))}
              />
            </Card>
            <Card title="Top blocked domains">
              <BarList
                tone="series-2"
                total={totals.blocked}
                items={(d?.blocked.data ?? []).map((r) => ({
                  key: r.domain as string,
                  label: r.domain as string,
                  value: r.queries,
                  action: (
                    <button className="btn tiny ghost" onClick={() => listAction("allowlist", r.domain as string)}>
                      Allow
                    </button>
                  ),
                }))}
              />
            </Card>
            <Card title="Block reasons">
              <BarList tone="series-2" total={totals.blocked} items={simple(d?.reasons.data, (r) => r.name as string, (r) => r.id as string)} />
            </Card>
            <Card title="Devices">
              <BarList
                total={namedDevices.reduce((n, dv) => n + dv.queries, 0)}
                items={namedDevices.slice(0, 10).map((dv) => ({
                  key: dv.id,
                  label: (
                    <span className="row gap-s">
                      {deviceName(dv)} <GroupTag group={groupOf(dv)} />
                    </span>
                  ),
                  sub: [dv.model, dv.localIp].filter(Boolean).join(" · "),
                  value: dv.queries,
                }))}
              />
            </Card>
            <Card title="Encryption">
              <BarList total={totals.total} items={simple(d?.encryption.data, (r) => (r.encrypted ? "Encrypted" : "Unencrypted"), (r) => String(r.encrypted))} />
            </Card>
            <Card title="DNSSEC and IP versions">
              <BarList
                total={totals.total}
                items={[
                  ...simple(d?.dnssec.data, (r) => (r.validated ? "DNSSEC validated" : "Not validated"), (r) => `dnssec-${r.validated}`),
                  ...simple(d?.ipVersions.data, (r) => `IPv${r.version}`, (r) => `ip-${r.version}`),
                ]}
              />
            </Card>
          </div>
        </div>
      )}
      {pending && <AddToListModal pid={pid} list={pending.list} domain={pending.domain} onClose={() => setPending(null)} />}
    </>
  );
}
