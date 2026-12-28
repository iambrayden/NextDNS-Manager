import { useState, type ReactNode } from "react";
import { CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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

const SLICE_COLORS = ["var(--series-1)", "var(--series-2)", "var(--cat-3)", "var(--cat-4)", "var(--cat-5)", "var(--cat-6)"];
const MAX_SLICES = SLICE_COLORS.length;

export interface Slice {
  key: string;
  label: string;
  value: number;
  color?: string;
}

function foldSlices(items: Slice[]): (Slice & { color: string })[] {
  const sorted = items.filter((i) => i.value > 0);
  const keep = sorted.length > MAX_SLICES ? sorted.slice(0, MAX_SLICES - 1) : sorted;
  const rest = sorted.slice(keep.length);
  const out = keep.map((s, i) => ({ ...s, color: s.color ?? SLICE_COLORS[i] }));
  if (rest.length) {
    out.push({ key: "__other", label: `Other (${rest.length})`, value: rest.reduce((n, s) => n + s.value, 0), color: "var(--cat-other)" });
  }
  return out;
}

function SliceTooltip({ active, payload, total }: { active?: boolean; payload?: { payload: Slice & { color: string } }[]; total: number }) {
  if (!active || !payload?.length) return null;
  const s = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <div className="row gap-s">
        <span className="swatch" style={{ background: s.color }} /> {s.label}
      </div>
      <div>
        <strong>{formatNumber(s.value)}</strong> <span className="muted">({formatPercent(s.value, total)})</span>
      </div>
    </div>
  );
}

export function DonutChart({
  items,
  centerLabel = "queries",
  empty = "No data for this period",
  wide,
}: {
  items: Slice[];
  centerLabel?: string;
  empty?: string;
  wide?: boolean;
}) {
  const [active, setActive] = useState<string | null>(null);
  const slices = foldSlices(items);
  const total = slices.reduce((n, s) => n + s.value, 0);
  if (!total) return <div className="empty small">{empty}</div>;
  return (
    <div className={`donut${wide ? " wide" : ""}`}>
      <div className="donut-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={slices}
              dataKey="value"
              nameKey="label"
              innerRadius="62%"
              outerRadius="100%"
              startAngle={90}
              endAngle={-270}
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive={false}
              onMouseEnter={(_, i) => setActive(slices[i]?.key ?? null)}
              onMouseLeave={() => setActive(null)}
            >
              {slices.map((s) => (
                <Cell key={s.key} fill={s.color} opacity={active && active !== s.key ? 0.45 : 1} />
              ))}
            </Pie>
            <Tooltip content={<SliceTooltip total={total} />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center">
          <strong>{compactNumber(total)}</strong>
          <span className="muted small">{centerLabel}</span>
        </div>
      </div>
      <ul className="donut-legend">
        {slices.map((s) => (
          <li
            key={s.key}
            className={active === s.key ? "active" : ""}
            onMouseEnter={() => setActive(s.key)}
            onMouseLeave={() => setActive(null)}
            title={`${formatNumber(s.value)} queries`}
          >
            <span className="swatch" style={{ background: s.color }} />
            <span className="grow truncate">{s.label}</span>
            <span className="value">
              {formatPercent(s.value, total)} <span className="muted small">{compactNumber(s.value)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
