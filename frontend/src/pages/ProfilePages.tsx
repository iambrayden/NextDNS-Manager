import { useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import type { Profile, RecreationTimes } from "../api";
import {
  BLOCKLISTS,
  CATEGORIES,
  DAYS,
  LOG_LOCATIONS,
  NATIVES,
  PERFORMANCE_FEATURES,
  RETENTION_OPTIONS,
  SECURITY_FEATURES,
  SERVICES,
} from "../catalog";
import { CatalogList, DomainList } from "../components/lists";
import { Card, Empty, ErrorBox, Loading, PageHeader, SettingRow, Toggle, formatNumber } from "../components/ui";
import { useProfile } from "../state";

type ProfileApi = ReturnType<typeof useProfile>;

function WithProfile({ children }: { children: (p: Profile, api: ProfileApi) => ReactNode }) {
  const { pid = "" } = useParams();
  const api = useProfile(pid);
  if (api.loading && !api.profile) return <Loading />;
  if (api.error && !api.profile) return <ErrorBox message={api.error} onRetry={api.reload} />;
  if (!api.profile) return null;
  return <>{children(api.profile, api)}</>;
}

export function Security() {
  return (
    <WithProfile>
      {(p, { mutate }) => (
        <>
          <PageHeader title="Security" description="Protection against malware, phishing and other threats." />
          <Card>
            {SECURITY_FEATURES.map((f) => (
              <SettingRow key={f.id} title={f.name} description={f.description}>
                <Toggle
                  label={f.name}
                  checked={!!p.security[f.id]}
                  onChange={(v) => mutate("PATCH", "security", { [f.id]: v }, `${f.name} ${v ? "on" : "off"}`)}
                />
              </SettingRow>
            ))}
          </Card>
          <Card title="Blocked top-level domains" subtitle="Block every domain under a TLD, such as .zip or .xyz.">
            <DomainList path="security/tlds" entries={p.security.tlds ?? []} mutate={mutate} noun="TLD" placeholder="zip" withActive={false} />
          </Card>
        </>
      )}
    </WithProfile>
  );
}

export function Privacy() {
  return (
    <WithProfile>
      {(p, { mutate }) => (
        <>
          <PageHeader title="Privacy" description="Blocklists for ads and trackers, plus tracking built into devices." />
          <Card title="Blocklists">
            <CatalogList
              path="privacy/blocklists"
              entries={p.privacy.blocklists ?? []}
              catalog={BLOCKLISTS}
              mutate={mutate}
              noun="blocklist"
              detail={(e) =>
                [e.entries ? `${formatNumber(e.entries)} entries` : null, e.updatedOn ? `updated ${new Date(e.updatedOn).toLocaleDateString()}` : null]
                  .filter(Boolean)
                  .join(", ") || undefined
              }
            />
          </Card>
          <Card title="Native tracking protection" subtitle="Block tracking and telemetry built into operating systems and devices.">
            <CatalogList path="privacy/natives" entries={p.privacy.natives ?? []} catalog={NATIVES} mutate={mutate} noun="vendor" />
          </Card>
          <Card>
            <SettingRow title="Block disguised third-party trackers" description="Catch trackers hidden behind first-party CNAME records.">
              <Toggle
                label="Block disguised trackers"
                checked={!!p.privacy.disguisedTrackers}
                onChange={(v) => mutate("PATCH", "privacy", { disguisedTrackers: v })}
              />
            </SettingRow>
            <SettingRow title="Allow affiliate and tracking links" description="Let affiliate links and links in marketing emails work.">
              <Toggle
                label="Allow affiliate links"
                checked={!!p.privacy.allowAffiliate}
                onChange={(v) => mutate("PATCH", "privacy", { allowAffiliate: v })}
              />
            </SettingRow>
          </Card>
        </>
      )}
    </WithProfile>
  );
}

function RecreationEditor({ p, mutate }: { p: Profile; mutate: ProfileApi["mutate"] }) {
  const current = p.parentalControl.recreation ?? {};
  const [times, setTimes] = useState<RecreationTimes>(current.times ?? {});
  const [timezone, setTimezone] = useState(current.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [busy, setBusy] = useState(false);

  const setDay = (day: string, enabled: boolean) => {
    const next = { ...times };
    if (enabled) next[day] = next[day] ?? { start: "18:00:00", end: "20:00:00" };
    else delete next[day];
    setTimes(next);
  };
  const setTime = (day: string, field: "start" | "end", value: string) =>
    setTimes({ ...times, [day]: { ...times[day], [field]: value.length === 5 ? `${value}:00` : value } });

  return (
    <Card
      title="Recreation time"
      subtitle="During these hours, services and categories marked “Recreation” are allowed."
      actions={
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await mutate("PATCH", "parentalControl", { recreation: { times, timezone } }, "Recreation time saved");
            setBusy(false);
          }}
        >
          Save schedule
        </button>
      }
    >
      <div className="recreation">
        {DAYS.map((day) => {
          const t = times[day];
          return (
            <div key={day} className="recreation-day">
              <label className="row gap-s">
                <Toggle checked={!!t} onChange={(v) => setDay(day, v)} label={`Recreation on ${day}`} />
                <span className="cap">{day}</span>
              </label>
              {t ? (
                <div className="row gap-s">
                  <input type="time" value={t.start.slice(0, 5)} onChange={(e) => setTime(day, "start", e.target.value)} aria-label={`${day} start`} />
                  <span className="muted">to</span>
                  <input type="time" value={t.end.slice(0, 5)} onChange={(e) => setTime(day, "end", e.target.value)} aria-label={`${day} end`} />
                </div>
              ) : (
                <span className="muted small">No recreation time</span>
              )}
            </div>
          );
        })}
        <label className="row gap-s pad-top">
          <span className="muted small">Time zone</span>
          <input value={timezone} onChange={(e) => setTimezone(e.target.value)} aria-label="Time zone" />
        </label>
      </div>
    </Card>
  );
}

export function Parental() {
  return (
    <WithProfile>
      {(p, { mutate }) => (
        <>
          <PageHeader title="Parental control" description="Block apps, games and kinds of content, with an optional recreation schedule." />
          <Card title="Websites, apps and games">
            <CatalogList
              path="parentalControl/services"
              entries={p.parentalControl.services ?? []}
              catalog={SERVICES}
              mutate={mutate}
              noun="service"
              withActive
              withRecreation
            />
          </Card>
          <Card title="Categories">
            <CatalogList
              path="parentalControl/categories"
              entries={p.parentalControl.categories ?? []}
              catalog={CATEGORIES}
              mutate={mutate}
              noun="category"
              withActive
              withRecreation
            />
          </Card>
          <Card>
            <SettingRow title="Enforce SafeSearch" description="Filter explicit results on Google, Bing, DuckDuckGo and others.">
              <Toggle label="SafeSearch" checked={!!p.parentalControl.safeSearch} onChange={(v) => mutate("PATCH", "parentalControl", { safeSearch: v })} />
            </SettingRow>
            <SettingRow title="Enforce YouTube Restricted Mode" description="Hide videos that may contain mature content.">
              <Toggle
                label="YouTube Restricted Mode"
                checked={!!p.parentalControl.youtubeRestrictedMode}
                onChange={(v) => mutate("PATCH", "parentalControl", { youtubeRestrictedMode: v })}
              />
            </SettingRow>
            <SettingRow title="Block bypass methods" description="Block VPNs, proxies and alternative DNS providers.">
              <Toggle label="Block bypass" checked={!!p.parentalControl.blockBypass} onChange={(v) => mutate("PATCH", "parentalControl", { blockBypass: v })} />
            </SettingRow>
          </Card>
          <RecreationEditor key={JSON.stringify(p.parentalControl.recreation ?? {})} p={p} mutate={mutate} />
        </>
      )}
    </WithProfile>
  );
}

export function DomainListPage({ list }: { list: "denylist" | "allowlist" }) {
  const deny = list === "denylist";
  const { pid = "" } = useParams();
  return (
    <WithProfile>
      {(p, { mutate }) => (
        <>
          <PageHeader
            title={deny ? "Denylist" : "Allowlist"}
            description={
              deny
                ? "Domains blocked no matter what. Subdomains are blocked too."
                : "Domains always allowed, even if a blocklist or security feature would block them. Subdomains are included."
            }
          />
          <Card>
            <DomainList
              path={list}
              entries={p[list] ?? []}
              mutate={mutate}
              noun="domain"
              placeholder="example.com (separate several with spaces)"
              notesFor={{ pid, list }}
            />
          </Card>
        </>
      )}
    </WithProfile>
  );
}

export function Rewrites() {
  const [form, setForm] = useState({ name: "", content: "" });
  return (
    <WithProfile>
      {(p, { mutate }) => (
        <>
          <PageHeader title="Rewrites" description="Answer a domain with your own IP address or hostname, such as nas.home → 192.168.1.10." />
          <Card>
            <form
              className="row gap-s wrap pad-bottom"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!form.name.trim() || !form.content.trim()) return;
                const ok = await mutate("POST", "rewrites", { name: form.name.trim(), content: form.content.trim() }, "Rewrite added");
                if (ok) setForm({ name: "", content: "" });
              }}
            >
              <input className="grow" placeholder="Domain, e.g. nas.home" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-label="Domain" />
              <input className="grow" placeholder="IP address or hostname" value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} aria-label="Answer" />
              <button className="btn primary">Add</button>
            </form>
            {!p.rewrites?.length ? (
              <Empty>No rewrites yet.</Empty>
            ) : (
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Domain</th>
                    <th>Type</th>
                    <th>Answer</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {p.rewrites.map((r) => (
                    <tr key={r.id}>
                      <td className="mono">{r.name}</td>
                      <td className="muted">{r.type ?? "–"}</td>
                      <td className="mono">{r.content}</td>
                      <td className="right">
                        <button className="btn tiny ghost" onClick={() => mutate("DELETE", `rewrites/${encodeURIComponent(r.id)}`, undefined, "Rewrite removed")}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </WithProfile>
  );
}

function NameEditor({ p, mutate }: { p: Profile; mutate: ProfileApi["mutate"] }) {
  const [name, setName] = useState(p.name);
  return (
    <form
      className="row gap-s"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && name.trim() !== p.name) mutate("PATCH", "", { name: name.trim() }, "Profile renamed");
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Profile name" />
      {name.trim() !== p.name && <button className="btn primary small">Save</button>}
    </form>
  );
}

export function SettingsPage({ onRenamed }: { onRenamed: () => void }) {
  return (
    <WithProfile>
      {(p, { mutate }) => {
        const logs = p.settings.logs ?? { enabled: false };
        const patchLogs = (body: Record<string, unknown>) => mutate("PATCH", "settings/logs", body);
        return (
          <>
            <PageHeader title="Settings" />
            <Card title="Profile">
              <SettingRow title="Name">
                <NameEditor
                  key={p.name}
                  p={p}
                  mutate={async (...args) => {
                    const ok = await mutate(...args);
                    if (ok) onRenamed();
                    return ok;
                  }}
                />
              </SettingRow>
              <SettingRow title="Profile ID">
                <span className="mono">{p.id}</span>
              </SettingRow>
            </Card>
            <Card title="Logs">
              <SettingRow title="Keep query logs" description="Logs power the Logs page and most analytics.">
                <Toggle label="Logs" checked={!!logs.enabled} onChange={(v) => patchLogs({ enabled: v })} />
              </SettingRow>
              <SettingRow title="Don't log client IPs">
                <Toggle label="Drop IPs" checked={!!logs.drop?.ip} onChange={(v) => patchLogs({ drop: { ...logs.drop, ip: v } })} />
              </SettingRow>
              <SettingRow title="Don't log domains">
                <Toggle label="Drop domains" checked={!!logs.drop?.domain} onChange={(v) => patchLogs({ drop: { ...logs.drop, domain: v } })} />
              </SettingRow>
              <SettingRow title="Retention">
                <select value={logs.retention ?? ""} onChange={(e) => patchLogs({ retention: Number(e.target.value) })} aria-label="Retention">
                  {RETENTION_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </SettingRow>
              <SettingRow title="Storage location" description="Where NextDNS stores your logs.">
                <select value={logs.location ?? ""} onChange={(e) => patchLogs({ location: e.target.value })} aria-label="Storage location">
                  {LOG_LOCATIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </SettingRow>
            </Card>
            <Card title="Block page">
              <SettingRow title="Show a block page" description="Show a page explaining the block instead of a connection error.">
                <Toggle label="Block page" checked={!!p.settings.blockPage?.enabled} onChange={(v) => mutate("PATCH", "settings/blockPage", { enabled: v })} />
              </SettingRow>
            </Card>
            <Card title="Performance">
              {PERFORMANCE_FEATURES.map((f) => (
                <SettingRow key={f.id} title={f.name} description={f.description}>
                  <Toggle
                    label={f.name}
                    checked={!!p.settings.performance?.[f.id as keyof NonNullable<Profile["settings"]["performance"]>]}
                    onChange={(v) => mutate("PATCH", "settings/performance", { [f.id]: v })}
                  />
                </SettingRow>
              ))}
            </Card>
            <Card title="Web3">
              <SettingRow title="Resolve Web3 domains" description="Resolve blockchain domains such as .eth and .crypto.">
                <Toggle label="Web3" checked={!!p.settings.web3} onChange={(v) => mutate("PATCH", "settings", { web3: v })} />
              </SettingRow>
            </Card>
          </>
        );
      }}
    </WithProfile>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <SettingRow title={label}>
      <div className="row gap-s">
        <code className="copy-value">{value}</code>
        <button
          className="btn tiny"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </SettingRow>
  );
}

export function Setup() {
  return (
    <WithProfile>
      {(p) => {
        const linked = p.setup?.linkedIp;
        return (
          <>
            <PageHeader
              title="Setup"
              description="Endpoints for this profile. Add a device name to the end of the DoH link, or to the start of the DoT hostname, so the device is identified in logs."
            />
            <Card title="Encrypted DNS">
              <CopyField label="DNS-over-HTTPS" value={`https://dns.nextdns.io/${p.id}`} />
              <CopyField label="DoH with a device name" value={`https://dns.nextdns.io/${p.id}/Living-Room-TV`} />
              <CopyField label="DNS-over-TLS / QUIC" value={`${p.id}.dns.nextdns.io`} />
              <CopyField label="DoT with a device name" value={`Living--Room--TV-${p.id}.dns.nextdns.io`} />
              {p.setup?.dnscrypt && <CopyField label="DNSCrypt stamp" value={p.setup.dnscrypt} />}
            </Card>
            <Card title="Linked IP" subtitle="For devices that only support plain DNS. Queries from your linked public IP use this profile.">
              {(linked?.servers ?? p.setup?.ipv4 ?? []).map((s, i) => (
                <CopyField key={s} label={`IPv4 server ${i + 1}`} value={s} />
              ))}
              {(p.setup?.ipv6 ?? []).map((s, i) => (
                <CopyField key={s} label={`IPv6 server ${i + 1}`} value={s} />
              ))}
              <SettingRow title="Linked IP">
                <span className="mono">{linked?.ip ?? "Not linked"}</span>
              </SettingRow>
              {linked?.ddns && (
                <SettingRow title="DDNS hostname">
                  <span className="mono">{linked.ddns}</span>
                </SettingRow>
              )}
              {linked?.updateToken && <CopyField label="Update link" value={`https://link-ip.nextdns.io/${p.id}/${linked.updateToken}`} />}
              {!linked && !p.setup?.ipv4 && <Empty>NextDNS did not return setup details for this profile.</Empty>}
            </Card>
          </>
        );
      }}
    </WithProfile>
  );
}
