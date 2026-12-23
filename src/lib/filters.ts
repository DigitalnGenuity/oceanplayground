import type { Item, ItemType } from './types.ts';
import { norm } from './text.ts';
import { km } from './geo.ts';
import { rangeFor, today, isOver, type RangeKey } from './dates.ts';
import { kindsFor } from './taxonomy.ts';
import { priceClass, lowPrice } from './price.ts';

export interface Filters {
  q: string; types: ItemType[]; kinds: string[]; communities: string[]; regions: string[];
  when: RangeKey; from?: string; to?: string;
  cost: 'any' | 'free' | 'paid'; max?: number; hideUnknown: boolean;
  near?: { lat: number; lon: number; km: number; label: string };
  archived: boolean; sort: 'date' | 'name' | 'distance' | 'price';
}
export const NO_FILTERS: Filters = { q: '', types: [], kinds: [], communities: [], regions: [], when: 'all', cost: 'any', hideUnknown: false, archived: false, sort: 'date' };

export function inPlace(i: { communityId?: string; regionId?: string }, communities: string[], regions: string[]) {
  return (!communities.length && !regions.length) || (!!i.communityId && communities.includes(i.communityId)) || (!!i.regionId && regions.includes(i.regionId));
}
export function matches(i: Item, f: Filters, names: (communityId?: string, regionId?: string) => string, now = new Date()): boolean {
  if (f.types.length && !f.types.includes(i.type)) return false;
  // A kind only narrows the type it belongs to, so choosing "Music" does not hide attractions.
  if (f.kinds.length) { const own = kindsFor(i.type), used = f.kinds.filter((k) => Object.hasOwn(own, k)); if (used.length ? !used.includes(i.kind) : f.types.length === 1) return false; }
  if (!inPlace(i, f.communities, f.regions)) return false;
  if (i.type === 'event') {
    const over = i.archived || isOver(i, now);
    if (over && !f.archived) return false;
    const { from, to } = f.when === 'custom' ? { from: f.from, to: f.to } : f.archived && f.when === 'all' ? {} : rangeFor(f.when, today(now));
    if (from && (i.end ?? i.start!) < from) return false;
    if (to && i.start! > to) return false;
  }
  if (f.cost !== 'any' || f.max != null || f.hideUnknown) {
    const low = lowPrice(i.price);
    if (low == null) { if (f.hideUnknown || f.cost === 'free') return false; }
    else {
      if (f.cost === 'free' && i.price.state !== 'free' && low > 0) return false;
      if (f.cost === 'paid' && i.price.state === 'free') return false;
      if (f.max != null && priceClass(i.price) !== 'other' && low > f.max) return false;
    }
  }
  if (f.near) { if (i.lat == null || km(f.near, i as { lat: number; lon: number }) > f.near.km) return false; }
  if (f.q) {
    const hay = norm([i.title, i.venue, names(i.communityId, i.regionId), i.cuisine, i.kind].filter(Boolean).join(' '));
    if (!norm(f.q).split(' ').every((w) => hay.includes(w))) return false;
  }
  return true;
}
export function sortItems(items: Item[], f: Pick<Filters, 'sort' | 'near' | 'archived'>, now = today()): Item[] {
  const name = (a: Item, b: Item) => a.title.localeCompare(b.title, 'en-CA') || a.id.localeCompare(b.id);
  // An exhibition already under way sorts as if it starts today, after things that happen only today.
  const eff = (i: Item) => (i.start! < now && !i.archived ? now : i.start!);
  const len = (i: Item) => ((i.end ?? i.start) === i.start ? 0 : 1);
  const date = (a: Item, b: Item) => {
    if (a.type === 'event' && b.type === 'event') {
      if (!!a.archived !== !!b.archived) return a.archived ? 1 : -1;
      return (a.archived ? b.start!.localeCompare(a.start!) : eff(a).localeCompare(eff(b))) || len(a) - len(b) || (a.startTime ?? '99').localeCompare(b.startTime ?? '99') || name(a, b);
    }
    if (a.type === 'event' || b.type === 'event') return a.type === 'event' ? -1 : 1;
    return Number(!!b.curated) - Number(!!a.curated) || name(a, b);
  };
  const dist = (i: Item) => (f.near && i.lat != null ? km(f.near, i as { lat: number; lon: number }) : Infinity);
  const by = f.sort === 'name' ? name : f.sort === 'distance' && f.near ? (a: Item, b: Item) => dist(a) - dist(b) || date(a, b)
    : f.sort === 'price' ? (a: Item, b: Item) => (lowPrice(a.price) ?? Infinity) - (lowPrice(b.price) ?? Infinity) || date(a, b) : date;
  return [...items].sort((a, b) => by(a, b) || 0);
}

const LISTS = ['types', 'kinds', 'communities', 'regions'] as const;
export function toQuery(f: Filters, base: Partial<Filters> = {}): string {
  const p = new URLSearchParams();
  for (const k of LISTS) if (f[k].length && f[k].join() !== (base[k] ?? []).join()) p.set(k, f[k].join(','));
  if (f.q) p.set('q', f.q);
  if (f.when !== (base.when ?? 'all')) p.set('when', f.when);
  if (f.when === 'custom') { if (f.from) p.set('from', f.from); if (f.to) p.set('to', f.to); }
  if (f.cost !== 'any') p.set('cost', f.cost);
  if (f.max != null) p.set('max', String(f.max));
  if (f.hideUnknown) p.set('priced', '1');
  if (f.near) p.set('near', [f.near.lat.toFixed(4), f.near.lon.toFixed(4), f.near.km, f.near.label].join(','));
  if (f.archived) p.set('archived', '1');
  if (f.sort !== (base.sort ?? 'date')) p.set('sort', f.sort);
  return p.toString();
}
/** Query strings are untrusted: unknown values fall back to the defaults. */
export function fromQuery(qs: string, base: Partial<Filters> = {}): Filters {
  const p = new URLSearchParams(qs), f: Filters = { ...NO_FILTERS, ...base };
  const id = /^[a-z0-9-]{1,60}$/;
  for (const k of LISTS) { const v = p.get(k); if (v != null) (f[k] as string[]) = v.split(',').filter((x) => id.test(x)).slice(0, 60); }
  f.types = f.types.filter((t) => ['event', 'attraction', 'dining', 'stay'].includes(t));
  f.q = (p.get('q') ?? f.q).slice(0, 80);
  const w = p.get('when'); if (w && ['today', 'weekend', '7', '30', 'all', 'custom'].includes(w)) f.when = w as RangeKey;
  const day = (k: string) => { const v = p.get(k); return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined; };
  if (f.when === 'custom') { f.from = day('from') ?? f.from; f.to = day('to') ?? f.to; }
  const c = p.get('cost'); if (c === 'free' || c === 'paid') f.cost = c;
  const m = p.get('max'); if (m && Number.isFinite(+m) && +m >= 0) f.max = +m;
  f.hideUnknown = p.get('priced') === '1'; f.archived = p.get('archived') === '1' || !!base.archived;
  const s = p.get('sort'); if (s && ['date', 'name', 'distance', 'price'].includes(s)) f.sort = s as Filters['sort'];
  const n = p.get('near')?.split(',');
  if (n && n.length >= 3 && n.slice(0, 3).every((x) => Number.isFinite(+x))) f.near = { lat: +n[0]!, lon: +n[1]!, km: Math.min(Math.max(+n[2]!, 1), 300), label: n.slice(3).join(',').slice(0, 60) || 'Chosen point' };
  return f;
}
