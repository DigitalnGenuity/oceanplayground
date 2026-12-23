import type { Community, Geo } from './types.ts';
import { norm } from './text.ts';

export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const p = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * p / 2) ** 2 + Math.cos(a.lat * p) * Math.cos(b.lat * p) * Math.sin((b.lon - a.lon) * p / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
/** Straight-line neighbours. Never presented as driving distance. */
export function nearby(c: Community, all: Community[], max = 6, within = 40) {
  if (c.lat == null) return [];
  return all.filter((o) => o.id !== c.id && o.lat != null)
    .map((o) => ({ community: o, km: km(c as Required<Community>, o as Required<Community>) }))
    .filter((x) => x.km <= within).sort((a, b) => a.km - b.km).slice(0, max);
}
export function communityIndex(geo: Geo) {
  const by = new Map<string, Community[]>();
  for (const c of geo.communities) for (const n of new Set([c.name, ...(c.aliases ?? [])].map(norm))) by.set(n, [...(by.get(n) ?? []), c]);
  return by;
}
/** Exact name or alias only. An ambiguous or unknown name returns nothing, so callers can queue it for review. */
export function resolveCommunity(name: string, geo: Geo, county?: string, ix = communityIndex(geo)): Community | undefined {
  const hits = ix.get(norm(name.replace(/(?:,\s*|\s+)(?:nova scotia|n\.?s\.?)$/i, ''))) ?? [];
  const m = county ? hits.filter((c) => norm(c.county) === norm(county)) : hits;
  return m.length === 1 ? m[0] : undefined;
}
