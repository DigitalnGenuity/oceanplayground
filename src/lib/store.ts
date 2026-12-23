import type { Geo, Item } from './types.ts';
import { norm } from './text.ts';
import { snapshot, uid, type Itinerary, type Snapshot } from './itinerary.ts';

/**
 * Everything a visitor saves stays in this browser, under one versioned key.
 * `Backend` is the seam for a future signed-in, synced version.
 */
export const KEY = 'op.state';
export const LEGACY_KEY = 's2s';
export const VERSION = 1;

export interface Favourite { id: string; savedAt: string; snapshot?: Snapshot; /** Came from the previous site and could not be matched. */ unmatched?: boolean }
export interface State {
  version: number;
  communities: string[];
  regions: string[];
  mode?: 'communities' | 'explore';
  favourites: Favourite[];
  lists: Itinerary[];
  lastList?: string;
  theme?: 'light' | 'dark';
  migrated?: { at: string; followed: number; saved: number; unmatchedPlaces: string[]; seen?: boolean };
}
export interface Backend { read(k: string): string | null; write(k: string, v: string): void }

export const empty = (): State => ({ version: VERSION, communities: [], regions: [], favourites: [], lists: [] });
const strs = (x: unknown, max = 300): string[] => (Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string' && s.length < 120))].slice(0, max) : []);
const num = (x: unknown, d: number, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d);
const str = (x: unknown, max = 200) => (typeof x === 'string' ? x.slice(0, max) : undefined);

const TYPES = ['event', 'attraction', 'dining', 'stay'];
function cleanSnapshot(s: any): Snapshot | undefined {
  if (!s || typeof s !== 'object' || !TYPES.includes(s.type) || typeof s.title !== 'string') return undefined;
  const p = s.price && typeof s.price === 'object' ? s.price : {};
  const day = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);
  const time = (d: unknown) => (typeof d === 'string' && /^\d{2}:\d{2}$/.test(d) ? d : undefined);
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
  const url = str(s.url, 600);
  return {
    type: s.type, kind: str(s.kind, 40) ?? '', title: s.title.slice(0, 200), slug: /^[a-z0-9-]+$/.test(s.slug) ? s.slug : '',
    start: day(s.start), end: day(s.end), startTime: time(s.startTime), endTime: time(s.endTime), communityId: str(s.communityId, 60), venue: str(s.venue),
    lat: n(s.lat), lon: n(s.lon), url: url && /^https?:\/\//.test(url) ? url : undefined,
    price: {
      state: ['free', 'fixed', 'range', 'starting', 'donation', 'variable'].includes(p.state) ? p.state : 'unknown', low: n(p.low), high: n(p.high),
      currency: /^[A-Z]{3}$/.test(p.currency) ? p.currency : 'CAD',
      unit: ['adult', 'child', 'person', 'ticket', 'meal', 'room-night', 'site-night', 'group', 'vehicle'].includes(p.unit) ? p.unit : undefined,
      basis: p.basis === 'published' || p.basis === 'estimated' ? p.basis : undefined, asOf: day(p.asOf), assumptions: str(p.assumptions, 300), taxes: str(p.taxes, 80),
    },
  };
}
export function cleanList(l: any): Itinerary | undefined {
  if (!l || typeof l !== 'object' || typeof l.name !== 'string') return undefined;
  const now = new Date().toISOString();
  return {
    id: /^[a-z0-9]{4,24}$/.test(l.id) ? l.id : uid(), name: l.name.slice(0, 80) || 'Untitled trip',
    createdAt: str(l.createdAt, 40) ?? now, updatedAt: str(l.updatedAt, 40) ?? now,
    people: num(l.people, 2, 1, 99), rooms: num(l.rooms, 1, 0, 50), nights: num(l.nights, 1, 0, 90), target: l.target == null ? undefined : num(l.target, 0, 0, 1e6),
    stops: (Array.isArray(l.stops) ? l.stops : []).slice(0, 200).flatMap((s: any) => {
      const snap = cleanSnapshot(s?.snapshot);
      if (!snap || typeof s.itemId !== 'string') return [];
      return [{
        key: /^[a-z0-9]{4,24}$/.test(s.key) ? s.key : uid(), itemId: s.itemId.slice(0, 80), snapshot: snap, day: /^\d{4}-\d{2}-\d{2}$/.test(s.day) ? s.day : undefined,
        time: /^\d{2}:\d{2}$/.test(s.time) ? s.time : undefined, note: str(s.note, 1000), qty: s.qty == null ? undefined : num(s.qty, 1, 0, 99), override: s.override == null ? undefined : num(s.override, 0, 0, 1e6),
      }];
    }),
    extras: (Array.isArray(l.extras) ? l.extras : []).slice(0, 60).flatMap((e: any) => (typeof e?.label === 'string'
      ? [{ id: /^[a-z0-9]{4,24}$/.test(e.id) ? e.id : uid(), label: e.label.slice(0, 80), category: ['transport', 'food', 'lodging', 'other'].includes(e.category) ? e.category : 'other', amount: num(e.amount, 0, 0, 1e6) }] : [])),
  };
}
export function parseState(raw: string | null): State {
  if (!raw) return empty();
  let s: any;
  try { s = JSON.parse(raw); } catch { return empty(); }
  if (!s || typeof s !== 'object') return empty();
  return {
    version: VERSION, communities: strs(s.communities), regions: strs(s.regions),
    mode: s.mode === 'communities' || s.mode === 'explore' ? s.mode : undefined, theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : undefined,
    favourites: (Array.isArray(s.favourites) ? s.favourites : []).slice(0, 2000).flatMap((f: any) => (typeof f?.id === 'string' ? [{ id: f.id.slice(0, 80), savedAt: str(f.savedAt, 40) ?? '', snapshot: cleanSnapshot(f.snapshot), ...(f.unmatched ? { unmatched: true } : {}) }] : [])),
    lists: (Array.isArray(s.lists) ? s.lists : []).slice(0, 100).flatMap((l: any) => cleanList(l) ?? []),
    lastList: str(s.lastList, 40),
    migrated: s.migrated && typeof s.migrated === 'object' ? { at: str(s.migrated.at, 40) ?? '', followed: num(s.migrated.followed, 0, 0, 1e4), saved: num(s.migrated.saved, 0, 0, 1e4), unmatchedPlaces: strs(s.migrated.unmatchedPlaces), seen: !!s.migrated.seen } : undefined,
  };
}

/**
 * One-time import of the previous site's `s2s` key. The old key is left in place as a backup,
 * and the `migrated` flag stops a second run. Nothing the visitor already has here is replaced.
 */
export function migrateLegacy(state: State, raw: string | null, geo: Geo, find: (id: string) => Item | undefined, now = new Date().toISOString()): State {
  if (state.migrated || !raw) return state;
  let old: any;
  try { old = JSON.parse(raw); } catch { old = null; }
  const places = strs(old?.places), saved = strs(old?.saved, 2000);
  const follow = new Set(state.communities), unmatchedPlaces: string[] = [];
  let followed = 0;
  for (const p of places) {
    const k = norm(p);
    // A few very old visits stored a county name, which the old site read as every community in it.
    const hit = geo.communities.filter((c) => [c.name, ...(c.aliases ?? [])].some((n) => norm(n) === k));
    const ids = hit.length ? hit : geo.communities.filter((c) => norm(c.county) === k);
    if (!ids.length) unmatchedPlaces.push(p);
    for (const c of ids) if (!follow.has(c.id)) { follow.add(c.id); followed++; }
  }
  const have = new Set(state.favourites.map((f) => f.id));
  const add: Favourite[] = saved.filter((id) => !have.has(id)).map((id) => {
    const i = find(id);
    return i ? { id, savedAt: now, snapshot: snapshot(i) } : { id, savedAt: now, unmatched: true };
  });
  return { ...state, communities: [...follow], favourites: [...state.favourites, ...add], migrated: { at: now, followed, saved: add.length, unmatchedPlaces } };
}

export type Listener = (s: State) => void;
export class Store {
  private state: State;
  private subs = new Set<Listener>();
  /** Set when the browser refused a write (full or blocked storage). */
  failed = false;
  private backend: Backend;
  constructor(backend: Backend) { this.backend = backend; this.state = parseState(this.safeRead(KEY)); }
  private safeRead(k: string) { try { return this.backend.read(k); } catch { return null; } }
  get = () => this.state;
  legacy = () => this.safeRead(LEGACY_KEY);
  subscribe(f: Listener) { this.subs.add(f); return () => { this.subs.delete(f); }; }
  /** Reads the latest saved state first, so two open tabs do not overwrite each other. */
  update(f: (s: State) => State) {
    const raw = this.safeRead(KEY);
    const base = this.failed || raw == null ? this.state : parseState(raw);
    const next = f(base);
    if (next === base && next === this.state) return;
    this.state = next;
    try { this.backend.write(KEY, JSON.stringify(next)); this.failed = false; } catch { this.failed = true; }
    this.emit();
  }
  reload() { this.state = parseState(this.safeRead(KEY)); this.emit(); }
  private emit() { for (const f of this.subs) f(this.state); }

  toggle = (field: 'communities' | 'regions', id: string) => this.update((s) => ({ ...s, [field]: s[field].includes(id) ? s[field].filter((x) => x !== id) : [...s[field], id] }));
  toggleFavourite = (i: Item) => this.update((s) => (s.favourites.some((f) => f.id === i.id)
    ? { ...s, favourites: s.favourites.filter((f) => f.id !== i.id) }
    : { ...s, favourites: [...s.favourites, { id: i.id, savedAt: new Date().toISOString(), snapshot: snapshot(i) }] }));
  removeFavourite = (id: string) => this.update((s) => ({ ...s, favourites: s.favourites.filter((f) => f.id !== id) }));
  putList = (l: Itinerary) => this.update((s) => {
    const x = { ...l, updatedAt: new Date().toISOString() };
    return { ...s, lastList: l.id, lists: s.lists.some((o) => o.id === l.id) ? s.lists.map((o) => (o.id === l.id ? x : o)) : [...s.lists, x] };
  });
  editList = (id: string, f: (l: Itinerary) => Itinerary) => this.update((s) => ({ ...s, lists: s.lists.map((l) => (l.id === id ? { ...f(l), updatedAt: new Date().toISOString() } : l)) }));
  removeList = (id: string) => this.update((s) => ({ ...s, lists: s.lists.filter((l) => l.id !== id), lastList: s.lastList === id ? undefined : s.lastList }));
}
