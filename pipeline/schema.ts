import { z } from 'zod';
import { isDay } from '../src/lib/dates.ts';
import { safeUrl } from '../src/lib/text.ts';
import { EVENT_KINDS, ATTRACTION_KINDS, STAY_KINDS, TOPICS, SECTORS } from '../src/lib/taxonomy.ts';

export const SCHEMA_VERSION = 1;
const day = z.string().refine(isDay, 'not a calendar date (YYYY-MM-DD)');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const url = z.string().refine((u) => !!safeUrl(u), 'not a web link');
const text = (max: number) => z.string().trim().min(1).max(max).refine((s) => !/<\/?[a-z][^>]*>/i.test(s), 'contains markup');
const keys = (o: Record<string, unknown>) => z.enum(Object.keys(o) as [string, ...string[]]);

export const Price = z.object({
  state: z.enum(['free', 'fixed', 'range', 'starting', 'donation', 'variable', 'unknown']),
  low: z.number().min(0).max(20000).optional(), high: z.number().min(0).max(20000).optional(), currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  unit: z.enum(['adult', 'child', 'person', 'ticket', 'meal', 'room-night', 'site-night', 'group', 'vehicle']).optional(),
  basis: z.enum(['published', 'estimated']).optional(), evidence: z.array(url).optional(), wording: text(300).optional(), assumptions: text(300).optional(), taxes: text(80).optional(), asOf: day.optional(),
}).strict().superRefine((p, c) => {
  const bad = (m: string) => c.addIssue({ code: 'custom', message: m });
  if (p.state === 'unknown') { if (p.low != null || p.high != null) bad('unknown price carries an amount'); return; }
  if (!p.evidence?.length || !p.asOf || !p.basis) bad('a price needs basis, evidence and asOf');
  if (['fixed', 'range', 'starting'].includes(p.state) && (p.low == null || !p.unit || !p.currency)) bad('amount, unit and currency are required');
  if (p.state === 'range' && (p.high == null || p.high <= p.low!)) bad('range needs high above low');
});
export const SourceRef = z.object({ sourceId: z.string(), url, record: z.string().optional(), retrieved: day, release: z.string().optional() }).strict();
const Geo = z.object({ precision: z.enum(['exact', 'venue', 'community']), source: z.string(), ref: z.string().optional(), verified: day }).strict();
const located = { communityId: z.string().optional(), regionId: z.string().optional(), lat: z.number().min(43).max(47.7).optional(), lon: z.number().min(-67).max(-59).optional(), geo: Geo.optional() };
const base = { id: z.string().regex(/^[a-z0-9-]{1,60}$/i), slug: z.string().regex(/^[a-z0-9-]+$/), title: text(220), sources: z.array(SourceRef).min(1), createdAt: day };

export const Event = z.object({
  ...base, ...located, type: z.literal('event'), kind: keys(EVENT_KINDS), seriesId: z.string(), scope: z.enum(['community', 'region', 'province']),
  start: day, end: day, startTime: time.optional(), endTime: time.optional(), startUtc: z.string().optional(), venue: text(200).optional(), organizer: text(200).optional(), summary: text(400).optional(),
  accessibility: text(300).optional(), ages: text(100).optional(), price: Price, url, image: z.string().optional(),
  lifecycle: z.enum(['scheduled', 'cancelled', 'rescheduled', 'ended']), status: z.enum(['active', 'archived']), archivedAt: day.optional(), archiveCause: z.enum(['ended', 'cancelled', 'legacy-import']).optional(),
  revisions: z.array(z.object({ at: day, start: day, end: day, startTime: time.optional(), note: z.string() }).strict()).optional(), updatedAt: day, verifiedAt: day,
}).strict().superRefine((e, c) => {
  if (e.end < e.start) c.addIssue({ code: 'custom', message: 'ends before it starts' });
  if (e.status === 'archived' && (!e.archivedAt || !e.archiveCause)) c.addIssue({ code: 'custom', message: 'archived without date or cause' });
  if (e.scope === 'community' && !e.communityId) c.addIssue({ code: 'custom', message: 'community scope without community' });
});
export const Place = z.object({
  ...base, ...located, type: z.enum(['attraction', 'dining', 'stay']), kind: keys({ restaurant: 1, ...ATTRACTION_KINDS, ...STAY_KINDS }),
  nearKm: z.number().optional(), address: text(200).optional(), url: url.optional(), cuisine: text(60).optional(), summary: text(400).optional(), hours: text(300).optional(), season: text(300).optional(),
  accessibility: text(300).optional(), image: z.string().optional(), price: Price, curated: z.boolean(),
}).strict();
export const News = z.object({
  id: base.id, title: text(300), publisher: text(80), date: day, url, communityIds: z.array(z.string()), scope: z.enum(['community', 'province']),
  topic: z.enum(TOPICS as [string, ...string[]]), summary: text(400).optional(), sources: base.sources, createdAt: day,
}).strict();
export const Job = z.object({
  id: base.id, title: text(200), employer: text(200), communityId: z.string().optional(), regionId: z.string().optional(), locality: z.string().optional(),
  posted: day, closes: day.optional(), pay: text(80).optional(), sector: z.enum(SECTORS as [string, ...string[]]), url, publisher: text(80), sources: base.sources, createdAt: day,
}).strict();
export const Source = z.object({
  id: z.string(), publisher: z.string(), url, content: z.array(z.enum(['events', 'news', 'jobs', 'places'])), geography: z.string(), trust: z.number().int().min(1).max(5),
  access: z.enum(['rss', 'ical', 'jsonld', 'careers', 'assistant', 'open-data']), feed: url.optional(), attribution: z.string(), everyHours: z.number().positive(), parser: z.number().int(), enabled: z.boolean(), employer: text(200).optional(), notes: z.string().optional(),
}).strict();
export type Event = z.infer<typeof Event>; export type Place = z.infer<typeof Place>; export type News = z.infer<typeof News>; export type Job = z.infer<typeof Job>; export type Source = z.infer<typeof Source>;
export type Kind = 'events' | 'news' | 'jobs' | 'places';
export const SCHEMAS = { events: Event, news: News, jobs: Job, places: Place } as const;
