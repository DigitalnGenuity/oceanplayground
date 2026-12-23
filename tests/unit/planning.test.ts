import { describe, expect, it } from 'vitest';
import { addStop, budget, moveStop, newItinerary, reconcile, snapshot, toIcs, type Itinerary } from '../../src/lib/itinerary.ts';
import { fromQuery, matches, NO_FILTERS, sortItems, toQuery } from '../../src/lib/filters.ts';
import { cleanList, KEY, LEGACY_KEY, migrateLegacy, parseState, Store, empty } from '../../src/lib/store.ts';
import { priceLabel } from '../../src/lib/price.ts';
import { resolveCommunity, km } from '../../src/lib/geo.ts';
import { safeUrl } from '../../src/lib/text.ts';
import type { Geo, Item, Price } from '../../src/lib/types.ts';
import communities from '../../data/registry/communities.json' with { type: 'json' };
import regions from '../../data/registry/regions.json' with { type: 'json' };

const geo = { communities, regions } as Geo;
const item = (id: string, x: Partial<Item> = {}): Item => ({ id, type: 'attraction', kind: 'museum', title: id, slug: id, price: { state: 'unknown' }, ...x });
const pr = (low: number, high: number | undefined, unit: Price['unit'], state: Price['state'] = high ? 'range' : 'fixed'): Price => ({ state, low, high, unit, currency: 'CAD', basis: 'published' });
const trip = (items: Item[], x: Partial<Itinerary> = {}) => items.reduce((l, i) => addStop(l, i).list, { ...newItinerary('T'), people: 2, rooms: 1, nights: 1, ...x });

describe('trip budget', () => {
  it('gives the CA$250 to 360 example for two people and one night', () => {
    const b = budget(trip([item('a', { price: pr(15, 20, 'adult') }), item('d', { type: 'dining', price: pr(20, 35, 'meal') }), item('s', { type: 'stay', price: pr(180, 250, 'room-night') })]));
    expect([b.low, b.high]).toEqual([250, 360]); expect(b.complete).toBe(true);
  });
  it('multiplies by people, meals, rooms and nights', () => {
    const l = trip([item('d', { type: 'dining', price: pr(20, undefined, 'meal') }), item('s', { type: 'stay', price: pr(100, undefined, 'room-night') })], { people: 3, rooms: 2, nights: 2 });
    l.stops[0]!.qty = 2; const b = budget(l); expect(b.by.get('dining')!.low).toBe(120); expect(b.by.get('lodging')!.low).toBe(400);
  });
  it('counts unknown prices apart and never as zero', () => { const b = budget(trip([item('a'), item('b', { price: pr(10, undefined, 'adult') })])); expect(b.unknown).toBe(1); expect(b.low).toBe(20); expect(b.complete).toBe(false); });
  it('charges a vehicle or group price once', () => expect(budget(trip([item('a', { price: pr(9, undefined, 'vehicle') })], { people: 4 })).low).toBe(9));
  it('marks "from" prices as open ended and free as zero', () => { const b = budget(trip([item('a', { price: pr(30, undefined, 'adult', 'starting') }), item('b', { price: { state: 'free' } })])); expect(b.openEnded).toBe(true); expect(b.low).toBe(60); expect(b.unknown).toBe(0); });
  it('uses the visitor’s own total and extras', () => { const l = trip([item('a')]); l.stops[0]!.override = 42; l.extras.push({ id: 'x', label: 'Gas', category: 'transport', amount: 60 }); const b = budget(l); expect(b.low).toBe(102); expect(b.unknown).toBe(0); expect(b.estimated).toBe(true); });
});
describe('stops', () => {
  it('refuses duplicates, ended and cancelled events', () => {
    const l = trip([item('a')]); expect(addStop(l, item('a')).reason).toBe('duplicate');
    expect(addStop(l, item('e', { type: 'event', start: '2026-01-01', archived: true })).reason).toBe('over'); expect(addStop(l, item('e', { type: 'event', start: '2027-01-01', lifecycle: 'cancelled' })).reason).toBe('cancelled');
  });
  it('moves within bounds', () => { const l = trip([item('a'), item('b'), item('c')]), ids = (x: Itinerary) => x.stops.map((s) => s.itemId).join(''); expect(ids(moveStop(l, l.stops[2]!.key, -2))).toBe('cab'); expect(moveStop(l, l.stops[0]!.key, -1)).toBe(l); });
  it('compares the saved copy with what is live', () => {
    const e = item('e', { type: 'event', start: '2027-01-01', end: '2027-01-01' }), s = snapshot(e);
    expect(reconcile(s, e)).toBe('ok'); expect(reconcile(s, undefined)).toBe('missing'); expect(reconcile(s, { ...e, lifecycle: 'cancelled' })).toBe('cancelled'); expect(reconcile(s, { ...e, start: '2027-01-08', end: '2027-01-08', lifecycle: 'rescheduled' })).toBe('rescheduled'); expect(reconcile(s, { ...e, archived: true })).toBe('over');
  });
  it('writes a calendar file in UTC, escaped and folded', () => {
    const s = snapshot(item('e', { type: 'event', title: 'Fish, chips; and a very long title that keeps going until the line has to be folded somewhere', start: '2026-12-27', startTime: '19:00' })), f = toIcs('T', [{ id: 'e', s }]);
    expect(f).toContain('DTSTART:20261227T230000Z'); expect(f).toContain('Fish\\, chips\\;'); expect(f.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });
});
describe('filters', () => {
  const now = new Date('2026-12-23T16:00:00Z'), m = (i: Item, f: object) => matches(i, { ...NO_FILTERS, ...f }, () => 'Chéticamp Cape Breton', now);
  it('hides ended events unless asked', () => { const e = item('e', { type: 'event', start: '2026-12-01', end: '2026-12-01', archived: true }); expect(m(e, {})).toBe(false); expect(m(e, { archived: true })).toBe(true); expect(m(e, { archived: true, when: 'custom', from: '2026-11-01', to: '2026-11-30' })).toBe(false); });
  it('keeps unknown prices out of Free but in Paid unless hidden', () => { const u = item('u'); expect(m(u, { cost: 'free' })).toBe(false); expect(m(u, { max: 10 })).toBe(true); expect(m(u, { hideUnknown: true })).toBe(false); expect(m(item('f', { price: { state: 'free' } }), { cost: 'free' })).toBe(true); });
  it('finds accented names without accents', () => expect(m(item('x'), { q: 'cheticamp' })).toBe(true));
  it('matches a multi-day event on any of its days', () => expect(m(item('e', { type: 'event', start: '2026-12-01', end: '2026-12-30' }), { when: 'today' })).toBe(true));
  it('takes two far-apart communities and a region together', () => { const f = { communities: ['yarmouth', 'sydney'], regions: ['halifax'] }; expect(m(item('a', { communityId: 'sydney', regionId: 'cape-breton' }), f)).toBe(true); expect(m(item('a', { communityId: 'dartmouth', regionId: 'halifax' }), f)).toBe(true); expect(m(item('a', { communityId: 'truro', regionId: 'central' }), f)).toBe(false); });
  it('lets one type’s interest leave other types alone', () => { const f = { types: ['event', 'attraction'], kinds: ['music'] }; expect(m(item('a'), f)).toBe(true); expect(m(item('e', { type: 'event', kind: 'arts', start: '2026-12-25' }), f)).toBe(false); });
  it('leaves items without a position out of a distance search', () => { const near = { lat: 44.6, lon: -63.6, km: 10, label: 'x' }; expect(m(item('a'), { near })).toBe(false); expect(m(item('a', { lat: 44.61, lon: -63.6 }), { near })).toBe(true); });
  it('round-trips through the address and ignores junk', () => { const f = fromQuery('regions=halifax&when=weekend&cost=free&q=jazz&near=44.6,-63.5,25,Halifax'); expect(fromQuery(toQuery(f))).toEqual(f); const bad = fromQuery('when=never&regions=<script>&max=-4&near=a,b,c&types=nope'); expect(bad).toEqual(NO_FILTERS); });
  it('sorts by date then name, always the same way', () => { const l = [item('b', { type: 'event', start: '2026-12-25' }), item('a', { type: 'event', start: '2026-12-25' }), item('c', { type: 'event', start: '2026-12-24' })]; expect(sortItems(l, { sort: 'date', archived: false }, '2026-12-23').map((i) => i.id)).toEqual(['c', 'a', 'b']); });
});
describe('price labels', () => {
  it('covers every state', () => { expect(priceLabel({ state: 'unknown' })).toBe('Price unknown'); expect(priceLabel(pr(15, 20, 'adult'))).toBe('CA$15–20/adult'); expect(priceLabel(pr(180, undefined, 'room-night', 'starting'))).toBe('From CA$180/room/night'); expect(priceLabel({ ...pr(20, 35, 'meal'), basis: 'estimated' })).toBe('Est. CA$20–35/person'); expect(priceLabel({ state: 'donation' })).toBe('By donation'); });
});
describe('saved data', () => {
  const mem = (o: Record<string, string> = {}) => ({ o, read: (k: string) => o[k] ?? null, write: (k: string, v: string) => { o[k] = v; } });
  const old = JSON.stringify({ places: ['Falmouth', 'Halifax', 'Atlantis'], saved: ['e1', 'gone'] }), find = (id: string) => (id === 'e1' ? item('e1', { type: 'event', start: '2027-01-01' }) : undefined);
  it('brings old picks across once, and only once', () => {
    const a = migrateLegacy({ ...empty(), communities: ['truro'] }, old, geo, find);
    expect(a.communities).toEqual(expect.arrayContaining(['truro', 'falmouth', 'halifax'])); expect(a.favourites.map((f) => f.id)).toEqual(['e1', 'gone']); expect(a.migrated!.unmatchedPlaces).toEqual(['Atlantis']); expect(a.favourites[1]!.unmatched).toBe(true);
    expect(migrateLegacy(a, old, geo, find)).toBe(a); const b = parseState(JSON.stringify(a)); expect(migrateLegacy(b, old, geo, find).favourites).toHaveLength(2);
  });
  it('survives damaged old or new data', () => { expect(migrateLegacy(empty(), '{broken', geo, find).communities).toEqual([]); expect(parseState('[]').lists).toEqual([]); expect(parseState('{"lists":[{"name":1},null],"communities":"x"}').lists).toEqual([]); });
  it('never touches the old key', () => { const m = mem({ [LEGACY_KEY]: old }), s = new Store(m); s.toggle('communities', 'truro'); expect(m.o[LEGACY_KEY]).toBe(old); expect(JSON.parse(m.o[KEY]!).communities).toEqual(['truro']); });
  it('keeps changes made in another tab', () => { const m = mem(), a = new Store(m), b = new Store(m); a.toggle('communities', 'truro'); b.toggle('communities', 'halifax'); expect(JSON.parse(m.o[KEY]!).communities).toEqual(['truro', 'halifax']); });
  it('reports a full or blocked store and keeps working', () => { const s = new Store({ read: () => null, write: () => { throw new Error('quota'); } }); s.toggle('communities', 'truro'); expect(s.failed).toBe(true); s.toggle('communities', 'halifax'); expect(s.get().communities).toEqual(['truro', 'halifax']); });
  it('cleans imported itineraries', () => {
    const l = cleanList({ name: 'x'.repeat(200), people: -4, stops: [{ itemId: 'a', snapshot: { type: 'attraction', title: 'T', url: 'javascript:alert(1)', price: { state: 'fixed', low: 'x' } }, override: 'free' }, { itemId: 'b' }], extras: [{ label: 'Gas', amount: 1e12, category: 'zzz' }] })!;
    expect(l.name).toHaveLength(80); expect(l.people).toBe(1); expect(l.stops).toHaveLength(1); expect(l.stops[0]!.snapshot.url).toBeUndefined(); expect(l.extras[0]).toMatchObject({ category: 'other', amount: 1e6 }); expect(cleanList(null)).toBeUndefined();
  });
});
describe('places and links', () => {
  it('resolves exact names only', () => { expect(resolveCommunity('Falmouth, NS', geo)?.id).toBe('falmouth'); expect(resolveCommunity('Hammonds Plains', geo)?.id).toBe('hammonds-plains'); expect(resolveCommunity('Falmo', geo)).toBeUndefined(); });
  it('has a unique slug and one region for every community', () => { expect(new Set(communities.map((c) => c.slug)).size).toBe(communities.length); const r = new Set(regions.map((x) => x.id)); expect(communities.every((c) => r.has(c.regionId))).toBe(true); });
  it('measures Halifax to Sydney at about 300 km', () => { const f = (id: string) => communities.find((c) => c.id === id) as { lat: number; lon: number }; expect(km(f('halifax'), f('sydney'))).toBeGreaterThan(280); expect(km(f('halifax'), f('sydney'))).toBeLessThan(330); });
  it('drops anything that is not a web link', () => { for (const u of ['javascript:alert(1)', 'data:text/html,x', '/x', 'https://a@b.ca/', 'https://x.ca/"onx', 'ftp://x.ca']) expect(safeUrl(u)).toBeUndefined(); expect(safeUrl('https://x.ca/a?b=1')).toBe('https://x.ca/a?b=1'); });
});
