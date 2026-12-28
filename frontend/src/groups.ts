import type { Group } from "./api";

export const GROUP_COLORS = [1, 2, 3, 4, 5, 6, 7, 8];

export function groupColor(color: number): string {
  if (color === 1) return "var(--series-1)";
  if (color === 2) return "var(--series-2)";
  return `var(--cat-${Math.min(Math.max(color, 3), 8)})`;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

export function inSubnet(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw ?? 32);
  const a = ipv4ToInt(ip);
  const b = ipv4ToInt(base);
  if (a === null || b === null || Number.isNaN(bits)) return false;
  if (bits === 0) return true;
  const size = 2 ** (32 - bits);
  return Math.floor(a / size) === Math.floor(b / size);
}

export interface GroupLookup {
  (d?: { id?: string; localIp?: string } | null): Group | null;
}

export function buildGroupLookup(groups: Group[]): GroupLookup {
  const byDevice = new Map<string, Group>();
  const byIp = new Map<string, Group>();
  for (const g of groups) {
    for (const m of g.members) (m.kind === "device" ? byDevice : byIp).set(m.key, g);
  }
  return (d) => {
    if (!d) return null;
    if (d.id && byDevice.has(d.id)) return byDevice.get(d.id)!;
    if (d.localIp && byIp.has(d.localIp)) return byIp.get(d.localIp)!;
    if (d.localIp) {
      for (const g of groups) {
        if (g.subnets.some((s) => inSubnet(d.localIp!, s))) return g;
      }
    }
    return null;
  };
}
