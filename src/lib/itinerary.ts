import type { Item, ItemType, Price } from './types.ts';
import { toUtc, addDays } from './dates.ts';

export interface Snapshot {
  type: ItemType; kind: string; title: string; slug: string; start?: string; end?: string; startTime?: string; endTime?: string;
  communityId?: string; venue?: string; lat?: number; lon?: number; price: Price; url?: string;
}
export interface Stop {
  key: string; itemId: string; snapshot: Snapshot; day?: string; time?: string; note?: string;
  /** Meals for dining, nights for stays, tickets per person for everything else. */
  qty?: number;
  /** Visitor's own total for this stop. The sourced price is kept beside it. */
  override?: number;
}
export type ExtraCategory = 'transport' | 'food' | 'lodging' | 'other';
export interface Extra { id: string; label: string; category: ExtraCategory; amount: number }
export interface Itinerary {
  id: string; name: string; createdAt: string; updatedAt: string; people: number; rooms: number; nights: number;
  target?: number; stops: Stop[]; extras: Extra[];
}
export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const snapshot = (i: Item): Snapshot => ({
  type: i.type, kind: i.kind, title: i.title, slug: i.slug, start: i.start, end: i.end, startTime: i.startTime, endTime: i.endTime,
  communityId: i.communityId, venue: i.venue, lat: i.lat, lon: i.lon, price: i.price, url: i.url,
});
export const newItinerary = (name: string, now = new Date().toISOString()): Itinerary => ({
  id: uid(), name: name.trim().slice(0, 80) || 'Untitled trip', createdAt: now, updatedAt: now, people: 2, rooms: 1, nights: 1, stops: [], extras: [],
});

export type AddResult = { list: Itinerary; added: boolean; reason?: 'duplicate' | 'over' | 'cancelled' };
export function addStop(list: Itinerary, item: Item): AddResult {
  if (item.archived) return { list, added: false, reason: 'over' };
  if (item.lifecycle === 'cancelled') return { list, added: false, reason: 'cancelled' };
  if (list.stops.some((s) => s.itemId === item.id)) return { list, added: false, reason: 'duplicate' };
  const day = item.type === 'event' && item.start && item.start === (item.end ?? item.start) ? item.start : undefined;
  return { list: { ...list, stops: [...list.stops, { key: uid(), itemId: item.id, snapshot: snapshot(item), day }] }, added: true };
}
export function moveStop(list: Itinerary, key: string, delta: number): Itinerary {
  const i = list.stops.findIndex((s) => s.key === key), j = i + delta;
  if (i < 0 || j < 0 || j >= list.stops.length) return list;
  const stops = [...list.stops];
  stops.splice(j, 0, stops.splice(i, 1)[0]!);
  return { ...list, stops };
}

export type BudgetCategory = 'admissions' | 'dining' | 'lodging' | 'transport' | 'other';
export const BUDGET_LABEL: Record<BudgetCategory, string> = {
  admissions: 'Events and admissions', dining: 'Dining', lodging: 'Places to stay', transport: 'Transport', other: 'Other',
};
export interface StopCost { low: number; high: number; known: boolean; estimated: boolean; yours: boolean; openEnded: boolean; how: string }
const clamp = (x: number | undefined, d: number) => (Number.isFinite(x) && x! >= 0 ? x! : d);

export function stopCost(s: Stop, l: Pick<Itinerary, 'people' | 'rooms' | 'nights'>): StopCost {
  const base = { low: 0, high: 0, known: true, estimated: false, yours: false, openEnded: false, how: '' };
  if (s.override != null) return { ...base, low: s.override, high: s.override, yours: true, estimated: true, how: 'Your estimate' };
  const p = s.snapshot.price;
  if (p.state === 'free') return { ...base, how: 'Free' };
  if (p.low == null || !['fixed', 'range', 'starting'].includes(p.state)) return { ...base, known: false, how: 'Price unknown' };
  const night = p.unit === 'room-night' || p.unit === 'site-night';
  const qty = clamp(s.qty, night ? l.nights : 1);
  const each = night ? l.rooms : p.unit === 'group' || p.unit === 'vehicle' ? 1 : l.people;
  const who = night ? `${l.rooms} ${p.unit === 'site-night' ? 'site' : 'room'}${l.rooms === 1 ? '' : 's'} × ${qty} night${qty === 1 ? '' : 's'}`
    : p.unit === 'group' || p.unit === 'vehicle' ? `${qty} per ${p.unit}` : `${l.people} ${l.people === 1 ? 'person' : 'people'}${qty === 1 ? '' : ` × ${qty}`}`;
  return { ...base, low: p.low * qty * each, high: (p.high ?? p.low) * qty * each, estimated: p.basis === 'estimated', openEnded: p.state === 'starting', how: who };
}
export function budget(l: Itinerary) {
  const by = new Map<BudgetCategory, { low: number; high: number }>();
  const add = (c: BudgetCategory, low: number, high: number) => { const x = by.get(c) ?? { low: 0, high: 0 }; by.set(c, { low: x.low + low, high: x.high + high }); };
  let unknown = 0, estimated = false, openEnded = false;
  for (const s of l.stops) {
    const c = stopCost(s, l);
    if (!c.known) { unknown++; continue; }
    estimated ||= c.estimated; openEnded ||= c.openEnded;
    add(s.snapshot.type === 'dining' ? 'dining' : s.snapshot.type === 'stay' ? 'lodging' : 'admissions', c.low, c.high);
  }
  for (const e of l.extras) { add(e.category === 'food' ? 'dining' : e.category, e.amount, e.amount); estimated = true; }
  let low = 0, high = 0;
  for (const v of by.values()) { low += v.low; high += v.high; }
  return { low, high, by, unknown, estimated, openEnded, complete: unknown === 0 && !openEnded };
}

export type StopStatus = 'ok' | 'over' | 'cancelled' | 'rescheduled' | 'changed' | 'missing';
/** Compares what was saved with what is published now. The saved copy is never deleted. */
export function reconcile(saved: Snapshot, live: Item | undefined): StopStatus {
  if (!live) return 'missing';
  if (live.lifecycle === 'cancelled') return 'cancelled';
  if (live.archived) return 'over';
  if (live.start !== saved.start || live.end !== saved.end || (saved.startTime && live.startTime !== saved.startTime)) return live.lifecycle === 'rescheduled' ? 'rescheduled' : 'changed';
  return 'ok';
}

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsUtc = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const fold = (l: string) => { let out = '', w = 0; for (const ch of l) { const b = new TextEncoder().encode(ch).length; if (w + b > 74) { out += '\r\n '; w = 1; } out += ch; w += b; } return out; };
export function toIcs(name: string, stops: { id: string; s: Snapshot; day?: string; time?: string; place?: string }[], stamp = new Date()): string {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ocean Playground//oceanplayground.ca//EN', `X-WR-CALNAME:${icsText(name)}`];
  for (const { id, s, day, time, place } of stops) {
    const from = day ?? s.start;
    if (!from) continue;
    L.push('BEGIN:VEVENT', `UID:${id}-${from}@oceanplayground.ca`, `DTSTAMP:${icsUtc(stamp)}`);
    const t = time ?? (day && day !== s.start ? undefined : s.startTime);
    if (t) {
      L.push(`DTSTART:${icsUtc(toUtc(from, t))}`);
      if (!time && s.endTime && (s.end ?? s.start) === s.start && s.endTime > t) L.push(`DTEND:${icsUtc(toUtc(from, s.endTime))}`);
    } else L.push(`DTSTART;VALUE=DATE:${from.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${addDays(day ? from : s.end ?? from, 1).replace(/-/g, '')}`);
    L.push(`SUMMARY:${icsText(s.title)}`);
    const where = [s.venue, place].filter(Boolean).join(', ');
    if (where) L.push(`LOCATION:${icsText(where)}`);
    if (s.url) L.push(`URL:${s.url}`);
    L.push('END:VEVENT');
  }
  return [...L, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
