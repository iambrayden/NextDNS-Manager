import { useState } from "react";
import { api } from "../api";
import { Card, ErrorBox, Loading, PageHeader, SettingRow, Toggle } from "../components/ui";
import { useApp, useAsync } from "../state";

interface UnifiConfig {
  url: string;
  username: string;
  site: string;
  verifySsl: boolean;
  syncMinutes: number;
  hasApiKey: boolean;
  hasPassword: boolean;
  lastSync?: { at: number; ok: boolean; message?: string; clients?: number; devicesMatched?: number; changed?: number } | null;
}

function NextDnsKey() {
  const { config, reloadConfig, reloadProfiles, toast } = useApp();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      await api("/api/config/nextdns", { method: "PUT", body: { apiKey: key.trim() } });
      setKey("");
      toast("API key saved");
      await reloadConfig();
      await reloadProfiles();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="NextDNS" subtitle="Your API key is at the bottom of your account page on my.nextdns.io.">
      {config?.nextdnsKey === "env" ? (
        <SettingRow title="API key">
          <span className="muted">Set by the NEXTDNS_API_KEY environment variable</span>
        </SettingRow>
      ) : (
        <SettingRow title="API key" description={config?.nextdnsKey === "app" ? "A key is saved. Enter a new one to replace it." : "No key saved yet."}>
          <form
            className="row gap-s"
            onSubmit={(e) => {
              e.preventDefault();
              if (key.trim()) save();
            }}
          >
            <input type="password" value={key} placeholder="API key" onChange={(e) => setKey(e.target.value)} aria-label="NextDNS API key" autoComplete="off" />
            <button className="btn primary" disabled={busy || !key.trim()}>
              Save
            </button>
          </form>
        </SettingRow>
      )}
    </Card>
  );
}

function UnifiSettings() {
  const { reloadConfig, reloadAliases, toast } = useApp();
  const cfg = useAsync(() => api<UnifiConfig>("/api/unifi/config"), []);
  const [form, setForm] = useState<Record<string, string | number | boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);

  if (cfg.loading && !cfg.data) return <Loading />;
  if (cfg.error || !cfg.data) return <ErrorBox message={cfg.error ?? "Could not load UniFi settings"} onRetry={cfg.reload} />;

  const c = cfg.data;
  const val = <K extends keyof UnifiConfig>(k: K) => (k in form ? form[k as string] : c[k]) as UnifiConfig[K];
  const set = (k: string, v: string | number | boolean) => setForm({ ...form, [k]: v });

  const save = async () => {
    setBusy("save");
    try {
      await api("/api/unifi/config", { method: "PUT", body: form });
      setForm({});
      toast("UniFi settings saved");
      await cfg.reload();
      await reloadConfig();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy("test");
    try {
      const res = await api<{ clients: number; named: number }>("/api/unifi/test", { method: "POST" });
      toast(`Connected. ${res.clients} clients, ${res.named} with names.`);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  const sync = async () => {
    setBusy("sync");
    try {
      const res = await api<{ clients: number; devicesMatched: number; changed: number }>("/api/unifi/sync", { method: "POST" });
      toast(`Synced ${res.clients} clients, matched ${res.devicesMatched} devices, ${res.changed} names updated`);
      await reloadAliases();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
      cfg.reload();
    }
  };

  const dirty = Object.keys(form).length > 0;
  const last = c.lastSync;

  return (
    <Card
      title="UniFi"
      subtitle="Pull client names from your UniFi controller and use them as device names."
      actions={
        <>
          <button className="btn" onClick={test} disabled={!!busy || dirty}>
            Test connection
          </button>
          <button className="btn" onClick={sync} disabled={!!busy || dirty}>
            Sync now
          </button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <SettingRow title="Controller URL" description="For example https://192.168.1.1 for a UniFi console.">
          <input value={val("url")} placeholder="https://192.168.1.1" onChange={(e) => set("url", e.target.value)} aria-label="Controller URL" />
        </SettingRow>
        <SettingRow
          title="API key"
          description={
            <>
              Recommended. Create one in UniFi Network under Settings → Control Plane → Integrations.
              {c.hasApiKey && " A key is saved."}
            </>
          }
        >
          <div className="row gap-s">
            <input type="password" autoComplete="off" value={(form.apiKey as string) ?? ""} placeholder={c.hasApiKey ? "••••••••" : "API key"} onChange={(e) => set("apiKey", e.target.value)} aria-label="UniFi API key" />
            {c.hasApiKey && (
              <button type="button" className="btn tiny ghost" onClick={() => set("clearApiKey", true)}>
                Remove
              </button>
            )}
          </div>
        </SettingRow>
        <SettingRow title="Username and password" description="Use a local UniFi account if you can't use an API key.">
          <div className="row gap-s wrap">
            <input value={val("username")} placeholder="Username" onChange={(e) => set("username", e.target.value)} aria-label="UniFi username" autoComplete="off" />
            <input type="password" autoComplete="new-password" value={(form.password as string) ?? ""} placeholder={c.hasPassword ? "••••••••" : "Password"} onChange={(e) => set("password", e.target.value)} aria-label="UniFi password" />
          </div>
        </SettingRow>
        <SettingRow title="Site" description="Usually “default”.">
          <input value={val("site")} onChange={(e) => set("site", e.target.value)} aria-label="Site" />
        </SettingRow>
        <SettingRow title="Verify TLS certificate" description="Leave off for the self-signed certificate UniFi ships with.">
          <Toggle label="Verify TLS" checked={!!val("verifySsl")} onChange={(v) => set("verifySsl", v)} />
        </SettingRow>
        <SettingRow
          title="Automatic sync"
          description="Re-import names on a schedule. Names you set yourself are never overwritten. 0 turns it off."
        >
          <div className="row gap-s">
            <input type="number" min={0} className="narrow" value={val("syncMinutes")} onChange={(e) => set("syncMinutes", Number(e.target.value))} aria-label="Sync interval in minutes" />
            <span className="muted small">minutes</span>
          </div>
        </SettingRow>
        <div className="row gap-s pad-top">
          <span className="muted small grow">
            {last
              ? last.ok
                ? `Last sync ${new Date(last.at * 1000).toLocaleString()}: ${last.clients} clients, ${last.changed} names updated`
                : `Last sync failed ${new Date(last.at * 1000).toLocaleString()}: ${last.message}`
              : "Never synced"}
          </span>
          {dirty && (
            <button type="button" className="btn" onClick={() => setForm({})}>
              Discard
            </button>
          )}
          <button className="btn primary" disabled={!dirty || busy === "save"}>
            Save
          </button>
        </div>
      </form>
    </Card>
  );
}

export default function Integrations() {
  return (
    <>
      <PageHeader title="Integrations" />
      <NextDnsKey />
      <UnifiSettings />
    </>
  );
}
