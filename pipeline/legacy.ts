/** Imports the previous site's JSON files (data/legacy). Safe to run again: known IDs are left as they are. */
import type { Data } from './db.ts';
import { readJson } from './db.ts';
import { Event, Job, News, type Source } from './schema.ts';
import { locate, seriesId } from './normalize.ts';
import { resolveCommunity } from '../src/lib/geo.ts';
import { host, plain, safeUrl, slugify } from '../src/lib/text.ts';
import { LEGACY_CATEGORY } from '../src/lib/taxonomy.ts';
import { today } from '../src/lib/dates.ts';
import type { Geo } from '../src/lib/types.ts';

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
export interface LegacyFiles { events: any; archive: any; news: any; jobs: any }
export const legacyFiles = (): LegacyFiles => ({ events: readJson('legacy/events.json', {}), archive: readJson('legacy/events-archive.json', {}), news: readJson('legacy/news.json', {}), jobs: readJson('legacy/jobs.json', {}) });

export function importLegacy(d: Data, f: LegacyFiles, g: Geo, sources: Source[], now = today()) {
  const byHost = new Map(sources.map((s) => [host(s.url), s.id]));
  const sid = (u: string) => byHost.get(host(u)) ?? 'previous-site';
  const quarantine: { file: string; id: string; reason: string; record: unknown }[] = [];
  const count = { events: 0, archive: 0, news: 0, jobs: 0, skipped: 0 };
  const have = new Set([...d.events, ...d.archive, ...d.news, ...d.jobs].map((r) => r.id));
  const rows = (x: any, k: string): any[] => (Array.isArray(x?.[k]) ? x[k] : []);
  const put = (file: keyof typeof count, r: any, build: () => unknown, schema: any, into: any[]) => {
    if (have.has(r?.id)) { count.skipped++; return; }
    let x; try { x = schema.safeParse(build()); } catch (e) { x = { success: false, error: { issues: [{ path: [], message: (e as Error).message }] } }; }
    if (!x.success) { quarantine.push({ file, id: String(r?.id ?? ''), reason: x.error.issues.map((i: any) => `${i.path.join('.')} ${i.message}`).join('; '), record: r }); return; }
    have.add(r.id); into.push(x.data); count[file]++;
  };
  const place = (name: string, county?: string) => {
    if (!name) return undefined;
    const c = resolveCommunity(name, g, county || undefined);
    if (!c) throw new Error(`community "${name}" is unknown or ambiguous`);
    return c;
  };
  const event = (r: any, archived: boolean) => {
    const c = place(r.community, r.county), url = safeUrl(r.url), title = plain(r.title, 220), venue = plain(r.venue, 200);
    if (!url) throw new Error('unsafe or missing link');
    return clean({
      id: r.id, type: 'event', kind: LEGACY_CATEGORY[r.category] ?? 'festivals', title, slug: `${slugify(title)}-${slugify(r.id)}`, seriesId: seriesId(title, venue, c?.id), scope: c ? 'community' : 'province',
      communityId: c?.id, regionId: c?.regionId, ...locate(d, g, venue, c?.id, now), start: r.start, end: r.end || r.start, venue,
      // The old records had no times or prices, so these stay unknown until a source gives them.
      price: { state: 'unknown' }, url, lifecycle: archived ? 'ended' : 'scheduled', status: archived ? 'archived' : 'active', archivedAt: archived ? f.archive.archived ?? now : undefined, archiveCause: archived ? 'legacy-import' : undefined,
      sources: [{ sourceId: sid(url), url, record: r.id, retrieved: (archived ? f.archive.archived : f.events.updated) ?? now }], createdAt: now, updatedAt: now, verifiedAt: (archived ? f.archive.archived : f.events.updated) ?? now,
    });
  };
  for (const r of rows(f.events, 'events')) put('events', r, () => event(r, false), Event, d.events);
  for (const r of rows(f.archive, 'events')) put('archive', r, () => event(r, true), Event, d.archive);
  for (const r of rows(f.news, 'items')) put('news', r, () => {
    const ids = (r.places ?? []).map((p: string) => place(p)!.id);
    return clean({ id: r.id, title: plain(r.title, 300), publisher: r.source, date: r.date, url: safeUrl(r.url), communityIds: ids, scope: ids.length ? 'community' : 'province', topic: r.topic, summary: plain(r.summary, 400), sources: [{ sourceId: sid(r.url), url: r.url, record: r.id, retrieved: f.news.updated ?? now }], createdAt: now });
  }, News, d.news);
  for (const r of rows(f.jobs, 'items')) put('jobs', r, () => {
    const c = place(r.community, r.county);
    return clean({ id: r.id, title: plain(r.title, 200), employer: plain(r.employer, 200), communityId: c?.id, regionId: c?.regionId, locality: c ? undefined : 'Multiple locations', posted: r.posted, closes: r.closes, pay: plain(r.pay, 80), sector: r.sector, url: safeUrl(r.url), publisher: r.source, sources: [{ sourceId: sid(r.url), url: r.url, record: r.id, retrieved: f.jobs.updated ?? now }], createdAt: now });
  }, Job, d.jobs);
  return { count, quarantine };
}
