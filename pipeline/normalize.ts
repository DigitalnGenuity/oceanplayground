import { createHash } from 'node:crypto';
import { z } from 'zod';
import { readJson, type Data } from './db.ts';
import { Event, Job, News, Price, type Source } from './schema.ts';
import { canonicalUrl, norm, plain, safeUrl, slugify } from '../src/lib/text.ts';
import { communityIndex, resolveCommunity } from '../src/lib/geo.ts';
import { today, toUtc, isDay, daysBetween } from '../src/lib/dates.ts';
import type { Geo } from '../src/lib/types.ts';

/** What a collector, or Claude working from a source page, hands over. Everything in it is untrusted. */
export const Candidate = z.object({
  type: z.enum(['event', 'news', 'job']), title: z.string(), url: z.string(), record: z.string().optional(),
  community: z.string().optional(), county: z.string().optional(), region: z.string().optional(), places: z.array(z.string()).optional(), provinceWide: z.boolean().optional(),
  start: z.string().optional(), end: z.string().optional(), startTime: z.string().optional(), endTime: z.string().optional(), venue: z.string().optional(), organizer: z.string().optional(),
  kind: z.string().optional(), cancelled: z.boolean().optional(), price: z.unknown().optional(), summary: z.string().optional(), accessibility: z.string().optional(), ages: z.string().optional(),
  publisher: z.string().optional(), date: z.string().optional(), topic: z.string().optional(),
  employer: z.string().optional(), posted: z.string().optional(), closes: z.string().optional(), pay: z.string().optional(), sector: z.string().optional(),
}).strict();
export type Candidate = z.infer<typeof Candidate>;
export interface Rejected { sourceId: string; reason: string; title: string; url?: string; candidate: unknown }
export type Change = 'added' | 'updated' | 'unchanged';

export const hash = (...s: (string | undefined)[]) => createHash('sha256').update(s.map((x) => x ?? '').join('\u0001')).digest('hex').slice(0, 10);
export const seriesId = (title: string, venue = '', community = '') => 's' + hash(norm(title), norm(venue), community);
const opt = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

interface Venue { name: string; communityId: string; lat: number; lon: number; source: string; ref: string }
let cache: Venue[] | undefined;
const venues = () => (cache ??= readJson<Venue[]>('registry/venues.json', []));

/** Venue coordinates come only from an exact name match inside the same community; otherwise the community centre, marked approximate. */
export function locate(d: Pick<Data, 'places'>, g: Geo, venue: string | undefined, communityId: string | undefined, now: string) {
  const c = g.communities.find((x) => x.id === communityId);
  const v = venue && norm(venue.split(',')[0]!).replace(/^the /, '');
  const known = v ? venues().find((x) => x.communityId === communityId && norm(x.name).replace(/^the /, '') === v) : undefined;
  if (known) return { lat: known.lat, lon: known.lon, geo: { precision: 'venue' as const, source: known.source, ref: known.ref, verified: now } };
  const hits = v ? d.places.filter((x) => x.communityId === communityId && x.lat != null && x.geo?.precision === 'exact' && norm(x.title) === v) : [];
  if (hits.length === 1) return { lat: hits[0]!.lat, lon: hits[0]!.lon, geo: { precision: 'venue' as const, source: 'overture-places', ref: hits[0]!.id, verified: now } };
  return c?.lat != null ? { lat: c.lat, lon: c.lon, geo: { precision: 'community' as const, source: 'community-registry', verified: now } } : {};
}

// Community names that are also everyday words or other cities. A headline alone is not enough to place a story there.
const COMMON = new Set(['economy', 'prospect', 'brooklyn', 'kingston', 'windsor', 'oxford', 'trenton', 'enfield', 'conway', 'wallace', 'inverness', 'berwick', 'martinique', 'deerfield', 'waterville', 'hebron', 'middleton', 'brookfield', 'brookside', 'greenwood', 'chester', 'conway', 'little river', 'lower river', 'sandy point', 'maitland', 'caledonia', 'sydney', 'liverpool', 'canning']);
export function placesInText(t: string, g: Geo, ix = communityIndex(g)): string[] {
  const words = ` ${norm(t)} `, out = new Set<string>();
  for (const [n, cs] of [...ix].sort((a, b) => b[0].length - a[0].length)) if (cs.length === 1 && !COMMON.has(n) && words.includes(` ${n} `)) out.add(cs[0]!.id);
  return [...out];
}
const TOPIC: [RegExp, string][] = [
  [/\b(rcmp|police|court|charged|arrest|murder|sentenc|trial|crash|stolen|homicide)/i, 'Police & courts'], [/\b(hospital|health|doctor|nurse|flu|vaccine|clinic)/i, 'Health'],
  [/\b(storm|snow|rainfall|hurricane|forecast|wind warning|environment canada)/i, 'Weather'], [/\b(road|highway|ferry|bridge|transit|flight|airport|bus)\b/i, 'Getting around'],
  [/\b(school|university|college|student|teacher)/i, 'Education'], [/\b(premier|council|minister|legislature|election|budget|government|mla)\b/i, 'Government'],
  [/\b(job|business|housing|economy|company|fishery|industry)/i, 'Economy'], [/\b(climate|wildlife|forest|coastal|pollution|environment)/i, 'Environment'],
];

export function apply(d: Data, raw: unknown, src: Source, g: Geo, now = today()): { change: Change } | { rejected: string } {
  const parsed = Candidate.safeParse(raw);
  if (!parsed.success) return { rejected: parsed.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') };
  const c = parsed.data, url = safeUrl(c.url), title = plain(c.title, 220);
  if (!url) return { rejected: 'link is not a web address' };
  if (!title) return { rejected: 'no title' };
  const ref = opt({ sourceId: src.id, url, record: c.record, retrieved: now });
  if (c.type === 'news') return news(d, c, title, url, ref, src, g, now);
  const com = c.community ? resolveCommunity(c.community, g, c.county) : undefined;
  // A posting for "Multiple locations" is still a posting, so career sites keep the place as text.
  if (c.community && !com && src.access !== 'careers') return { rejected: `community "${plain(c.community, 60)}" is unknown or ambiguous` };
  const region = com?.regionId ?? g.regions.find((r) => norm(r.name) === norm(c.region ?? ''))?.id;
  if (c.type === 'job') return job(d, c, title, url, ref, src, com?.id, region, now);
  if (!com && !region && !c.provinceWide) return { rejected: 'no confirmed Nova Scotia location' };

  if (!isDay(c.start)) return { rejected: 'no valid start date' };
  const end = c.end ?? c.start;
  if (!isDay(end)) return { rejected: 'end date is not valid' };
  if (end < c.start) return { rejected: 'ends before it starts' };
  const venue = plain(c.venue, 200) || undefined;
  const all = [...d.events, ...d.archive];
  // Some sources reuse one record for every edition. Once an edition has ended, a later date is a new event, not a new date for the old one.
  const byRecord = c.record ? all.filter((e) => e.sources.some((s) => s.sourceId === src.id && s.record === c.record)) : [];
  const sameSource = byRecord.find((e) => e.start === c.start) ?? byRecord.find((e) => !(e.status === 'archived' && e.archiveCause !== 'cancelled' && c.start! > e.end));
  const key = canonicalUrl(url);
  const found = sameSource ?? all.find((e) => e.start === c.start && (!e.startTime || !c.startTime || e.startTime === c.startTime)
    && ((canonicalUrl(e.url) === key && similar(e.title, title)) || (norm(e.title) === norm(title) && e.communityId === com?.id && (!venue || !e.venue || norm(e.venue) === norm(venue)))));
  // New occurrence: a returning annual event never reuses last year's ID, because the start date is part of it.
  const edition = c.record && !byRecord.length;
  const id = found?.id ?? 'e' + hash(src.id, c.record ?? key, edition ? '' : c.start, edition ? '' : c.startTime, norm(title));
  const trusted = !found || src.trust >= Math.max(...found.sources.map((s) => TRUST.get(s.sourceId) ?? 1));
  const pick = <T,>(mine: T | undefined, theirs: T | undefined) => (trusted ? mine ?? theirs : theirs ?? mine);
  const price = c.price === undefined ? undefined : Price.safeParse(c.price);
  if (price && !price.success) return { rejected: `price: ${price.error.issues.map((i) => i.message).join('; ')}` };
  const start = trusted ? c.start : found!.start, stop = trusted ? (c.end ?? (found && found.start === c.start ? found.end : c.start)) : found!.end;
  const moved = !!found && (found.start !== start || (!!found.startTime && !!c.startTime && trusted && found.startTime !== c.startTime));
  const place = found && !moved && found.communityId === (com?.id ?? found.communityId) ? opt({ lat: found.lat, lon: found.lon, geo: found.geo }) : locate(d, g, venue, com?.id, now);
  const startTime = pick(c.startTime, found?.startTime);
  const rec: Event = opt({
    id, type: 'event' as const, kind: (found?.kind ?? kindOf(c.kind, title)) as Event['kind'], title: pick(title, found?.title)!, slug: found?.slug ?? `${slugify(title)}-${id}`.toLowerCase(),
    seriesId: found?.seriesId ?? seriesId(title, venue, com?.id), scope: com ? 'community' as const : region ? 'region' as const : 'province' as const, communityId: com?.id ?? found?.communityId, regionId: region ?? found?.regionId,
    ...place, start, end: stop, startTime, endTime: pick(c.endTime, found?.endTime), startUtc: startTime ? toUtc(start, startTime).toISOString() : undefined,
    venue: pick(venue, found?.venue), organizer: pick(plain(c.organizer, 200) || undefined, found?.organizer), summary: pick(plain(c.summary) || undefined, found?.summary),
    accessibility: pick(plain(c.accessibility, 300) || undefined, found?.accessibility), ages: pick(plain(c.ages, 100) || undefined, found?.ages),
    price: price?.data && (trusted || found?.price.state === 'unknown') ? price.data : found?.price ?? { state: 'unknown' as const }, url: trusted ? url : found!.url, image: found?.image,
    lifecycle: c.cancelled ? 'cancelled' as const : moved ? 'rescheduled' as const : found?.lifecycle === 'ended' ? 'ended' as const : found?.lifecycle ?? 'scheduled' as const, status: found?.status ?? 'active' as const,
    archivedAt: found?.archivedAt, archiveCause: found?.archiveCause,
    revisions: moved ? [...(found!.revisions ?? []), opt({ at: now, start: found!.start, end: found!.end, startTime: found!.startTime, note: `Date changed by ${src.publisher}` })] : found?.revisions,
    sources: mergeRefs(found?.sources, ref), createdAt: found?.createdAt ?? now, updatedAt: found?.updatedAt ?? now, verifiedAt: now,
  });
  // A rescheduled event with a future date comes back from the archive.
  if (rec.status === 'archived' && moved && rec.end >= now) { rec.status = 'active'; delete rec.archivedAt; delete rec.archiveCause; }
  const ok = Event.safeParse(rec);
  if (!ok.success) return { rejected: ok.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') };
  const same = !!found && content(found) === content(rec);
  // Leave an unchanged record alone (so a quiet run writes nothing) except to renew its checked date once a week.
  if (same && daysBetween(found!.verifiedAt, now) < 7) return { change: 'unchanged' };
  if (found) { d.events = d.events.filter((e) => e !== found); d.archive = d.archive.filter((e) => e !== found); }
  if (found && !same) rec.updatedAt = now;
  (rec.status === 'archived' ? d.archive : d.events).push(rec);
  return { change: !found ? 'added' : same ? 'unchanged' : 'updated' };
}
const TRUST = new Map<string, number>();
export const setTrust = (s: Source[]) => { for (const x of s) TRUST.set(x.id, x.trust); };
const content = (e: Event) => JSON.stringify({ ...e, updatedAt: 0, verifiedAt: 0, sources: e.sources.map((s) => s.sourceId + (s.record ?? s.url)) });
const similar = (a: string, b: string) => { const x = new Set(norm(a).split(' ')), y = norm(b).split(' '); return y.filter((w) => x.has(w)).length >= Math.min(x.size, y.length) * .6; };
function mergeRefs<T extends { sourceId: string; url: string; record?: string }>(old: T[] | undefined, r: T): T[] {
  const same = (s: T) => s.sourceId === r.sourceId && (s.record && r.record ? s.record === r.record : canonicalUrl(s.url) === canonicalUrl(r.url));
  return old?.some(same) ? old.map((s) => (same(s) ? { ...s, ...r } : s)) : [...(old ?? []), r];
}
function kindOf(k: string | undefined, title: string) {
  if (k && ['music', 'arts', 'family', 'festivals', 'markets', 'food', 'outdoors', 'history', 'sports'].includes(k)) return k;
  const t = title.toLowerCase();
  return /market/.test(t) ? 'markets' : /concert|music|band|jam|symphony|ceilidh|c[eè]ilidh/.test(t) ? 'music' : /theatre|play|comedy|dance|exhibit|gallery|film/.test(t) ? 'arts' : /kids|family|storytime|children/.test(t) ? 'family'
    : /hike|walk|paddle|snowshoe/.test(t) ? 'outdoors' : /hockey|race|run\b|tournament|skate/.test(t) ? 'sports' : /dinner|supper|breakfast|tasting|wine|beer/.test(t) ? 'food' : /museum|history|heritage/.test(t) ? 'history' : 'festivals';
}

function news(d: Data, c: Candidate, title: string, url: string, ref: News['sources'][number], src: Source, g: Geo, now: string) {
  if (!isDay(c.date)) return { rejected: 'no valid publication date' };
  if (c.date > now) return { rejected: 'publication date is in the future' };
  const ix = communityIndex(g), publisher = plain(c.publisher, 80) || src.publisher;
  const named = (c.places ?? []).map((p) => resolveCommunity(p, g, undefined, ix)?.id);
  if (named.includes(undefined)) return { rejected: `unknown or ambiguous place in ${JSON.stringify(c.places)}` };
  const found = d.news.find((n) => canonicalUrl(n.url) === canonicalUrl(url));
  const ids = found?.communityIds ?? (c.places ? (named as string[]) : placesInText(`${title} ${c.summary ?? ''}`, g, ix));
  const topic = (TOPIC.find(([, t]) => t === c.topic)?.[1] ?? found?.topic ?? (c.topic === 'Community' ? 'Community' : TOPIC.find(([r]) => r.test(title))?.[1]) ?? 'Community') as News['topic'];
  const rec: News = opt({ id: found?.id ?? 'n' + hash(canonicalUrl(url)), title, publisher, date: found?.date ?? c.date, url: found?.url ?? url, communityIds: ids, scope: ids.length ? 'community' as const : 'province' as const, topic, summary: plain(c.summary, 300) || found?.summary, sources: mergeRefs(found?.sources, ref), createdAt: found?.createdAt ?? now });
  return put(d.news, found, rec, News);
}
function job(d: Data, c: Candidate, title: string, url: string, ref: Job['sources'][number], src: Source, communityId: string | undefined, regionId: string | undefined, now: string) {
  if (!isDay(c.posted) || (c.closes && !isDay(c.closes))) return { rejected: 'posting or closing date is not valid' };
  if (!c.employer) return { rejected: 'no employer' };
  if (c.closes && c.closes < now) return { rejected: 'already closed' };
  const found = d.jobs.find((j) => canonicalUrl(j.url) === canonicalUrl(url) || (posting(url) && posting(j.url) === posting(url)));
  const sector = (['Health & care', 'Trades & industry', 'Office & government', 'Food & retail', 'Professional'].includes(c.sector ?? '') ? c.sector : found?.sector ?? sectorOf(title)) as Job['sector'];
  const rec: Job = opt({ id: found?.id ?? 'j' + hash(canonicalUrl(url)), title, employer: (src.access === 'careers' && found?.employer) || plain(c.employer, 200), communityId, regionId, locality: communityId ? undefined : plain(c.community, 80) || found?.locality, posted: c.posted, closes: c.closes, pay: plain(c.pay, 80) || undefined, sector, url: found?.url ?? url, publisher: plain(c.publisher, 80) || src.publisher, sources: mergeRefs(found?.sources, ref), createdAt: found?.createdAt ?? now });
  return put(d.jobs, found, rec, Job);
}
/** Career sites put the title in the address, so an edited title changes it. The number at the end stays. */
const posting = (u: string) => { const x = new URL(u), n = x.pathname.match(/\/job\/.*\/(\d{6,})\/?$/)?.[1]; return n && `${x.host}/${n}`; };
const sectorOf = (t: string) => (/nurse|care|health|medical|pharm|dent/i.test(t) ? 'Health & care' : /cook|server|cashier|retail|food|baker|barista|store/i.test(t) ? 'Food & retail' : /clerk|admin|coordinator|officer|policy|assistant/i.test(t) ? 'Office & government'
  : /engineer|analyst|manager|teacher|accountant|developer/i.test(t) ? 'Professional' : 'Trades & industry');
function put<T extends { id: string; sources: { retrieved: string }[] }>(rows: T[], found: T | undefined, rec: T, schema: { safeParse(x: unknown): { success: boolean; error?: z.ZodError } }): { change: Change } | { rejected: string } {
  const ok = schema.safeParse(rec);
  if (!ok.success) return { rejected: ok.error!.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') };
  if (!found) { rows.push(rec); return { change: 'added' }; }
  const strip = (x: T) => { const { sources: _, ...r } = x; return JSON.stringify(Object.entries(r).sort()); };
  const same = strip(found) === strip(rec);
  if (same) return { change: 'unchanged' };
  rows[rows.indexOf(found)] = rec;
  return { change: 'updated' };
}
