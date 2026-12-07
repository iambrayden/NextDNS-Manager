import { useMemo, useState } from "react";
import type { ListEntry } from "../api";
import { catalogName, type CatalogItem } from "../catalog";
import { Empty, Toggle } from "./ui";

type Mutate = (method: string, path: string, body?: Record<string, unknown>, message?: string) => Promise<boolean>;

export function DomainList({
  path,
  entries,
  mutate,
  placeholder = "example.com",
  noun,
  withActive = true,
}: {
  path: string;
  entries: ListEntry[];
  mutate: Mutate;
  placeholder?: string;
  noun: string;
  withActive?: boolean;
}) {
  const [value, setValue] = useState("");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? entries.filter((e) => e.id.toLowerCase().includes(f)) : entries;
  }, [entries, filter]);

  const add = async () => {
    const ids = value
      .split(/[\s,]+/)
      .map((v) => v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
      .filter(Boolean);
    if (!ids.length) return;
    setBusy(true);
    let ok = true;
    for (const id of ids) {
      ok = (await mutate("POST", path, withActive ? { id, active: true } : { id })) && ok;
    }
    setBusy(false);
    if (ok) setValue("");
  };

  return (
    <div>
      <form
        className="row gap-s wrap pad-bottom"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          className="grow"
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={`Add ${noun}`}
        />
        <button className="btn primary" disabled={busy || !value.trim()}>
          Add
        </button>
        {entries.length > 8 && (
          <input type="search" placeholder="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter" />
        )}
      </form>
      {!shown.length ? (
        <Empty>{entries.length ? "Nothing matches the filter." : `No ${noun}s yet.`}</Empty>
      ) : (
        <ul className="entry-list">
          {shown.map((e) => (
            <li key={e.id} className={withActive && e.active === false ? "inactive" : ""}>
              {withActive && (
                <Toggle
                  checked={e.active !== false}
                  label={`Enable ${e.id}`}
                  onChange={(v) => mutate("PATCH", `${path}/${encodeURIComponent(e.id)}`, { active: v })}
                />
              )}
              <span className="mono grow truncate">{e.id}</span>
              <button className="btn tiny ghost" onClick={() => mutate("DELETE", `${path}/${encodeURIComponent(e.id)}`, undefined, `${e.id} removed`)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function CatalogList({
  path,
  entries,
  catalog,
  mutate,
  noun,
  withActive,
  withRecreation,
  detail,
}: {
  path: string;
  entries: ListEntry[];
  catalog: CatalogItem[];
  mutate: Mutate;
  noun: string;
  withActive?: boolean;
  withRecreation?: boolean;
  detail?: (e: ListEntry) => string | undefined;
}) {
  const [choice, setChoice] = useState("");
  const [custom, setCustom] = useState("");
  const present = new Set(entries.map((e) => e.id));
  const available = catalog.filter((c) => !present.has(c.id));

  const add = async (id: string) => {
    if (!id) return;
    const body: Record<string, unknown> = { id };
    if (withActive) body.active = true;
    if (withRecreation) body.recreation = false;
    const ok = await mutate("POST", path, body, `${catalogName(catalog, id)} added`);
    if (ok) {
      setChoice("");
      setCustom("");
    }
  };

  return (
    <div>
      <div className="row gap-s wrap pad-bottom">
        <select value={choice} onChange={(e) => setChoice(e.target.value)} aria-label={`Choose a ${noun}`}>
          <option value="">Add a {noun}…</option>
          {available.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button className="btn primary" disabled={!choice} onClick={() => add(choice)}>
          Add
        </button>
        <form
          className="row gap-s"
          onSubmit={(e) => {
            e.preventDefault();
            add(custom.trim());
          }}
        >
          <input placeholder={`Other ${noun} ID`} value={custom} onChange={(e) => setCustom(e.target.value)} aria-label={`Custom ${noun} ID`} />
          <button className="btn" disabled={!custom.trim()}>
            Add by ID
          </button>
        </form>
      </div>
      {!entries.length ? (
        <Empty>No {noun}s enabled.</Empty>
      ) : (
        <ul className="entry-list">
          {withRecreation && (
            <li className="entry-head muted small">
              {withActive && <span className="col-toggle">Active</span>}
              <span className="grow">Name</span>
              <span className="col-toggle" title="Allowed during recreation time">
                Recreation
              </span>
              <span className="col-action" />
            </li>
          )}
          {entries.map((e) => (
            <li key={e.id} className={withActive && e.active === false ? "inactive" : ""}>
              {withActive && (
                <span className="col-toggle">
                  <Toggle
                    checked={e.active !== false}
                    label={`Enable ${e.id}`}
                    onChange={(v) => mutate("PATCH", `${path}/${encodeURIComponent(e.id)}`, { active: v })}
                  />
                </span>
              )}
              <span className="grow">
                <span>{e.name || catalogName(catalog, e.id)}</span>
                {detail?.(e) && <span className="muted small"> · {detail(e)}</span>}
              </span>
              {withRecreation && (
                <span className="col-toggle">
                  <Toggle
                    checked={!!e.recreation}
                    label={`Allow ${e.id} during recreation time`}
                    onChange={(v) => mutate("PATCH", `${path}/${encodeURIComponent(e.id)}`, { recreation: v })}
                  />
                </span>
              )}
              <span className="col-action">
                <button className="btn tiny ghost" onClick={() => mutate("DELETE", `${path}/${encodeURIComponent(e.id)}`, undefined, `${catalogName(catalog, e.id)} removed`)}>
                  Remove
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
