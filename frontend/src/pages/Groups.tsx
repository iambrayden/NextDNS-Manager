import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { api, nd, qs, type Device, type Envelope, type Group } from "../api";
import { DonutChart } from "../components/charts";
import { GroupSelect, useAssignGroup } from "../components/groups";
import { Card, ConfirmButton, Empty, ErrorBox, Loading, Modal, PageHeader, Segmented, formatNumber, formatPercent } from "../components/ui";
import { GROUP_COLORS, groupColor } from "../groups";
import { useApp, useAsync } from "../state";
import { RANGES, rangeFrom } from "./Overview";

interface Draft {
  id?: number;
  name: string;
  color: number;
  subnets: string;
}

function GroupEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const { setGroups, toast } = useApp();
  const [form, setForm] = useState(draft);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        name: form.name.trim(),
        color: form.color,
        subnets: form.subnets
          .split(/[\s,]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await api<{ data: Group[] }>(form.id ? `/api/groups/${form.id}` : "/api/groups", {
        method: form.id ? "PATCH" : "POST",
        body,
      });
      setGroups(res.data);
      toast(form.id ? "Group saved" : `Created ${body.name}`);
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={form.id ? "Edit group" : "New group"}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={busy || !form.name.trim()} onClick={save}>
            Save
          </button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.name.trim()) save();
        }}
      >
        <label className="stack gap-xs">
          <span className="small muted">Name</span>
          <input autoFocus value={form.name} placeholder="Infrastructure" onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </label>
        <div className="stack gap-xs">
          <span className="small muted">Color</span>
          <div className="color-picker" role="radiogroup" aria-label="Color">
            {GROUP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={form.color === c}
                aria-label={`Color ${c}`}
                className={form.color === c ? "active" : ""}
                style={{ background: groupColor(c) }}
                onClick={() => setForm({ ...form, color: c })}
              />
            ))}
          </div>
        </div>
        <label className="stack gap-xs">
          <span className="small muted">Subnets (optional)</span>
          <input value={form.subnets} placeholder="172.16.15.0/24, 172.16.20.0/24" onChange={(e) => setForm({ ...form, subnets: e.target.value })} />
          <span className="small muted">
            Devices with a local IP in these ranges join the group automatically, such as a whole VLAN. Devices you assign by hand always win.
          </span>
        </label>
      </form>
    </Modal>
  );
}

export default function Groups() {
  const { pid = "" } = useParams();
  const { groups, setGroups, groupOf, deviceName, toast } = useApp();
  const assign = useAssignGroup();
  const [range, setRange] = useState<string>("-30d");
  const [editing, setEditing] = useState<Draft | null>(null);
  const devices = useAsync(
    () => nd<Envelope<Device[]>>(`profiles/${pid}/analytics/devices${qs({ from: rangeFrom(range), limit: 500 })}`).then((r) => r.data),
    [pid, range],
  );

  const stats = useMemo(() => {
    const byGroup = new Map<number, Device[]>();
    const ungrouped: Device[] = [];
    let unidentified = 0;
    let total = 0;
    for (const d of devices.data ?? []) {
      total += d.queries;
      if (d.id === "__UNIDENTIFIED__") {
        unidentified += d.queries;
        continue;
      }
      const g = groupOf(d);
      if (g) byGroup.set(g.id, [...(byGroup.get(g.id) ?? []), d]);
      else ungrouped.push(d);
    }
    return { byGroup, ungrouped, unidentified, total };
  }, [devices.data, groupOf]);

  const remove = async (g: Group) => {
    try {
      const res = await api<{ data: Group[] }>(`/api/groups/${g.id}`, { method: "DELETE" });
      setGroups(res.data);
      toast(`Deleted ${g.name}`);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const explicitly = (g: Group, d: Device) => g.members.some((m) => m.kind === "device" && m.key === d.id);
  const sum = (list: Device[]) => list.reduce((n, d) => n + d.queries, 0);

  return (
    <>
      <PageHeader
        title="Groups"
        description="Sort devices into groups such as Infrastructure, Phones or Kids. Groups show up on the overview, in logs and as a filter."
        actions={
          <>
            <Segmented label="Time range" value={range} options={[...RANGES]} onChange={setRange} />
            <button className="btn primary" onClick={() => setEditing({ name: "", color: (groups.length % 8) + 1, subnets: "" })}>
              New group
            </button>
          </>
        }
      />
      {devices.error && <ErrorBox message={devices.error} onRetry={devices.reload} />}
      {devices.loading && !devices.data ? (
        <Loading />
      ) : (
        <>
          {groups.length > 0 && (
            <Card title="Queries by group">
              <DonutChart
                wide
                items={[
                  ...groups.map((g) => ({ key: `g${g.id}`, label: g.name, value: sum(stats.byGroup.get(g.id) ?? []), color: groupColor(g.color) })),
                  { key: "ungrouped", label: "No group", value: sum(stats.ungrouped), color: "var(--cat-other)" },
                  { key: "unidentified", label: "Unidentified", value: stats.unidentified, color: "var(--axis)" },
                ]}
              />
            </Card>
          )}
          {!groups.length && (
            <Card>
              <Empty>No groups yet. Create one, then assign devices to it or give it a subnet.</Empty>
            </Card>
          )}
          {groups.map((g) => {
            const members = stats.byGroup.get(g.id) ?? [];
            const queries = sum(members);
            return (
              <Card
                key={g.id}
                title={
                  <span className="group-card-head">
                    <span className="group-dot" style={{ background: groupColor(g.color) }} />
                    {g.name}
                  </span>
                }
                subtitle={`${members.length} device${members.length === 1 ? "" : "s"} · ${formatNumber(queries)} queries (${formatPercent(queries, stats.total)})${
                  g.subnets.length ? ` · ${g.subnets.join(", ")}` : ""
                }`}
                actions={
                  <>
                    <button className="btn small" onClick={() => setEditing({ id: g.id, name: g.name, color: g.color, subnets: g.subnets.join(", ") })}>
                      Edit
                    </button>
                    <ConfirmButton
                      className="btn small danger"
                      title={`Delete ${g.name}?`}
                      message="The group is removed and its devices become ungrouped. Device names are kept."
                      confirmLabel="Delete group"
                      onConfirm={() => remove(g)}
                    >
                      Delete
                    </ConfirmButton>
                  </>
                }
              >
                {!members.length ? (
                  <Empty>No devices in this group for this period.</Empty>
                ) : (
                  <div className="table-wrap">
                    <table className="table compact">
                      <thead>
                        <tr>
                          <th>Device</th>
                          <th>Local IP</th>
                          <th>Added by</th>
                          <th className="right">Queries</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {members.map((d) => (
                          <tr key={d.id}>
                            <td>{deviceName(d)}</td>
                            <td className="mono">{d.localIp || "–"}</td>
                            <td className="muted small">{explicitly(g, d) ? "Assigned" : "Subnet"}</td>
                            <td className="right">{formatNumber(d.queries)}</td>
                            <td className="right">
                              {explicitly(g, d) && (
                                <button className="btn tiny ghost" onClick={() => assign("device", d.id, null)}>
                                  Remove
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            );
          })}
          {groups.length > 0 && (
            <Card title="Devices without a group" subtitle="Pick a group for each device.">
              {!stats.ungrouped.length ? (
                <Empty>Every identified device is in a group.</Empty>
              ) : (
                <div className="table-wrap">
                  <table className="table compact">
                    <thead>
                      <tr>
                        <th>Device</th>
                        <th>Local IP</th>
                        <th className="right">Queries</th>
                        <th>Group</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.ungrouped.map((d) => (
                        <tr key={d.id}>
                          <td>{deviceName(d)}</td>
                          <td className="mono">{d.localIp || "–"}</td>
                          <td className="right">{formatNumber(d.queries)}</td>
                          <td>
                            <GroupSelect device={d} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      )}
      {editing && <GroupEditor draft={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
