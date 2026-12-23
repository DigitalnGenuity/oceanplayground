/**
 * The datastore: one JSON record per line, committed to the repository. Active records live in
 * data/store/<kind>.ndjson; ended events move to data/store/archive/events-YYYY-MM.ndjson.
 */
import fs from 'node:fs';
import path from 'node:path';
import { SCHEMAS, type Event, type Job, type Kind, type News, type Place, type Source } from './schema.ts';
import type { Geo } from '../src/lib/types.ts';

export interface Data { events: Event[]; archive: Event[]; news: News[]; jobs: Job[]; places: Place[] }
// The site build bundles this file elsewhere, so it falls back to the folder the command runs in.
const beside = path.resolve(import.meta.dirname, '../data');
export const ROOT = process.env.OP_DATA ?? (fs.existsSync(path.join(beside, 'registry')) ? beside : path.resolve('data'));
const p = (...a: string[]) => path.join(ROOT, ...a);

export const readJson = <T,>(f: string, d?: T): T => { try { return JSON.parse(fs.readFileSync(p(f), 'utf8')); } catch (e) { if (d !== undefined && (e as NodeJS.ErrnoException).code === 'ENOENT') return d; throw new Error(`${f}: ${(e as Error).message}`); } };
/** Write then rename, so a crash never leaves half a file. */
export function writeFile(f: string, body: string) { const t = p(f); fs.mkdirSync(path.dirname(t), { recursive: true }); fs.writeFileSync(`${t}.tmp`, body); fs.renameSync(`${t}.tmp`, t); }
export const writeJson = (f: string, v: unknown) => writeFile(f, JSON.stringify(v, null, 1) + '\n');
const lines = <T,>(f: string): T[] => (fs.existsSync(p(f)) ? fs.readFileSync(p(f), 'utf8').split('\n').filter(Boolean).map((l, i) => { try { return JSON.parse(l) as T; } catch { throw new Error(`${f}:${i + 1} is not valid JSON`); } }) : []);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const dump = (r: { id: string }[]) => [...r].sort((a, b) => cmp(a.id, b.id)).map((x) => JSON.stringify(x)).join('\n') + (r.length ? '\n' : '');

export const geo = (): Geo => ({ communities: readJson('registry/communities.json'), regions: readJson('registry/regions.json') });
export const sources = (): Source[] => readJson('registry/sources.json');
export function load(): Data {
  const dir = p('store/archive');
  const months = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^events-\d{4}-\d{2}\.ndjson$/.test(f)).sort() : [];
  return { events: lines('store/events.ndjson'), archive: months.flatMap((m) => lines<Event>(`store/archive/${m}`)), news: lines('store/news.ndjson'), jobs: lines('store/jobs.ndjson'), places: lines('store/places.ndjson') };
}
export function save(d: Data) {
  // Archive first: if the run dies between writes, an event is briefly in both files and load-time validation reports it, but nothing is lost.
  const by = new Map<string, Event[]>();
  for (const e of d.archive) { const m = e.end.slice(0, 7); by.set(m, [...(by.get(m) ?? []), e]); }
  for (const [m, r] of by) put(`store/archive/events-${m}.ndjson`, dump(r));
  put('store/events.ndjson', dump(d.events)); put('store/news.ndjson', dump(d.news)); put('store/jobs.ndjson', dump(d.jobs)); put('store/places.ndjson', dump(d.places));
}
function put(f: string, body: string) { if (!fs.existsSync(p(f)) || fs.readFileSync(p(f), 'utf8') !== body) writeFile(f, body); }

export function validate(d: Data, g = geo()): string[] {
  const err: string[] = [], cs = new Map(g.communities.map((c) => [c.id, c])), rs = new Set(g.regions.map((r) => r.id)), src = new Set(sources().map((s) => s.id));
  const run = (kind: Kind, rows: { id: string }[], label: string = kind) => {
    const seen = new Set<string>();
    for (const r of rows) {
      const x = SCHEMAS[kind].safeParse(r);
      if (!x.success) err.push(`${label} ${r.id}: ${x.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
      if (seen.has(r.id)) err.push(`${label} ${r.id}: duplicate id`); seen.add(r.id);
      const a = r as Partial<Event & News>;
      for (const c of [a.communityId, ...(a.communityIds ?? [])]) if (c && !cs.has(c)) err.push(`${label} ${r.id}: unknown community ${c}`);
      if (a.regionId && !rs.has(a.regionId)) err.push(`${label} ${r.id}: unknown region ${a.regionId}`);
      for (const s of a.sources ?? []) if (!src.has(s.sourceId)) err.push(`${label} ${r.id}: unregistered source ${s.sourceId}`);
    }
    return seen;
  };
  const act = run('events', d.events), arc = run('events', d.archive, 'archive');
  for (const id of act) if (arc.has(id)) err.push(`event ${id} is both active and archived`);
  for (const e of d.events) if (e.status !== 'active') err.push(`event ${e.id} is archived but in the active file`);
  for (const e of d.archive) if (e.status !== 'archived') err.push(`event ${e.id} is active but in the archive`);
  run('news', d.news); run('jobs', d.jobs); run('places', d.places);
  const slugs = new Set<string>();
  for (const x of [...d.events, ...d.archive, ...d.places]) { const k = `${x.type}/${x.slug}`; if (slugs.has(k)) err.push(`duplicate address ${k}`); slugs.add(k); }
  return err;
}
