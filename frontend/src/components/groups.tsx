import { api, type Group } from "../api";
import { groupColor } from "../groups";
import { useApp } from "../state";

export function GroupTag({ group }: { group: Group | null }) {
  if (!group) return null;
  return (
    <span className="group-tag">
      <span className="group-dot" style={{ background: groupColor(group.color) }} />
      {group.name}
    </span>
  );
}

export function useAssignGroup() {
  const { setGroups, toast } = useApp();
  return async (kind: "device" | "ip", key: string, groupId: number | null) => {
    try {
      const res = await api<{ data: Group[] }>("/api/groups/members", { method: "PUT", body: { kind, key, groupId } });
      setGroups(res.data);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
}

export function GroupSelect({ device }: { device: { id: string; localIp?: string } }) {
  const { groups, groupOf } = useApp();
  const assign = useAssignGroup();
  const current = groupOf(device);
  const explicit = groups.some((g) => g.members.some((m) => m.kind === "device" && m.key === device.id));
  if (!groups.length) return <span className="muted small">–</span>;
  return (
    <select
      value={current && explicit ? String(current.id) : ""}
      aria-label="Group"
      onChange={(e) => assign("device", device.id, e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">{current && !explicit ? `${current.name} (subnet)` : "No group"}</option>
      {groups.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
    </select>
  );
}
