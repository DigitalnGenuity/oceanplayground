import { useEffect, useState } from 'preact/hooks';
import type { Item } from '../lib/types.ts';
import { store, useNow, useReady, useStore } from '../lib/client.ts';
import { matches, NO_FILTERS, sortItems } from '../lib/filters.ts';
import { isOver, today } from '../lib/dates.ts';
import { fmtWhen } from '../lib/dates.ts';
import { ItemRow } from './rows.tsx';
import { Icon, ItemActions } from './ui.tsx';

export function HeaderTools() {
  const s = useStore(), [dark, setDark] = useState(false);
  useEffect(() => { const mq = matchMedia('(prefers-color-scheme: dark)'), f = () => setDark((document.documentElement.dataset.theme ?? (mq.matches ? 'dark' : 'light')) === 'dark'); f(); mq.addEventListener('change', f); return () => mq.removeEventListener('change', f); }, []);
  const flip = () => { const theme = dark ? 'light' : 'dark'; document.documentElement.dataset.theme = theme; setDark(!dark); store().update((x) => ({ ...x, theme })); };
  return <><a class="tool" href="/favourites/"><Icon name="heart" /><span>Favourites</span>{s.favourites.length > 0 && <b>{s.favourites.length}<span class="sr"> saved</span></b>}</a><a class="tool" href="/itineraries/"><Icon name="route" /><span>Itineraries</span>{s.lists.length > 0 && <b>{s.lists.length}<span class="sr"> saved</span></b>}</a><button type="button" class="icon-btn" title={dark ? 'Use light colours' : 'Use dark colours'} onClick={flip}><Icon name="sun" /><span class="sr">{dark ? 'Use light colours' : 'Use dark colours'}</span></button></>;
}
export function SetMode({ mode }: { mode: 'communities' | 'explore' }) { useEffect(() => { document.documentElement.dataset.mode = mode; store().update((x) => (x.mode === mode ? x : { ...x, mode })); }, []); return null; }
export function Soon({ builtAt, items, max = 8 }: { builtAt: string; items: Item[]; max?: number }) {
  const now = useNow(builtAt), day = today(now), l = sortItems(items.filter((i) => matches(i, NO_FILTERS, () => '', now)), { sort: 'date', archived: false }, day).slice(0, max);
  return l.length ? <ul class="rows">{l.map((i) => <ItemRow key={i.id} i={i} now={day} />)}</ul> : <p class="empty">Nothing listed soon. <a href="/events/">See all upcoming events</a>.</p>;
}
/** The page may have been built hours ago, so whether an event is over is checked again here. */
export function DetailActions({ item, builtAt }: { item: Item; builtAt: string }) {
  const now = useNow(builtAt), ready = useReady(), over = item.archived || (item.type === 'event' && ready && isOver(item, now));
  return <>{over && <p class="notice" role="status">This event has ended.</p>}<ItemActions item={over ? { ...item, archived: true } : item} /></>;
}
export function When({ item, builtAt }: { item: Item; builtAt: string }) { return <>{fmtWhen(item, today(useNow(builtAt)))}</>; }
export function ResetData() {
  const [ok, setOk] = useState(false);
  return <p><button type="button" class="btn" onClick={() => { if (confirm('Erase your followed communities, favourites and itineraries from this browser? This can’t be undone.')) { try { localStorage.removeItem('op.state'); localStorage.removeItem('s2s'); sessionStorage.clear(); } catch { /* storage blocked: nothing was saved */ } store().reload(); setOk(true); } }}>Erase everything saved in this browser</button>{ok && <span role="status"> Erased.</span>}</p>;
}
