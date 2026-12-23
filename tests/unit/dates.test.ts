import { describe, expect, it } from 'vitest';
import { addDays, fmtWhen, isDay, isOver, rangeFor, toUtc, today } from '../../src/lib/dates.ts';

describe('Atlantic dates', () => {
  it('turns the day over at Halifax midnight, in winter and summer', () => {
    expect(today(new Date('2026-12-24T03:59:00Z'))).toBe('2026-12-23');
    expect(today(new Date('2026-12-24T04:00:00Z'))).toBe('2026-12-24');
    expect(today(new Date('2026-07-01T02:59:00Z'))).toBe('2026-06-30');
    expect(today(new Date('2026-07-01T03:00:00Z'))).toBe('2026-07-01');
  });
  it('converts wall-clock times on both sides of a clock change', () => {
    expect(toUtc('2027-03-14', '01:30').toISOString()).toBe('2027-03-14T05:30:00.000Z');
    expect(toUtc('2027-03-14', '12:00').toISOString()).toBe('2027-03-14T15:00:00.000Z');
    expect(toUtc('2026-11-01', '12:00').toISOString()).toBe('2026-11-01T16:00:00.000Z');
  });
  it('does calendar arithmetic across clock changes, months and leap days', () => {
    expect(addDays('2027-03-13', 1)).toBe('2027-03-14'); expect(addDays('2027-03-14', 1)).toBe('2027-03-15'); expect(addDays('2028-02-28', 1)).toBe('2028-02-29'); expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('rejects impossible dates', () => { expect(isDay('2026-02-30')).toBe(false); expect(isDay('2026-2-3')).toBe(false); expect(isDay('2026-02-28')).toBe(true); });
  it('shows a plain date the same everywhere', () => { expect(fmtWhen({ start: '2026-12-27' }, '2026-12-23')).toMatch(/Dec 27/); });
});
describe('when an event is over', () => {
  const at = (s: string) => new Date(s);
  it('keeps an event with no end time until the day ends', () => {
    expect(isOver({ start: '2026-12-23', startTime: '19:00' }, at('2026-12-24T03:30:00Z'))).toBe(false);
    expect(isOver({ start: '2026-12-23', startTime: '19:00' }, at('2026-12-24T04:01:00Z'))).toBe(true);
  });
  it('uses a stated end time', () => {
    const e = { start: '2026-12-23', startTime: '10:00', endTime: '14:00' };
    expect(isOver(e, at('2026-12-23T17:59:00Z'))).toBe(false); expect(isOver(e, at('2026-12-23T18:00:00Z'))).toBe(true);
  });
  it('keeps a multi-day event through its last day', () => {
    const e = { start: '2026-12-20', end: '2026-12-23' };
    expect(isOver(e, at('2026-12-23T23:00:00Z'))).toBe(false); expect(isOver(e, at('2026-12-24T05:00:00Z'))).toBe(true);
  });
});
describe('this weekend', () => {
  it('covers the coming weekend, and today when it already is the weekend', () => {
    const r = rangeFor('weekend', '2026-12-23'); expect(r.from! <= '2026-12-26' && r.from! >= '2026-12-25').toBe(true); expect(r.to).toBe('2026-12-27');
    expect(rangeFor('weekend', '2026-12-27')).toMatchObject({ from: '2026-12-27', to: '2026-12-27' });
  });
});
