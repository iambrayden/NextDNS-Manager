import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { nd, type Envelope, type ListEntry, type Profile } from "../api";
import { Card, ConfirmButton, Empty, Modal, PageHeader } from "../components/ui";
import { useApp } from "../state";

const strip = (entries: ListEntry[] = [], keys: (keyof ListEntry)[] = ["id"]) =>
  entries.map((e) => Object.fromEntries(keys.filter((k) => e[k] !== undefined).map((k) => [k, e[k]])));

function cloneBody(p: Profile, name: string) {
  const { tlds, ...security } = p.security;
  const { blocklists, natives, ...privacy } = p.privacy;
  const { services, categories, ...parental } = p.parentalControl;
  return {
    name,
    security: { ...security, tlds: strip(tlds) },
    privacy: { ...privacy, blocklists: strip(blocklists), natives: strip(natives) },
    parentalControl: {
      ...parental,
      services: strip(services, ["id", "active", "recreation"]),
      categories: strip(categories, ["id", "active", "recreation"]),
    },
    denylist: strip(p.denylist, ["id", "active"]),
    allowlist: strip(p.allowlist, ["id", "active"]),
    settings: p.settings,
    rewrites: (p.rewrites ?? []).map((r) => ({ name: r.name, content: r.content })),
  };
}

export default function Profiles() {
  const { profiles, reloadProfiles, toast } = useApp();
  const navigate = useNavigate();
  const [creating, setCreating] = useState<{ name: string; from: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    if (!creating?.name.trim()) return;
    setBusy(true);
    try {
      let body: Record<string, unknown> = { name: creating.name.trim() };
      if (creating.from) {
        const src = await nd<Envelope<Profile>>(`profiles/${creating.from}`);
        body = cloneBody(src.data, creating.name.trim());
      }
      const res = await nd<Envelope<{ id: string }>>("profiles", { method: "POST", body });
      await reloadProfiles();
      toast(`Created ${creating.name.trim()}`);
      setCreating(null);
      navigate(`/p/${res.data.id}/overview`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string, name: string) => {
    try {
      await nd(`profiles/${id}`, { method: "DELETE" });
      toast(`Deleted ${name}`);
      await reloadProfiles();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <>
      <PageHeader
        title="Profiles"
        description="Each profile has its own settings, lists, logs and endpoints."
        actions={
          <button className="btn primary" onClick={() => setCreating({ name: "", from: "" })}>
            New profile
          </button>
        }
      />
      <Card>
        {!profiles?.length ? (
          <Empty>No profiles yet.</Empty>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>ID</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {profiles.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/p/${p.id}/overview`}>{p.name}</Link>
                  </td>
                  <td className="mono muted">{p.id}</td>
                  <td className="right nowrap">
                    <button className="btn tiny" onClick={() => setCreating({ name: `${p.name} copy`, from: p.id })}>
                      Duplicate
                    </button>{" "}
                    <ConfirmButton
                      className="btn tiny danger"
                      title={`Delete ${p.name}?`}
                      message="This deletes the profile with its settings, lists and logs. Devices using its endpoints will stop resolving through it."
                      confirmLabel="Delete profile"
                      onConfirm={() => remove(p.id, p.name)}
                    >
                      Delete
                    </ConfirmButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {creating && (
        <Modal
          title={creating.from ? "Duplicate profile" : "New profile"}
          onClose={() => setCreating(null)}
          footer={
            <>
              <button className="btn" onClick={() => setCreating(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={busy || !creating.name.trim()} onClick={create}>
                Create
              </button>
            </>
          }
        >
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <label className="stack gap-xs">
              <span className="small muted">Name</span>
              <input autoFocus value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} />
            </label>
            <label className="stack gap-xs">
              <span className="small muted">Copy settings from</span>
              <select value={creating.from} onChange={(e) => setCreating({ ...creating, from: e.target.value })}>
                <option value="">Start with NextDNS defaults</option>
                {(profiles ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </form>
        </Modal>
      )}
    </>
  );
}
