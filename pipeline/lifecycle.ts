import type { Data } from './db.ts';
import { addDays, isOver, today } from '../src/lib/dates.ts';

export const WINDOW = { newsDays: 45, jobDays: 45 };

/** Moves ended events to the archive. Runs on every cycle, even when every source failed. */
export function archive(d: Data, at = new Date()) {
  const now = today(at);
  const over = d.events.filter((e) => isOver(e, at));
  for (const e of over) {
    e.status = 'archived'; e.archivedAt = now; e.archiveCause = e.lifecycle === 'cancelled' ? 'cancelled' : 'ended';
    if (e.lifecycle !== 'cancelled') e.lifecycle = 'ended';
  }
  d.events = d.events.filter((e) => e.status === 'active');
  d.archive.push(...over);
  return over.length;
}
export const activeJobs = (d: Data, now = today()) => d.jobs.filter((j) => (j.closes ? j.closes >= now : j.posted >= addDays(now, -WINDOW.jobDays)));
export const recentNews = (d: Data, now = today()) => d.news.filter((n) => n.date >= addDays(now, -WINDOW.newsDays));

/** Refuses a publish when a kind of content collapses, which nearly always means a broken source and not a quiet week. */
export function guard(before: Data, after: Data, now = today()): string[] {
  const out: string[] = [];
  const check = (k: string, a: number, b: number, floor: number) => { if (a >= floor && b < a * .6) out.push(`${k} fell from ${a} to ${b}`); };
  // Ended events leave the active list for good reason, so compare against those that should still be there.
  check('events', before.events.filter((e) => e.end >= now).length, after.events.length, 20);
  check('news records', before.news.length, after.news.length, 20);
  check('job records', before.jobs.length, after.jobs.length, 20);
  check('places', before.places.length, after.places.length, 100);
  if (after.archive.length < before.archive.length - 5) out.push(`archive shrank from ${before.archive.length} to ${after.archive.length}`);
  return out;
}
