import type { Price, PriceUnit } from './types.ts';

const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(2));
const UNIT: Record<PriceUnit, string> = {
  adult: '/adult', child: '/child', person: '/person', ticket: '/ticket', meal: '/person', 'room-night': '/room/night', 'site-night': '/site/night', group: '/group', vehicle: '/vehicle',
};
export function money(low: number, high = low, currency = 'CAD') {
  const s = currency === 'CAD' ? 'CA$' : `${currency} `;
  return low === high ? `${s}${n(low)}` : `${s}${n(low)}–${n(high)}`;
}
export function priceLabel(p: Price): string {
  const u = p.unit ? UNIT[p.unit] : '';
  const est = p.basis === 'estimated' ? 'Est. ' : '';
  switch (p.state) {
    case 'free': return 'Free';
    case 'donation': return 'By donation';
    case 'variable': return 'Price varies';
    case 'fixed': return `${est}${money(p.low!, p.low, p.currency)}${u}`;
    case 'range': return p.low === 0 ? `${est}Free to ${money(p.high!, p.high, p.currency)}${u}` : `${est}${money(p.low!, p.high, p.currency)}${u}`;
    case 'starting': return `${est}From ${money(p.low!, p.low, p.currency)}${u}`;
    default: return 'Price unknown';
  }
}
/** Per-person and per-night prices are never compared with each other. */
export const priceClass = (p: Price): 'person' | 'night' | 'other' | undefined =>
  p.state === 'free' ? 'person' : p.low == null || !p.unit ? undefined
    : p.unit === 'room-night' || p.unit === 'site-night' ? 'night' : p.unit === 'group' || p.unit === 'vehicle' ? 'other' : 'person';
export const lowPrice = (p: Price) => (p.state === 'free' ? 0 : p.low);
