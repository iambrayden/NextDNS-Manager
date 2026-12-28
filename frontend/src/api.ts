export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Json = Record<string, unknown> | unknown[];

function describeError(status: number, body: unknown): string {
  if (body && typeof body === "object") {
    const b = body as { detail?: unknown; errors?: { code?: string; detail?: string; source?: { parameter?: string; pointer?: string } }[] };
    if (typeof b.detail === "string") return b.detail;
    if (Array.isArray(b.errors) && b.errors.length) {
      return b.errors
        .map((e) => [e.code, e.detail, e.source?.parameter ?? e.source?.pointer].filter(Boolean).join(": "))
        .join(", ");
    }
  }
  return `Request failed (${status})`;
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: Json } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? "GET",
    credentials: "same-origin",
    headers: init.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  if (res.status === 401 && path !== "/api/auth/login") {
    window.dispatchEvent(new Event("ndm:unauthorized"));
  }
  if (!res.ok) throw new ApiError(res.status, describeError(res.status, body));
  if (body && typeof body === "object" && "errors" in body) {
    throw new ApiError(res.status, describeError(res.status, body));
  }
  return body as T;
}

export function nd<T = unknown>(path: string, init: { method?: string; body?: Json } = {}): Promise<T> {
  return api<T>(`/api/nextdns/${path.replace(/^\//, "")}`, init);
}

export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") search.set(k, String(v));
  }
  const s = search.toString();
  return s ? `?${s}` : "";
}

export interface Envelope<T> {
  data: T;
  meta?: {
    pagination?: { cursor?: string | null };
    series?: { times?: string[]; interval?: number };
    stream?: { id?: string };
  };
}

export interface ListEntry {
  id: string;
  active?: boolean;
  recreation?: boolean;
  name?: string;
  website?: string;
  entries?: number;
  updatedOn?: string;
}

export interface Rewrite {
  id: string;
  name: string;
  type?: string;
  content: string;
}

export interface RecreationTimes {
  [day: string]: { start: string; end: string };
}

export interface Profile {
  id: string;
  name: string;
  fingerprint?: string;
  security: {
    threatIntelligenceFeeds: boolean;
    aiThreatDetection: boolean;
    googleSafeBrowsing: boolean;
    cryptojacking: boolean;
    dnsRebinding: boolean;
    idnHomographs: boolean;
    typosquatting: boolean;
    dga: boolean;
    nrd: boolean;
    ddns: boolean;
    parking: boolean;
    csam: boolean;
    tlds: ListEntry[];
    [k: string]: unknown;
  };
  privacy: {
    blocklists: ListEntry[];
    natives: ListEntry[];
    disguisedTrackers: boolean;
    allowAffiliate: boolean;
    [k: string]: unknown;
  };
  parentalControl: {
    services: ListEntry[];
    categories: ListEntry[];
    safeSearch: boolean;
    youtubeRestrictedMode: boolean;
    blockBypass: boolean;
    recreation?: { times?: RecreationTimes; timezone?: string };
    [k: string]: unknown;
  };
  denylist: ListEntry[];
  allowlist: ListEntry[];
  settings: {
    logs: {
      enabled: boolean;
      drop?: { ip?: boolean; domain?: boolean };
      retention?: number;
      location?: string;
    };
    blockPage?: { enabled: boolean };
    performance?: { ecs?: boolean; cacheBoost?: boolean; cnameFlattening?: boolean };
    web3?: boolean;
    [k: string]: unknown;
  };
  rewrites?: Rewrite[];
  setup?: {
    ipv4?: string[];
    ipv6?: string[];
    linkedIp?: { servers?: string[]; ip?: string | null; ddns?: string | null; updateToken?: string };
    dnscrypt?: string;
  };
}

export interface ProfileSummary {
  id: string;
  name: string;
  fingerprint?: string;
}

export interface Device {
  id: string;
  name?: string;
  model?: string;
  localIp?: string;
  queries: number;
}

export interface LogEntry {
  timestamp: string;
  domain: string;
  root?: string;
  tracker?: string;
  encrypted?: boolean;
  protocol?: string;
  clientIp?: string;
  client?: string;
  device?: { id: string; name?: string; model?: string; localIp?: string };
  status: "default" | "blocked" | "allowed" | "error";
  reasons?: { id: string; name: string }[];
  dnssec?: boolean;
  type?: string;
}

export interface Alias {
  kind: "device" | "ip";
  key: string;
  name: string;
  source: string;
  updated_at: number;
}

export interface AppConfig {
  nextdnsKey: "env" | "app" | null;
  unifiConfigured: boolean;
  unifiSyncMinutes: number;
}

export interface Group {
  id: number;
  name: string;
  color: number;
  subnets: string[];
  position: number;
  members: { kind: "device" | "ip"; key: string }[];
}
