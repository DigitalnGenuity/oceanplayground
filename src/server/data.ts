/** Build-time access to the full records. Nothing here reaches the browser except what a page renders. */
import { geo as readGeo, load, readJson, sources as readSources } from '../../pipeline/db.ts';
import { activeJobs, recentNews } from '../../pipeline/lifecycle.ts';
import { eventItem, placeItem, sortEvents } from '../../pipeline/indexes.ts';
import type { Asset } from '../../pipeline/photos.ts';
import type { Event, Place } from '../../pipeline/schema.ts';
import { inPlace, matches, NO_FILTERS, sortItems } from '../lib/filters.ts';
import { isOver, today, toUtc } from '../lib/dates.ts';
import type { Item, ItemType, JobItem, NewsItem } from '../lib/types.ts';
import type { Counts } from '../components/Communities.tsx';

const d = load();
export const now = new Date(), day = today(now);
/** Start of today, not this minute, so two builds of the same data on one day give identical files and small releases. */
export const builtAt = toUtc(day).toISOString();
export const geo = readGeo(), sources = readSources(), assets = readJson<Asset[]>('registry/assets.json');
export const meta = readJson<{ version: string; refreshed: string | null; dataDate: string; counts: Record<string, number> }>('../public/data/meta.json');
export const events: Event[] = [...d.events, ...d.archive], places: Place[] = d.places;
export const live: Item[] = d.events.filter((e) => !isOver(e, now)).map(eventItem).sort(sortEvents);
export const placeItems: Item[] = d.places.map(placeItem);
export const news: NewsItem[] = recentNews(d, day).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)).map(({ id, title, publisher, date, url, communityIds, topic, summary }) => ({ id, title, publisher, date, url, communityIds, topic, summary }));
export const jobs: JobItem[] = activeJobs(d, day).sort((a, b) => b.posted.localeCompare(a.posted) || a.id.localeCompare(b.id)).map(({ id, title, employer, communityId, regionId, posted, closes, pay, sector, url, publisher }) => ({ id, title, employer, communityId, regionId, posted, closes, pay, sector, url, publisher }));
export const checked = [...d.events].reduce((m, e) => (e.verifiedAt > m ? e.verifiedAt : m), '');

const C = new Map(geo.communities.map((c) => [c.id, c])), R = new Map(geo.regions.map((r) => [r.id, r])), S = new Map(sources.map((s) => [s.id, s]));
export const community = (id?: string) => (id ? C.get(id) : undefined), region = (id?: string) => (id ? R.get(id) : undefined), source = (id: string) => S.get(id);
export const of = (t: ItemType) => sortItems(t === 'event' ? live : placeItems.filter((p) => p.type === t), { sort: 'date', archived: false }, day);
/** What a directory shows before its script loads, using the same rules. */
export const first = (t: ItemType[], x: Partial<typeof NO_FILTERS> = {}, n = 30) => {
  const all = sortItems([...live, ...placeItems].filter((i) => matches(i, { ...NO_FILTERS, types: t, ...x }, () => '', now)), { sort: 'date', archived: false }, day);
  return { total: all.length, items: t.length > 1 ? t.flatMap((k) => all.filter((i) => i.type === k).slice(0, 12)) : all.slice(0, n) };
};
export const inside = (c: string[], r: string[]) => ({
  events: live.filter((i) => inPlace(i, c, r)), places: placeItems.filter((i) => inPlace(i, c, r)), jobs: jobs.filter((i) => inPlace(i, c, r)),
  news: news.filter((n) => n.communityIds.some((x) => inPlace({ communityId: x, regionId: C.get(x)?.regionId }, c, r))),
});
export const counts: Counts = Object.fromEntries(geo.communities.map((c) => { const x = inside([c.id], []); return [c.id, { events: x.events.length, places: x.places.length, news: x.news.length, jobs: x.jobs.length }]; }));
/** A place needs something real on its page before search engines are asked to index it. */
export const worthIndexing = (id: string) => { const n = counts[id]!; return n.events + n.news > 0 || n.places >= 3; };
export const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');
export const REGION_PHOTO: Record<string, string> = Object.fromEntries(geo.regions.flatMap((r) => { const a = assets.find((x) => x.id.startsWith('region-') && C.get(x.communityId)?.regionId === r.id); return a ? [[r.id, a.id]] : []; }));
