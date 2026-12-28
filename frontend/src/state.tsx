import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, nd, type Alias, type AppConfig, type Envelope, type Group, type Profile, type ProfileSummary } from "./api";
import { buildGroupLookup, type GroupLookup } from "./groups";

interface Toast {
  id: number;
  kind: "ok" | "error";
  text: string;
}

interface AppState {
  config: AppConfig | null;
  reloadConfig: () => Promise<void>;
  profiles: ProfileSummary[] | null;
  profilesError: string | null;
  reloadProfiles: () => Promise<void>;
  aliases: Alias[];
  reloadAliases: () => Promise<void>;
  setAliases: (a: Alias[]) => void;
  deviceName: (d?: { id?: string; name?: string; localIp?: string } | null) => string;
  hasAlias: (d?: { id?: string; localIp?: string } | null) => boolean;
  toast: (text: string, kind?: Toast["kind"]) => void;
  toasts: Toast[];
  groups: Group[];
  setGroups: (g: Group[]) => void;
  groupOf: GroupLookup;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  const [aliases, setAliases] = useState<Alias[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const nextId = useRef(1);

  const toast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    const id = nextId.current++;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : 3500);
  }, []);

  const reloadConfig = useCallback(async () => {
    setConfig(await api<AppConfig>("/api/config"));
  }, []);

  const reloadProfiles = useCallback(async () => {
    try {
      const res = await nd<Envelope<ProfileSummary[]>>("profiles");
      setProfiles(res.data);
      setProfilesError(null);
    } catch (e) {
      setProfiles([]);
      setProfilesError((e as Error).message);
    }
  }, []);

  const reloadAliases = useCallback(async () => {
    const res = await api<{ data: Alias[] }>("/api/aliases");
    setAliases(res.data);
  }, []);

  useEffect(() => {
    reloadConfig().catch(() => undefined);
    reloadProfiles();
    reloadAliases().catch(() => undefined);
    api<{ data: Group[] }>("/api/groups")
      .then((r) => setGroups(r.data))
      .catch(() => undefined);
  }, [reloadConfig, reloadProfiles, reloadAliases]);

  const groupOf = useMemo(() => buildGroupLookup(groups), [groups]);

  const maps = useMemo(() => {
    const device = new Map<string, string>();
    const ip = new Map<string, string>();
    for (const a of aliases) (a.kind === "device" ? device : ip).set(a.key, a.name);
    return { device, ip };
  }, [aliases]);

  const deviceName = useCallback(
    (d?: { id?: string; name?: string; localIp?: string } | null) => {
      if (!d) return "Unidentified";
      if (d.id && maps.device.has(d.id)) return maps.device.get(d.id)!;
      if (d.localIp && maps.ip.has(d.localIp)) return maps.ip.get(d.localIp)!;
      if (!d.id || d.id === "__UNIDENTIFIED__") return d.name || "Unidentified";
      return d.name || d.id;
    },
    [maps],
  );

  const hasAlias = useCallback(
    (d?: { id?: string; localIp?: string } | null) =>
      !!d && ((!!d.id && maps.device.has(d.id)) || (!!d.localIp && maps.ip.has(d.localIp))),
    [maps],
  );

  const value: AppState = {
    config,
    reloadConfig,
    profiles,
    profilesError,
    reloadProfiles,
    aliases,
    reloadAliases,
    setAliases,
    deviceName,
    hasAlias,
    toast,
    toasts,
    groups,
    setGroups,
    groupOf,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside provider");
  return v;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);

  const run = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    try {
      const result = await fn();
      if (id === seq.current) {
        setData(result);
        setError(null);
      }
    } catch (e) {
      if (id === seq.current) setError((e as Error).message);
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, deps);

  useEffect(() => {
    run();
  }, [run]);

  return { data, error, loading, reload: run, setData };
}

export function useProfile(pid: string) {
  const { toast } = useApp();
  const state = useAsync(() => nd<Envelope<Profile>>(`profiles/${pid}`).then((r) => r.data), [pid]);

  const mutate = useCallback(
    async (method: string, path: string, body?: Record<string, unknown> | unknown[], message?: string) => {
      try {
        await nd(`profiles/${pid}${path ? `/${path}` : ""}`, { method, body });
        if (message) toast(message);
        await state.reload();
        return true;
      } catch (e) {
        toast((e as Error).message, "error");
        await state.reload();
        return false;
      }
    },
    [pid, state, toast],
  );

  return { profile: state.data, error: state.error, loading: state.loading, reload: state.reload, setProfile: state.setData, mutate };
}
