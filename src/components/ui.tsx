import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Item, Price } from '../lib/types.ts';
import assets from '../../data/registry/assets.json';
import { community, store, toast, useStore, type ToastMsg } from '../lib/client.ts';
import { priceLabel } from '../lib/price.ts';
import { addStop, newItinerary, type Itinerary } from '../lib/itinerary.ts';

const PATHS = {
  heart: 'M12 20.5S4 15.6 4 9.6A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 8 2.3c0 6-8 10.9-8 10.9z', plus: 'M12 5v14M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5', pin: 'M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  close: 'M6 6l12 12M18 6L6 18', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16.5 16.5L21 21', out: 'M8 16L17 7M9 7h8v8', map: 'M9 4L3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4zM9 4v13.5M15 6.5V20', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', drag: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01', sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 3v2M12 19v2M3 12h2M19 12h2M6 6l1 1M17 17l1 1M18 6l-1 1M7 17l-1 1', menu: 'M4 7h16M4 12h16M4 17h16', route: 'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM16 6h-5a3 3 0 0 0 0 6h2a3 3 0 0 1 0 6H8', trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12', filter: 'M4 7h16M7 12h10M10 17h4',
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name, fill }: { name: IconName; fill?: boolean }) => (
  <svg class="icon" viewBox="0 0 24 24" width="20" height="20" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" stroke-width={name === 'drag' ? 2.6 : 1.7} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

const A = new Map(assets.map((a) => [a.id, a]));
export function Photo({ id, sizes = '(max-width: 700px) 100vw, 33vw', eager, wide }: { id: string; sizes?: string; eager?: boolean; wide?: boolean }) {
  const a = A.get(id);
  return a ? <img class={wide ? 'photo photo-wide' : 'photo'} src={`/photos/${id}-480.webp`} srcset={`/photos/${id}-480.webp 480w, /photos/${id}-960.webp 960w`} sizes={sizes} width="960" height="640" alt={a.alt} loading={eager ? 'eager' : 'lazy'} fetchpriority={eager ? 'high' : undefined} decoding="async" /> : null;
}
/** Lists leave an unknown price blank. A listing's own page says so (`always`). */
export const PriceTag = ({ price, always }: { price: Price; always?: boolean }) => (price.state === 'unknown' && !always ? null : <span class={`price price-${price.state}`}>{priceLabel(price)}</span>);

export function SaveButton({ item, label }: { item: Item; label?: boolean }) {
  const on = useStore().favourites.some((f) => f.id === item.id);
  return (
    <button type="button" class={label ? 'btn' : 'icon-btn'} aria-pressed={on} title={on ? 'Remove from favourites' : 'Save to favourites'} onClick={() => { store().toggleFavourite(item); if (store().failed) toast({ text: 'Your browser blocked saving. This will be lost when you close the tab.' }); }}>
      <Icon name="heart" fill={on} />{label ? <span>{on ? 'Saved' : 'Save'}</span> : <span class="sr">{on ? 'Saved' : 'Save'} {item.title}</span>}
    </button>
  );
}
const why = { duplicate: 'is already in', over: 'has ended, so it can’t be added to', cancelled: 'was cancelled, so it can’t be added to' } as const;
function addTo(list: Itinerary, item: Item) {
  const r = addStop(list, item);
  if (r.added) store().putList(r.list);
  toast({ text: r.added ? `Added to ${list.name}` : `${item.title} ${why[r.reason!]} ${list.name}`, href: `/itinerary/?id=${list.id}`, link: 'Open', undo: r.added ? () => store().editList(list.id, (l) => ({ ...l, stops: l.stops.filter((s) => s.itemId !== item.id) })) : undefined });
}
export function AddButton({ item, label }: { item: Item; label?: boolean }) {
  const s = useStore(), [open, setOpen] = useState(false), [name, setName] = useState('');
  if (item.archived || item.lifecycle === 'cancelled') return null;
  const n = s.lists.filter((l) => l.stops.some((x) => x.itemId === item.id)).length;
  const click = () => { if (s.lists.length > 1) setOpen(true); else addTo(s.lists[0] ?? newItinerary('My trip'), item); };
  const sorted = [...s.lists].sort((a, b) => Number(b.id === s.lastList) - Number(a.id === s.lastList));
  return (
    <>
      <button type="button" class={label ? 'btn btn-primary' : 'icon-btn'} title={n ? 'In an itinerary. Add to another' : 'Add to itinerary'} onClick={click}>
        <Icon name={n ? 'check' : 'plus'} />{label ? <span>{n ? 'In itinerary' : 'Add to itinerary'}</span> : <span class="sr">Add {item.title} to an itinerary{n ? ' (already in one)' : ''}</span>}
      </button>
      {open && (
        <Dialog title="Add to which itinerary?" onClose={() => setOpen(false)}>
          <ul class="pick">
            {sorted.map((l) => <li key={l.id}><button type="button" onClick={() => { addTo(l, item); setOpen(false); }}><span>{l.name}</span><small>{l.stops.some((x) => x.itemId === item.id) ? 'Already added' : `${l.stops.length} ${l.stops.length === 1 ? 'stop' : 'stops'}`}</small></button></li>)}
          </ul>
          <form class="inline-form" onSubmit={(e) => { e.preventDefault(); addTo(newItinerary(name || 'New trip'), item); setOpen(false); }}>
            <label>New itinerary<input value={name} maxLength={80} onInput={(e) => setName(e.currentTarget.value)} placeholder="South Shore weekend" /></label><button class="btn">Create and add</button>
          </form>
        </Dialog>
      )}
    </>
  );
}
export function MapLink({ item }: { item: Item }) {
  if (item.lat == null) return null;
  return <a class="icon-btn" href={`/map/?item=${encodeURIComponent(item.id)}`} title={item.approx ? `On the map (approximate: ${community(item.communityId)?.name})` : 'On the map'} data-map={item.id}><Icon name="pin" /><span class="sr">Show {item.title} on the map{item.approx ? ', approximate location' : ''}</span></a>;
}
export function ItemActions({ item }: { item: Item }) { return <div class="actions-wide"><AddButton item={item} label /><SaveButton item={item} label /></div>; }

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  // showModal traps focus, closes on Escape and gives focus back to the button that opened it.
  useEffect(() => { const d = ref.current!, from = document.activeElement as HTMLElement | null; d.showModal(); return () => { if (d.open) d.close(); from?.focus?.(); }; }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}>
      <div class="dialog-in"><div class="dialog-head"><h2>{title}</h2><button type="button" class="icon-btn" onClick={onClose}><Icon name="close" /><span class="sr">Close</span></button></div>{children}</div>
    </dialog>
  );
}
export function Toaster() {
  const [t, set] = useState<ToastMsg | null>(null);
  useEffect(() => {
    let h: ReturnType<typeof setTimeout>;
    const f = (e: Event) => { clearTimeout(h); set((e as CustomEvent<ToastMsg>).detail); h = setTimeout(() => set(null), 7000); };
    addEventListener('op-toast', f); return () => { removeEventListener('op-toast', f); clearTimeout(h); };
  }, []);
  return <div class="toast-region" role="status" aria-live="polite">{t && <div class="toast"><span>{t.text}</span>{t.undo && <button type="button" onClick={() => { t.undo!(); set(null); }}>Undo</button>}{t.href && <a href={t.href}>{t.link}</a>}</div>}</div>;
}
export const Failed = ({ retry, what }: { retry: () => void; what: string }) => <div class="empty" role="alert"><p>{what} could not be loaded.</p><button type="button" class="btn" onClick={retry}>Try again</button></div>;
export function FollowButton({ id, kind = 'communities', name }: { id: string; kind?: 'communities' | 'regions'; name: string }) {
  const on = useStore()[kind].includes(id);
  return <button type="button" class={`btn ${on ? '' : 'btn-primary'}`} aria-pressed={on} onClick={() => { store().toggle(kind, id); toast({ text: on ? `Stopped following ${name}` : `Following ${name}`, href: '/my-communities/', link: 'My Communities' }); }}><Icon name={on ? 'check' : 'plus'} /><span>{on ? 'Following' : 'Follow'}<span class="sr"> {name}</span></span></button>;
}
