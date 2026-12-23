/** Builds the public, trimmed files the site serves from public/data. Raw records, sources and run logs stay out. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { geo, load, readJson, sources, type Data } from './db.ts';
import { activeJobs, recentNews } from './lifecycle.ts';
import { today } from '../src/lib/dates.ts';
import type { Event, Place } from './schema.ts';
import type { Item, JobItem, NewsItem } from '../src/lib/types.ts';

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== false && v !== '')) as T;
export const eventItem = (e: Event): Item => clean({
  id: e.id, type: 'event' as const, kind: e.kind, title: e.title, slug: e.slug, communityId: e.communityId, regionId: e.regionId, lat: e.lat, lon: e.lon, approx: e.geo?.precision === 'community',
  start: e.start, end: e.end, startTime: e.startTime, endTime: e.endTime, venue: e.venue, price: e.price, url: e.url, image: e.image, lifecycle: e.lifecycle === 'scheduled' ? undefined : e.lifecycle, archived: e.status === 'archived',
});
export const placeItem = (p: Place): Item => clean({
  id: p.id, type: p.type, kind: p.kind, title: p.title, slug: p.slug, communityId: p.communityId, regionId: p.regionId, lat: p.lat, lon: p.lon, approx: p.geo?.precision === 'community', cuisine: p.cuisine, price: p.price, url: p.url, image: p.image, curated: p.curated,
});
export const sortEvents = (a: Item, b: Item) => a.start!.localeCompare(b.start!) || a.title.localeCompare(b.title);

export function buildIndexes(out: string, d: Data = load(), now = today()) {
  const g = geo(), events = d.events.map(eventItem).sort(sortEvents), places = d.places.map(placeItem).sort((a, b) => Number(!!b.curated) - Number(!!a.curated) || a.title.localeCompare(b.title));
  const news: NewsItem[] = recentNews(d, now).sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id)).map((n) => clean({ id: n.id, title: n.title, publisher: n.publisher, date: n.date, url: n.url, communityIds: n.communityIds, topic: n.topic, summary: n.summary }));
  const jobs: JobItem[] = activeJobs(d, now).sort((a, b) => b.posted.localeCompare(a.posted) || a.id.localeCompare(b.id)).map((j) => clean({ id: j.id, title: j.title, employer: j.employer, communityId: j.communityId, regionId: j.regionId, posted: j.posted, closes: j.closes, pay: j.pay, sector: j.sector, url: j.url, publisher: j.publisher }));
  const months = new Map<string, Item[]>();
  for (const e of d.archive) { const m = e.end.slice(0, 7); months.set(m, [...(months.get(m) ?? []), eventItem(e)]); }
  const files: Record<string, unknown> = {
    'events.json': events, 'places.json': places, 'news.json': news, 'jobs.json': jobs,
    'geo.json': { communities: g.communities.map(({ id, name, slug, county, regionId, aliases, lat, lon }) => clean({ id, name, slug, county, regionId, aliases, lat, lon })), regions: g.regions },
    'archive/ids.json': Object.fromEntries(d.archive.map((e) => [e.id, e.end.slice(0, 7)]).sort()),
    'archive/index.json': [...months].map(([month, r]) => ({ month, count: r.length })).sort((a, b) => b.month.localeCompare(a.month)),
  };
  for (const [m, r] of months) files[`archive/${m}.json`] = r.sort((a, b) => sortEvents(b, a));
  const body = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, JSON.stringify(v)]));
  const version = createHash('sha256').update(Object.entries(body).sort().flat().join('\n')).digest('hex').slice(0, 12);
  const status = readJson<{ finished?: string } | null>('state/last-run.json', null);
  const meta = { version, dataDate: now, refreshed: status?.finished ?? null, counts: { events: events.length, archived: d.archive.length, attractions: places.filter((p) => p.type === 'attraction').length, dining: places.filter((p) => p.type === 'dining').length, stays: places.filter((p) => p.type === 'stay').length, news: news.length, jobs: jobs.length }, sources: sources().filter((s) => s.enabled).length };
  fs.rmSync(out, { recursive: true, force: true });
  for (const [k, v] of Object.entries({ ...body, 'meta.json': JSON.stringify(meta) })) { fs.mkdirSync(path.dirname(path.join(out, k)), { recursive: true }); fs.writeFileSync(path.join(out, k), v); }
  return meta;
}
