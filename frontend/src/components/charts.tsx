import type { ReactNode } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compactNumber, formatNumber, formatPercent } from "./ui";

export interface BarItem {
  key: string;
  label: ReactNode;
  sub?: ReactNode;
  value: number;
  action?: ReactNode;
}

export function BarList({ items, total, tone = "series-1", empty = "No data for this period" }: {
  items: BarItem[];
  total?: number;
  tone?: "series-1" | "series-2";
  empty?: string;
}) {
  if (!items.length) return <div className="empty small">{empty}</div>;
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="barlist">
      {items.map((item) => (
        <li key={item.key} title={`${formatNumber(item.value)} queries`}>
          <div className="barlist-bar" style={{ width: `${(item.value / max) * 100}%` }} data-tone={tone} />
          <div className="barlist-label">
            <span className="truncate">{item.label}</span>
            {item.sub && <span className="muted small truncate">{item.sub}</span>}
          </div>
          {item.action && <div className="barlist-action">{item.action}</div>}
          <div className="barlist-value">
            {compactNumber(item.value)}
            {total ? <span className="muted small"> {formatPercent(item.value, total)}</span> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export interface SeriesPoint {
  time: number;
  total: number;
  blocked: number;
}

function tickLabel(time: number, spanHours: number): string {
  const d = new Date(time);
  if (spanHours <= 48) return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function SeriesTooltip({ active, payload }: { active?: boolean; payload?: { payload: SeriesPoint }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <div className="muted small">{new Date(p.time).toLocaleString()}</div>
      <div className="row gap-s">
        <span className="swatch" data-tone="series-1" /> All queries <strong>{formatNumber(p.total)}</strong>
      </div>
      <div className="row gap-s">
        <span className="swatch" data-tone="series-2" /> Blocked <strong>{formatNumber(p.blocked)}</strong>
        <span className="muted">({formatPercent(p.blocked, p.total)})</span>
      </div>
    </div>
  );
}

export function QueriesChart({ data }: { data: SeriesPoint[] }) {
  if (!data.length) return <div className="empty small">No data for this period</div>;
  const spanHours = (data[data.length - 1].time - data[0].time) / 3_600_000;
  return (
    <div className="chart-wrap">
      <div className="legend" aria-hidden="true">
        <span><span className="swatch" data-tone="series-1" /> All queries</span>
        <span><span className="swatch" data-tone="series-2" /> Blocked</span>
      </div>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis
            dataKey="time"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => tickLabel(t, spanHours)}
            tick={{ fill: "var(--text-2)", fontSize: 12 }}
            axisLine={{ stroke: "var(--axis)" }}
            tickLine={false}
            minTickGap={40}
          />
          <YAxis
            tickFormatter={(v: number) => compactNumber(v)}
            tick={{ fill: "var(--text-2)", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            width={48}
          />
          <Tooltip content={<SeriesTooltip />} cursor={{ stroke: "var(--axis)", strokeWidth: 1 }} />
          <Line type="monotone" dataKey="total" name="All queries" stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} isAnimationActive={false} />
          <Line type="monotone" dataKey="blocked" name="Blocked" stroke="var(--series-2)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--surface)" }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
