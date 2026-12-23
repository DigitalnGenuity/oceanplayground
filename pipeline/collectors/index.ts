import { XMLParser } from 'fast-xml-parser';
import type { Source } from '../schema.ts';
import type { Candidate } from '../normalize.ts';
import { decode, plain } from '../../src/lib/text.ts';
import { today, nowTime } from '../../src/lib/dates.ts';

/** Collectors turn a fetched body into candidates. They never write records, and they throw when a body is not what they expect. */
export type Collector = (body: string, src: Source) => Candidate[];
const arr = <T,>(x: T | T[] | undefined): T[] => (x == null ? [] : Array.isArray(x) ? x : [x]);
const txt = (x: unknown): string => (x == null ? '' : typeof x === 'object' ? String((x as Record<string, unknown>)['#text'] ?? '') : String(x));
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;

export const rss: Collector = (body) => {
  const x = new XMLParser({ ignoreAttributes: false, processEntities: false, trimValues: true, parseTagValue: false }).parse(body);
  const items = x.rss ? arr<any>(x.rss.channel?.item) : x.feed ? arr<any>(x.feed.entry) : x['rdf:RDF'] ? arr<any>(x['rdf:RDF'].item) : undefined;
  if (!items) throw new Error('not an RSS or Atom feed');
  return items.flatMap((i) => {
    const link = txt(i.link) || arr<any>(i.link).find((l) => !l['@_rel'] || l['@_rel'] === 'alternate')?.['@_href'] || txt(i.guid);
    const when = new Date(txt(i.pubDate) || txt(i.published) || txt(i.updated) || txt(i['dc:date']));
    if (!link || Number.isNaN(when.getTime())) return [];
    // A CDATA body is already markup. Decoding it again would turn the entities inside its attributes into stray tags and quotes.
    const body = txt(i.description) || txt(i.summary), summary = plain(/<[a-z]/i.test(body) ? body : decode(body), 280);
    return [clean({ type: 'news' as const, title: plain(decode(txt(i.title)), 300), url: decode(link), record: txt(i.guid) || txt(i.id) || undefined, date: today(when), summary })];
  });
};

/** ISO date-times with an offset become Atlantic wall-clock times; without one they are already local. */
export function localParts(s: string): { day?: string; time?: string } {
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!m) return {};
  if (!m[2]) return { day: m[1] };
  if (!m[3]) return { day: m[1], time: m[2] };
  const d = new Date(`${m[1]}T${m[2]}:00${m[3].length === 5 ? m[3].slice(0, 3) + ':' + m[3].slice(3) : m[3]}`);
  return Number.isNaN(d.getTime()) ? {} : { day: today(d), time: nowTime(d) };
}

export const jsonld: Collector = (body, src) => {
  const blocks = [...body.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((m) => { try { return [JSON.parse(m[1]!)]; } catch { return []; } });
  if (!blocks.length) throw new Error('page has no structured data');
  const all: any[] = [];
  const walk = (x: any) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { all.push(x); walk(x['@graph']); walk(x.itemListElement); walk(x.item); walk(x.subEvent); } };
  blocks.forEach(walk);
  return all.filter((e) => arr<string>(e['@type']).some((t) => /Event$|^Festival$/.test(t)) && e.startDate && e.name).map((e) => {
    const s = localParts(String(e.startDate)), f = e.endDate ? localParts(String(e.endDate)) : {}, loc = arr<any>(e.location)[0] ?? {}, a = typeof loc.address === 'object' ? loc.address : {};
    const offers = arr<any>(e.offers).filter((o) => o && (!o.priceCurrency || o.priceCurrency === 'CAD')), nums = offers.flatMap((o) => [o.price, o.lowPrice, o.highPrice]).filter((n) => n != null && n !== '').map(Number).filter(Number.isFinite);
    const lo = Math.min(...nums), hi = Math.max(...nums), url = String(e.url || src.url);
    const price = !nums.length ? undefined : { state: hi === 0 ? 'free' : lo === hi ? 'fixed' : 'range', ...(hi === 0 ? {} : { low: lo, ...(lo === hi ? {} : { high: hi }) }), currency: 'CAD', unit: 'ticket', basis: 'published', evidence: [url], asOf: today() };
    return clean({
      type: 'event' as const, title: plain(e.name, 220), url, record: e['@id'] ? String(e['@id']) : undefined, start: s.day, startTime: s.time === '00:00' ? undefined : s.time, end: f.day, endTime: f.time === '00:00' || f.time === '23:59' ? undefined : f.time,
      venue: plain(loc.name, 200), community: plain(a.addressLocality, 80), organizer: plain(arr<any>(e.organizer)[0]?.name, 200), cancelled: /Cancelled/i.test(String(e.eventStatus ?? '')), price,
    });
  });
};

/** Single and all-day VEVENTs. Repeating rules are not expanded: guessing dates would invent events. */
export const ical: Collector = (body) => {
  if (!/BEGIN:VCALENDAR/.test(body)) throw new Error('not a calendar file');
  const un = (s?: string) => plain((s ?? '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1'));
  return body.replace(/\r?\n[ \t]/g, '').split('BEGIN:VEVENT').slice(1).flatMap((b) => {
    const f: Record<string, { v: string; p: string }> = {};
    for (const l of b.split('END:VEVENT')[0]!.split(/\r?\n/)) { const m = l.match(/^([A-Z-]+)((?:;[^:]*)?):(.*)$/); if (m) f[m[1]!] ??= { p: m[2]!, v: m[3]! }; }
    if (f.RRULE || !f.DTSTART || !f.SUMMARY || !f.URL) return [];
    const dt = (x?: { v: string }) => { const m = x?.v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/); return m ? localParts(`${m[1]}-${m[2]}-${m[3]}${m[4] ? `T${m[4]}:${m[5]}${m[6] ?? ''}` : ''}`) : {}; };
    const s = dt(f.DTSTART), e = dt(f.DTEND);
    // An all-day DTEND is the day after the last day.
    const end = e.day && !e.time && s.day && e.day > s.day ? new Date(Date.parse(e.day) - 864e5).toISOString().slice(0, 10) : e.day;
    const loc = un(f.LOCATION?.v).split(',').map((x) => x.trim());
    return [clean({ type: 'event' as const, title: un(f.SUMMARY.v), url: f.URL.v, record: f.UID?.v, start: s.day, startTime: s.time, end, endTime: e.time, venue: loc[0], community: loc.length > 1 ? loc.at(-1)!.replace(/\s+(NS|Nova Scotia).*$/, '') && loc.find((x, i) => i > 0 && /^[A-Z]/.test(x) && !/^(NS|Nova Scotia|Canada)|\d/.test(x)) : undefined, summary: un(f.DESCRIPTION?.v), cancelled: f.STATUS?.v === 'CANCELLED' })];
  });
};
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "Dec 23, 2026" and "28-Dec-26", the two forms these sites print. */
export function printedDay(s: string): string | undefined {
  const a = s.match(/\b([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})\b/), b = s.match(/\b(\d{1,2})-([A-Z][a-z]{2})-(\d{2}|\d{4})\b/);
  const [y, m, d] = a ? [a[3]!, a[1]!, a[2]!] : b ? [b[3]!, b[2]!, b[1]!] : [], i = MON.indexOf((m ?? '').toLowerCase());
  return i < 0 ? undefined : `${y!.length === 2 ? `20${y}` : y}-${String(i + 1).padStart(2, '0')}-${d!.padStart(2, '0')}`;
}
const PAGE = 25;
/** The listing table of SAP SuccessFactors career sites, which Nova Scotia Health, the Province and its schools use. */
export const careers: Collector = (body, src) => {
  const rows = body.split(/<tr[^>]*class="[^"]*\bdata-row\b[^"]*"[^>]*>/i).slice(1).map((r) => r.split(/<\/tr>/i)[0]!);
  if (!rows.length) throw new Error('no job table on the page');
  const cell = (r: string, c: string) => plain(r.match(new RegExp(`<span[^>]*class="[^"]*\\b${c}\\b[^"]*"[^>]*>([\\s\\S]*?)</span>`, 'i'))?.[1], 200);
  return rows.flatMap((r) => {
    const a = [...r.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].find((m) => /jobTitle-link/.test(m[1]!)), href = a?.[1]!.match(/href="([^"]+)"/)?.[1], date = cell(r, 'jobDate');
    const posted = printedDay(date); if (!a || !href || !posted) return [];
    const url = new URL(decode(href), src.feed ?? src.url).href, place = cell(r, 'jobLocation').split(',')[0]!.trim();
    // The closing date sits in a column whose name differs by employer. It is the only other date in the row.
    const rest = plain(r.replace(/<span[^>]*class="[^"]*\bjobDate\b[\s\S]*?<\/span>/gi, ' '), 5000).replace(plain(a[2]), ' ');
    return [clean({ type: 'job' as const, title: plain(a[2], 200), url, record: url.match(/\/(\d{6,})\/?$/)?.[1], employer: src.employer ?? src.publisher, posted, closes: printedDay(rest), community: place || undefined })];
  });
};
/** Address of the page after `n` full ones, or nothing when the last page was not full. */
export function nextPage(src: Source, n: number, lastCount: number): string | undefined {
  if (src.access !== 'careers' || lastCount < PAGE || n >= 20) return;
  const u = new URL(src.feed ?? src.url);
  if (u.pathname.startsWith('/search')) u.searchParams.set('startrow', String(n * PAGE)); else u.pathname = `${u.pathname.replace(/\/$/, '')}/${n * PAGE}/`;
  return u.href;
}
export const collectors: Partial<Record<Source['access'], Collector>> = { rss, jsonld, ical, careers };
