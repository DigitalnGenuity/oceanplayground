/** All dates are Atlantic calendar dates (YYYY-MM-DD). They are never parsed as UTC instants for display. */
export const TZ = 'America/Halifax';
export type Day = string;

const parts = (at: Date) => {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(at)) p[x.type] = x.value;
  return p;
};
export const today = (at = new Date()): Day => { const p = parts(at); return `${p.year}-${p.month}-${p.day}`; };
export const nowTime = (at = new Date()): string => { const p = parts(at); return `${p.hour}:${p.minute}`; };

// Calendar arithmetic runs in UTC so no visitor time zone or clock change can shift a day.
const utc = (d: Day) => { const [y, m, n] = d.split('-').map(Number); return new Date(Date.UTC(y!, m! - 1, n!)); };
export const isDay = (d: unknown): d is Day =>
  typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && utc(d).toISOString().slice(0, 10) === d;
export const addDays = (d: Day, n: number): Day => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const weekday = (d: Day) => utc(d).getUTCDay();
export const daysBetween = (a: Day, b: Day) => Math.round((utc(b).getTime() - utc(a).getTime()) / 864e5);

const fmt = (o: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('en-CA', { ...o, timeZone: 'UTC' });
  return (d: Day) => f.format(utc(d)).replace(/\./g, '');
};
export const fmtShort = fmt({ month: 'short', day: 'numeric' });
export const fmtDay = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
export const fmtLong = fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
export const fmtMonth = fmt({ month: 'long', year: 'numeric' });

export const fmtTime = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h! % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h! < 12 ? 'am' : 'pm'}`;
};

export interface When { start?: string; end?: string; startTime?: string; endTime?: string }

export function fmtWhen(e: When, now: Day = today()): string {
  if (!e.start) return '';
  const yr = (d: Day) => (d.slice(0, 4) === now.slice(0, 4) ? '' : `, ${d.slice(0, 4)}`);
  const end = e.end ?? e.start;
  const time = e.startTime ? `, ${fmtTime(e.startTime)}${e.endTime ? ` to ${fmtTime(e.endTime)}` : ''}` : '';
  if (end === e.start) return `${fmtDay(e.start)}${yr(e.start)}${time}`;
  if (e.start <= now && end >= now) return `Until ${fmtDay(end)}${yr(end)}${time}`;
  return `${fmtShort(e.start)}${yr(e.start) === yr(end) ? '' : yr(e.start)} to ${fmtShort(end)}${yr(end)}${time}`;
}

/**
 * An event is over after its stated end time, or after its last calendar day when no
 * end time is known. A start time alone never ends an event early.
 */
export function isOver(e: When, at = new Date()): boolean {
  const end = e.end ?? e.start;
  if (!end) return false;
  const d = today(at);
  if (end !== d) {
    // A late show that ends after midnight is stored with the next day's date.
    return end < d;
  }
  return !!e.endTime && (end !== e.start || !e.startTime || e.endTime > e.startTime) && e.endTime <= nowTime(at);
}

/** UTC instant for an Atlantic wall-clock time, including daylight saving. */
export function toUtc(d: Day, time = '00:00'): Date {
  const [h, m] = time.split(':').map(Number);
  const wall = utc(d).getTime() + (h! * 60 + m!) * 6e4;
  const offset = (t: number) => {
    const p = parts(new Date(t));
    return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!) - Math.floor(t / 6e4) * 6e4;
  };
  let t = wall - offset(wall);
  t = wall - offset(t);
  return new Date(t);
}

export type RangeKey = 'today' | 'weekend' | '7' | '30' | 'all' | 'custom';
export const RANGES: [RangeKey, string][] = [
  ['today', 'Today'], ['weekend', 'This weekend'], ['7', 'Next 7 days'], ['30', 'Next 30 days'], ['all', 'All upcoming'],
];
export function rangeFor(k: RangeKey, now: Day = today()): { from?: Day; to?: Day } {
  if (k === 'today') return { from: now, to: now };
  if (k === '7') return { from: now, to: addDays(now, 6) };
  if (k === '30') return { from: now, to: addDays(now, 29) };
  if (k === 'weekend') {
    // Friday through Sunday. On a Saturday or Sunday, what is left of this weekend.
    const w = weekday(now);
    const from = w === 0 || w === 6 ? now : addDays(now, 5 - w);
    return { from, to: addDays(from, (7 - weekday(from)) % 7) };
  }
  return k === 'all' ? { from: now } : {};
}

export function ago(d: Day, now: Day = today()): string {
  const n = daysBetween(d, now);
  return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? `${n} days ago` : fmtShort(d);
}
