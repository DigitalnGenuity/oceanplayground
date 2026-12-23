import { useEffect, useState } from 'preact/hooks';
import communities from '../../data/registry/communities.json';
import regions from '../../data/registry/regions.json';
import type { Community, Geo, Item, JobItem, NewsItem } from './types.ts';
import { KEY, Store, empty, migrateLegacy, type State } from './store.ts';

export const geo: Geo = { communities: communities as Community[], regions };
const C = new Map(geo.communities.map((c) => [c.id, c])), R = new Map(geo.regions.map((r) => [r.id, r]));
export const community = (id?: string) => (id ? C.get(id) : undefined);
export const region = (id?: string) => (id ? R.get(id) : undefined);
export const placeName = (id?: string) => C.get(id ?? '')?.name ?? '';
/** Kept apart from placeName because some regions and towns share an ID, such as halifax. */
export const regionName = (id?: string) => R.get(id ?? '')?.name ?? '';
export const where = (i: { communityId?: string; regionId?: string }) => placeName(i.communityId) || regionName(i.regionId) || 'Nova Scotia';

let instance: Store | undefined;
export function store(): Store {
  if (!instance) {
    instance = new Store({ read: (k) => localStorage.getItem(k), write: (k, v) => localStorage.setItem(k, v) });
    addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) instance!.reload(); });
    void migrate(instance);
  }
  return instance;
}
async function migrate(s: Store) {
  const raw = s.legacy();
  if (!raw || s.get().migrated) return;
  try {
    const saved: string[] = (() => { try { const x = JSON.parse(raw)?.saved; return Array.isArray(x) ? x : []; } catch { return []; } })();
    const live = saved.length ? await findItems(saved) : new Map<string, Item>();
    s.update((st) => migrateLegacy(st, raw, geo, (id) => live.get(id)));
  } catch { /* Offline or a failed download: nothing is marked done, so the next visit tries again. */ }
}
/** The server renders with an empty state; the saved one arrives right after hydration. */
export function useStore(): State {
  const [s, set] = useState<State>(empty);
  useEffect(() => { const x = store(); set(x.get()); return x.subscribe(set); }, []);
  return s;
}
export function useReady() { const [r, set] = useState(false); useEffect(() => set(true), []); return r; }
/** Build time first, so markup matches the server, then the real clock. */
export function useNow(builtAt: string): Date {
  const [d, set] = useState(() => new Date(builtAt));
  useEffect(() => { set(new Date()); const t = setInterval(() => set(new Date()), 5 * 60e3); return () => clearInterval(t); }, []);
  return d;
}

const cache = new Map<string, Promise<unknown>>();
export function getData<T>(name: string): Promise<T> {
  let p = cache.get(name) as Promise<T> | undefined;
  if (!p) {
    p = fetch(`/data/${name}.json`, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(`${name}: ${r.status}`); return r.json() as Promise<T>; });
    p.catch(() => cache.delete(name)); cache.set(name, p);
  }
  return p;
}
export const getEvents = () => getData<Item[]>('events');
export const getPlaces = () => getData<Item[]>('places');
export const getNews = () => getData<NewsItem[]>('news');
export const getJobs = () => getData<JobItem[]>('jobs');

/** Looks saved IDs up among current listings, then only in the archive months that hold them. */
export async function findItems(ids: string[]): Promise<Map<string, Item>> {
  const want = new Set(ids), out = new Map<string, Item>();
  if (!want.size) return out;
  const add = (l: Item[]) => { for (const i of l) if (want.has(i.id)) out.set(i.id, i); };
  add(await getEvents());
  if (ids.some((i) => i.startsWith('p-'))) add(await getPlaces());
  if (ids.some((i) => !out.has(i) && !i.startsWith('p-'))) {
    const ix = await getData<Record<string, string>>('archive/ids');
    const months = new Set(ids.filter((i) => !out.has(i) && Object.hasOwn(ix, i)).map((i) => ix[i]!));
    for (const l of await Promise.all([...months].map((m) => getData<Item[]>(`archive/${m}`)))) add(l);
  }
  return out;
}
export type Load<T> = { data: T; loading: boolean; error: boolean; retry: () => void };
export function useLoad<T>(load: () => Promise<T>, initial: T, deps: unknown[] = []): Load<T> {
  const [s, set] = useState({ data: initial, loading: true, error: false }), [n, again] = useState(0);
  useEffect(() => {
    let live = true;
    set((x) => ({ ...x, loading: true, error: false }));
    load().then((data) => live && set({ data, loading: false, error: false }), () => live && set((x) => ({ ...x, loading: false, error: true })));
    return () => { live = false; };
  }, [...deps, n]);
  return { ...s, retry: () => again(n + 1) };
}
export interface ToastMsg { text: string; href?: string; link?: string; undo?: () => void }
export const toast = (t: ToastMsg) => dispatchEvent(new CustomEvent('op-toast', { detail: t }));
