import type { Item, ItemType, Price } from './types.ts';
import { toUtc, addDays } from './dates.ts';

export interface Snapshot {
  type: ItemType; kind: string; title: string; slug: string; start?: string; end?: string; startTime?: string; endTime?: string;
  communityId?: string; venue?: string; lat?: number; lon?: number; price: Price; url?: string;
}
export interface Stop {
  key: string; itemId: string; snapshot: Snapshot; day?: string; time?: string; note?: string;
}
export interface Itinerary {
  id: string; name: string; createdAt: string; updatedAt: string; stops: Stop[];
}
export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
export const snapshot = (i: Item): Snapshot => ({
  type: i.type, kind: i.kind, title: i.title, slug: i.slug, start: i.start, end: i.end, startTime: i.startTime, endTime: i.endTime,
  communityId: i.communityId, venue: i.venue, lat: i.lat, lon: i.lon, price: i.price, url: i.url,
});
export const newItinerary = (name: string, now = new Date().toISOString()): Itinerary => ({
  id: uid(), name: name.trim().slice(0, 80) || 'Untitled trip', createdAt: now, updatedAt: now, stops: [],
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
