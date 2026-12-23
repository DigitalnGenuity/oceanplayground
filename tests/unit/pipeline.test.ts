import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Data } from '../../pipeline/db.ts';
import type { Source } from '../../pipeline/schema.ts';

// Every test runs on a throwaway copy, so the real data is never touched.
const real = path.resolve('data'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'op-'));
process.env.OP_DATA = tmp;
const seed = () => { fs.rmSync(tmp, { recursive: true, force: true }); for (const d of ['registry', 'store', 'legacy']) fs.cpSync(path.join(real, d), path.join(tmp, d), { recursive: true }); };
seed();
const db = await import('../../pipeline/db.ts'), { refresh, lock } = await import('../../pipeline/refresh.ts'), { apply, setTrust } = await import('../../pipeline/normalize.ts'), { archive, guard } = await import('../../pipeline/lifecycle.ts');
const { importLegacy, legacyFiles } = await import('../../pipeline/legacy.ts'), { rss, jsonld, ical, careers, localParts } = await import('../../pipeline/collectors/index.ts'), { get, robotsAllows } = await import('../../pipeline/http.ts'), { buildIndexes } = await import('../../pipeline/indexes.ts');
beforeEach(() => { seed(); setTrust(db.sources()); });
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const blank = (): Data => ({ events: [], archive: [], news: [], jobs: [], places: [] }), g = db.geo(), src = (id: string) => db.sources().find((s) => s.id === id)!, any = () => db.sources().find((s) => s.enabled && s.content.includes('events'))!;
const ev = (x: object = {}) => ({ type: 'event', title: 'Harbour Jazz Night', url: 'https://example.ca/jazz', community: 'Lunenburg', start: '2027-02-05', venue: 'Opera House', ...x });
const snap = () => Object.fromEntries((fs.readdirSync(path.join(tmp, 'store'), { recursive: true }) as string[]).filter((f) => f.endsWith('ndjson')).map((f) => [f, fs.readFileSync(path.join(tmp, 'store', f), 'utf8')]));

describe('import from the previous site', () => {
  it('brings over every record from the four files with its ID, and can run again', () => {
    const f = legacyFiles(), d = blank(), r = importLegacy(d, f, g, db.sources(), '2026-12-23');
    expect(r.quarantine).toEqual([]); expect(r.count).toMatchObject({ events: f.events.events.length, archive: f.archive.events.length, news: f.news.items.length, jobs: f.jobs.items.length });
    expect(d.events.map((e) => e.id).sort()).toEqual(f.events.events.map((e: { id: string }) => e.id).sort()); expect(d.events.find((e) => e.id === 'e2')).toMatchObject({ start: '2026-11-12', end: '2027-01-17' });
    expect(importLegacy(d, f, g, db.sources(), '2026-12-23').count).toMatchObject({ events: 0, archive: 0, news: 0, jobs: 0 });
  });
  it('queues unknown towns and copes with missing files', () => {
    const e = { id: 'zz', title: 'X', start: '2027-01-01', url: 'https://x.ca/', category: 'Music' }, r = importLegacy(blank(), { events: { events: [{ ...e, community: 'Atlantis' }] }, archive: {}, news: {}, jobs: {} }, g, db.sources());
    expect(r.quarantine[0]!.reason).toMatch(/Atlantis/); expect(importLegacy(blank(), { events: {}, archive: {}, news: {}, jobs: {} }, g, []).count.events).toBe(0);
  });
  it('keeps an event in one place when both old files have it', () => { const f = legacyFiles(), d = blank(); f.archive.events.push(f.events.events[0]); importLegacy(d, f, g, db.sources(), '2026-12-23'); expect(db.validate(d, g)).toEqual([]); });
});
describe('candidates', () => {
  const go = (d: Data, c: object, s = any(), now = '2026-12-23') => apply(d, c, s, g, now);
  it('adds once and stays put on repeats', () => { const d = blank(); expect(go(d, ev())).toEqual({ change: 'added' }); const a = structuredClone(d); expect(go(d, ev())).toEqual({ change: 'unchanged' }); expect(d).toEqual(a); });
  it('keeps the ID when a date moves, and records the old one', () => { const d = blank(); go(d, ev({ record: 'r1' })); const id = d.events[0]!.id; expect(go(d, ev({ record: 'r1', start: '2027-02-12' }))).toEqual({ change: 'updated' }); expect(d.events).toHaveLength(1); expect(d.events[0]).toMatchObject({ id, start: '2027-02-12', lifecycle: 'rescheduled' }); expect(d.events[0]!.revisions![0]!.start).toBe('2027-02-05'); });
  it('marks a cancellation without deleting', () => { const d = blank(); go(d, ev()); go(d, ev({ cancelled: true })); expect(d.events[0]!.lifecycle).toBe('cancelled'); });
  it('treats each date of a series as its own event', () => { const d = blank(); go(d, ev()); go(d, ev({ start: '2027-02-12' })); expect(d.events).toHaveLength(2); expect(new Set(d.events.map((e) => e.seriesId)).size).toBe(1); });
  it('gives next year’s edition a new ID even when the source reuses its record', () => {
    const d = blank(); go(d, ev({ record: 'r1' })); archive(d, new Date('2027-02-07T12:00:00Z')); expect(go(d, ev({ record: 'r1', start: '2028-02-04' }), any(), '2027-12-01')).toEqual({ change: 'added' }); expect(d.archive).toHaveLength(1); expect(d.events[0]!.id).not.toBe(d.archive[0]!.id);
    expect(go(d, ev({ record: 'r1', start: '2028-02-04' }), any(), '2027-12-02')).toEqual({ change: 'unchanged' });
  });
  it('rejects bad records with a reason', () => { const d = blank(); for (const [x, r] of [[{ community: 'Falmo' }, /unknown/], [{ url: 'javascript:1' }, /web address/], [{ start: '2027-02-31' }, /start date/], [{ end: '2026-01-01' }, /before/], [{ community: undefined }, /location/], [{ extra: 1 }, /extra|nrecognized/]] as const) { const y = go(d, ev(x)); expect('rejected' in y && y.rejected).toMatch(r); } expect(d.events).toHaveLength(0); });
  it('keeps no prices, even when a source sends one', () => { const d = blank(); go(d, ev({ price: { state: 'fixed', low: 5 } })); expect(d.events).toHaveLength(1); expect(JSON.stringify(d.events)).not.toContain('price'); });
  it('strips markup from titles', () => { const d = blank(); go(d, ev({ title: '<img src=x onerror=alert(1)>Jazz &amp; <b>Blues</b>' })); expect(d.events[0]!.title).toBe('Jazz & Blues'); });
  it('labels a town-level position as approximate', () => { const d = blank(); go(d, ev({ venue: 'Somewhere New' })); expect(d.events[0]!.geo!.precision).toBe('community'); });
});
describe('archive', () => {
  it('moves ended events, keeps IDs and links, and is safe to repeat', () => { const d = blank(); apply(d, ev(), any(), g, '2026-12-23'); const { id, slug } = d.events[0]!; expect(archive(d, new Date('2027-02-06T03:59:00Z'))).toBe(0); expect(archive(d, new Date('2027-02-06T04:01:00Z'))).toBe(1); expect(d.archive[0]).toMatchObject({ id, slug, status: 'archived', archiveCause: 'ended' }); expect(archive(d, new Date('2027-02-07T00:00:00Z'))).toBe(0); });
  it('stops a publish when content collapses', () => { const b = db.load(), a = structuredClone(b); a.events = a.events.slice(0, 40); expect(guard(b, a, '2026-12-23').join()).toMatch(/events fell/); a.events = b.events; a.archive = []; expect(guard(b, a, '2026-12-23').join()).toMatch(/archive shrank/); });
});
describe('career sites', () => {
  const at = new Date('2026-12-23T18:00:00Z'), row = (n: number, place = 'Truro', title = `Nurse ${n}`, closes = '12-Jan-27') => `<tr class="data-row"><td><span class="jobTitle hidden-phone"><a href="/nsha/job/${place}-Nurse/${n}/" class="jobTitle-link">${title}</a></span><div class="jobdetail-phone"><a class="jobTitle-link" href="/nsha/job/${place}-Nurse/${n}/">${title}</a><span class="jobLocation">${place}, NS, CA, B2N 5A1</span><span class="jobDate visible-phone">Dec 23, 2026</span></div></td><td><span class="jobFacility">${closes}</span></td></tr>`;
  const src = db.sources().find((s) => s.id === 'ns-health-jobs')!, pages = (rows: string[]) => async (u: string) => { if (u.endsWith('/robots.txt')) return new Response('', { status: 404 }); const n = +(u.match(/2571417\/(\d+)\//)?.[1] ?? 0); return new Response(`<table>${rows.slice(n, n + 25).join('')}</table>`); };
  it('reads a listing, with its closing date', () => { expect(careers(row(609225717), src)).toEqual([{ type: 'job', title: 'Nurse 609225717', url: 'https://jobs.nshealth.ca/nsha/job/Truro-Nurse/609225717/', record: '609225717', employer: 'Nova Scotia Health', posted: '2026-12-23', closes: '2027-01-12', community: 'Truro' }]); expect(() => careers('<p>Sorry</p>', src)).toThrow(/no job table/); });
  it('follows every page, keeps unplaced postings, and drops filled ones', async () => {
    // Start with no postings: the drop guard would rightly refuse to swap a full store of real ones for these few.
    fs.writeFileSync(path.join(tmp, 'store/jobs.ndjson'), '');
    const all = Array.from({ length: 30 }, (_, i) => row(600000000 + i, i ? 'Truro' : 'Multiple Locations')), o = { at, delay: 0, force: true, only: ['ns-health-jobs'] };
    const a = await refresh({ ...o, fetcher: pages(all) }); expect(a).toMatchObject({ status: 'success', counts: { added: 30, rejected: 0 } }); const mine = () => db.load().jobs.filter((j) => j.employer === 'Nova Scotia Health'); expect(mine().find((j) => !j.communityId)!.locality).toBe('Multiple Locations');
    const others = db.load().jobs.length - 30, id = mine().find((j) => j.url.endsWith('600000005/'))!.id; all[5] = row(600000005, 'Truro-new', 'Senior nurse'); await refresh({ ...o, fetcher: pages(all.slice(0, 29)) }); expect(mine()).toHaveLength(29); expect(mine().find((j) => j.id === id)!.title).toBe('Senior nurse'); expect(db.load().jobs.length - 29).toBe(others);
  });
});
describe('refresh', () => {
  const at = new Date('2026-12-23T18:00:00Z'), feed = (t = 'New rink opens in Truro') => `<?xml version="1.0"?><rss><channel><item><title>${t}</title><link>https://news.novascotia.ca/a1</link><pubDate>Tue, 22 Dec 2026 15:00:00 GMT</pubDate></item></channel></rss>`;
  const serve = (f: (u: string) => Response) => async (u: string) => (u.endsWith('/robots.txt') ? new Response('', { status: 404 }) : f(u));
  it('adds, then changes nothing on an identical second run', async () => {
    const o = { at, delay: 0, force: true, fetcher: serve(() => new Response(feed())) }; const a = await refresh({ ...o, only: ['global-halifax'] }); expect(a).toMatchObject({ status: 'success', counts: { added: 1 } }); const s = snap();
    const b = await refresh({ ...o, only: ['global-halifax'] }); expect(b.counts).toMatchObject({ added: 0, updated: 0, unchanged: 1 }); expect(snap()).toEqual(s);
  });
  it('writes nothing on a dry run', async () => { const s = snap(); await refresh({ at, delay: 0, force: true, dryRun: true, only: ['global-halifax'], fetcher: serve(() => new Response(feed())) }); expect(snap()).toEqual(s); expect(fs.existsSync(path.join(tmp, 'state/last-run.json'))).toBe(false); });
  it('keeps stored data through an outage and says so', async () => { const s = snap(), r = await refresh({ at, delay: 0, force: true, type: 'news', fetcher: serve(() => new Response('', { status: 503 })) }); expect(r.status).toBe('partial'); expect(r.warnings.join()).toMatch(/503/); const now = snap(); expect(now['news.ndjson']).toBe(s['news.ndjson']); expect(now['jobs.ndjson']).toBe(s['jobs.ndjson']); }, 30000);
  it('treats an error page as a failure, not as an empty feed', async () => { const r = await refresh({ at, delay: 0, force: true, only: ['global-halifax'], fetcher: serve(() => new Response('<html>Sorry</html>')) }); expect(r.sources[0]!.status).toBe('failed'); });
  it('refuses to run on damaged data', async () => { fs.appendFileSync(path.join(tmp, 'store/news.ndjson'), '{"id":"bad"}\n'); const r = await refresh({ at, delay: 0, only: ['global-halifax'], fetcher: serve(() => new Response(feed())) }); expect(r.status).toBe('failed'); expect(fs.readFileSync(path.join(tmp, 'store/news.ndjson'), 'utf8')).toContain('"bad"'); });
  it('lets only one run at a time, and clears a stale lock', async () => { const done = lock(); await expect(refresh({ at })).rejects.toThrow(/another refresh/); done(); const f = path.join(tmp, 'state/refresh.lock'); fs.writeFileSync(f, 'x'); fs.utimesSync(f, new Date(0), new Date(0)); lock()(); expect(fs.existsSync(f)).toBe(false); });
  it('will not take records from a disabled source', async () => { const off = db.sources().find((s) => !s.enabled)!; const r = await refresh({ at, candidates: [{ sourceId: off.id, items: [ev()] }] }); expect(r.status).toBe('failed'); });
  it('sets rejected records aside for review', async () => { await refresh({ at, candidates: [{ sourceId: any().id, items: [ev({ community: 'Nowhere' })] }] }); expect(JSON.parse(fs.readFileSync(path.join(tmp, 'quarantine/candidates.json'), 'utf8'))[0].reason).toMatch(/Nowhere/); });
});
describe('collectors', () => {
  const s = { url: 'https://x.ca/', id: 'x' } as Source;
  it('reads times with offsets as Atlantic time', () => { expect(localParts('2027-01-06T01:00:00Z')).toEqual({ day: '2027-01-05', time: '21:00' }); expect(localParts('2027-07-05T19:30:00-03:00')).toEqual({ day: '2027-07-05', time: '19:30' }); expect(localParts('2027-07-05')).toEqual({ day: '2027-07-05' }); });
  it('reads JSON-LD events and throws on pages without any', () => { const c = jsonld(`<script type="application/ld+json">{"@type":"MusicEvent","name":"Gig","startDate":"2027-02-05T20:00:00-04:00","url":"https://x.ca/g","location":{"name":"Hall","address":{"addressLocality":"Truro"}},"offers":{"price":"25","priceCurrency":"CAD"},"eventStatus":"https://schema.org/EventCancelled"}</script>`, s)[0]!; expect(c).toMatchObject({ start: '2027-02-05', startTime: '20:00', community: 'Truro', cancelled: true }); expect(c).not.toHaveProperty('price'); expect(() => jsonld('<html></html>', s)).toThrow(); });
  it('reads calendars: all-day ends, and no guessing at repeats', () => { const e = (x: string) => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:Fair\r\nURL:https://x.ca/f\r\n${x}\r\nEND:VEVENT\r\nEND:VCALENDAR`; expect(ical(e('DTSTART;VALUE=DATE:20270205\r\nDTEND;VALUE=DATE:20270207'), s)[0]).toMatchObject({ start: '2027-02-05', end: '2027-02-06' }); expect(ical(e('DTSTART:20270205T200000\r\nRRULE:FREQ=WEEKLY'), s)).toEqual([]); });
  it('decodes feed text and rejects non-feeds', () => { expect(rss('<rss><channel><item><title>A &amp; B</title><link>https://x.ca/1</link><pubDate>Tue, 22 Dec 2026 15:00:00 GMT</pubDate></item></channel></rss>', s)[0]!.title).toBe('A & B'); expect(() => rss('<html/>', s)).toThrow(); });
  it('leaves out paid content', () => expect(rss('<rss><channel><item><title>A</title><link>https://x.ca/paid-content/a/</link><pubDate>Tue, 22 Dec 2026 15:00:00 GMT</pubDate></item></channel></rss>', s)).toEqual([]));
  it('leaves no image markup in a feed summary', () => {
    const sum = (d: string) => rss(`<rss><channel><item><title>A</title><link>https://x.ca/1</link><pubDate>Tue, 22 Dec 2026 15:00:00 GMT</pubDate><description>${d}</description></item></channel></rss>`, s)[0]!.summary;
    const img = '<figure><img src="https://x.ca/a.jpg" data-image-caption="&lt;p&gt;The &quot;big&quot; list.&lt;/p&gt;&#10;" data-large-file="https://x.ca/b.jpg?fit=1&#038;ssl=1" /></figure>';
    expect(sum(`<![CDATA[${img}<p>A year &amp; a day.</p>]]>`)).toBe('A year & a day.');
    expect(sum('&lt;img alt="a > b" src="x"&gt;&lt;p&gt;A year &amp;amp; a day.&lt;/p&gt;')).toBe('A year & a day.');
  });
});
describe('polite fetching', () => {
  it('follows robots.txt, longest rule first', () => { const t = 'User-agent: *\nDisallow: /private\nAllow: /private/ok\n\nUser-agent: OceanPlaygroundBot\nDisallow: /no'; expect(robotsAllows(t, '/private')).toBe(true); expect(robotsAllows(t, '/no/x')).toBe(false); const u = 'User-agent: *\nDisallow: /private\nAllow: /private/ok'; expect(robotsAllows(u, '/private/x')).toBe(false); expect(robotsAllows(u, '/private/ok')).toBe(true); });
  it('stops after a few tries, and at once on a refusal', async () => { let n = 0; const f = (code: number) => async (u: string) => (u.endsWith('robots.txt') ? new Response('') : (n++, new Response('', { status: code }))); await expect(get('https://a1.ca/x', {}, { fetcher: f(500), delay: 0 })).rejects.toThrow('500'); expect(n).toBe(3); n = 0; await expect(get('https://a2.ca/x', {}, { fetcher: f(403), delay: 0 })).rejects.toThrow('403'); expect(n).toBe(1); });
  it('uses saved validators', async () => { let h: Record<string, string> = {}; const r = await get('https://a3.ca/x', { 'https://a3.ca/x': { etag: '"1"' } }, { delay: 0, fetcher: async (u, i) => { if (u.endsWith('robots.txt')) return new Response(''); h = i.headers as Record<string, string>; return new Response(null, { status: 304 }); } }); expect(r.status).toBe('unchanged'); expect(h['if-none-match']).toBe('"1"'); });
});
describe('stored data and public files', () => {
  it('is valid', () => expect(db.validate(db.load(), g)).toEqual([]));
  it('publishes trimmed files with no source records, and the same version for the same data', () => { const out = path.join(tmp, 'pub'), a = buildIndexes(out), t = fs.readFileSync(path.join(out, 'events.json'), 'utf8'); expect(t).not.toMatch(/sourceId|verifiedAt/); expect(JSON.parse(t).some((e: { archived?: boolean }) => e.archived)).toBe(false); expect(buildIndexes(out).version).toBe(a.version); });
  it('takes no records from Job Bank', () => expect(src('job-bank')?.enabled ?? false).toBe(false));
});
