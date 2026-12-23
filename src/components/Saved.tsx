import { useMemo, useRef, useState } from 'preact/hooks';
import type { Item, ItemType } from '../lib/types.ts';
import { findItems, store, toast, useLoad, useNow, useReady, useStore } from '../lib/client.ts';
import { reconcile, type Snapshot, type StopStatus } from '../lib/itinerary.ts';
import { fmtShort, isOver, today } from '../lib/dates.ts';
import { TYPE_MANY } from '../lib/taxonomy.ts';
import { ItemRow } from './rows.tsx';

export const STATUS_TEXT: Record<StopStatus, string> = { ok: '', over: 'Ended', cancelled: 'Cancelled', rescheduled: 'New date', changed: 'Details changed', missing: 'No longer listed' };
export const asItem = (id: string, s: Snapshot, live?: Item): Item => live ?? { id, ...s };
export function useLive(ids: string[]) { const key = [...ids].sort().join(), l = useLoad(() => findItems(ids), new Map<string, Item>(), [key]); return { map: l.data, settled: !l.loading && !l.error }; }

export default function Favourites({ builtAt }: { builtAt: string }) {
  const s = useStore(), ready = useReady(), now = useNow(builtAt), day = today(now), live = useLive(s.favourites.map((f) => f.id)), [t, setT] = useState<ItemType | ''>('');
  const all = useMemo(() => s.favourites.map((f) => { const i = live.map.get(f.id); return { f, i, item: f.snapshot || i ? asItem(f.id, f.snapshot!, i) : undefined, st: f.snapshot ? reconcile(f.snapshot, live.settled ? i : ({ ...f.snapshot, id: f.id } as Item)) : ('missing' as const) }; }), [s.favourites, live.map, live.settled]);
  if (!ready) return <p class="empty">Loading…</p>;
  if (!all.length) return <div class="empty"><p>Nothing saved yet. Tap the heart on any event, attraction, restaurant or stay.</p><a class="btn btn-primary" href="/explore/">Explore Nova Scotia</a></div>;
  const types = [...new Set(all.map((x) => x.item?.type).filter((x): x is ItemType => !!x))];
  const gone = (x: (typeof all)[number]) => !x.item || (x.item.type === 'event' && (x.item.archived || isOver(x.item, now)));
  const cur = all.filter((x) => !gone(x) && (!t || x.item!.type === t)).sort((a, b) => (a.item!.start ?? '9').localeCompare(b.item!.start ?? '9')), old = all.filter((x) => gone(x) && (!t || x.item?.type === t));
  const row = ({ f, item, st, i }: (typeof all)[number]) => item ? (
    <div key={f.id} class="saved">{st !== 'ok' && st !== 'over' && <p class={`flag flag-${st}`}>{STATUS_TEXT[st]}{(st === 'changed' || st === 'rescheduled') && f.snapshot?.start && i?.start !== f.snapshot.start ? `. You saved it for ${fmtShort(f.snapshot.start)}.` : st === 'missing' ? '. This is the copy you saved.' : ''}{st === 'missing' && item.url && <> <a href={item.url} rel="noopener external">Check the source</a></>}</p>}<ul class="rows"><ItemRow i={{ ...item, archived: item.archived || (item.type === 'event' && isOver(item, now)) }} now={day} /></ul></div>
  ) : <div key={f.id} class="saved"><p class="flag">Saved on the old site as “{f.id}”. We couldn’t find its details.</p><button type="button" class="btn" onClick={() => store().removeFavourite(f.id)}>Remove</button></div>;
  return (
    <>
      {types.length > 1 && <div class="seg" role="group" aria-label="Type"><button type="button" aria-pressed={!t} onClick={() => setT('')}>All</button>{types.map((x) => <button type="button" key={x} aria-pressed={t === x} onClick={() => setT(x)}>{TYPE_MANY[x]}</button>)}</div>}
      <div class="saved-list">{cur.map(row)}</div>
      {old.length > 0 && <section class="day"><h2 class="day-h">Ended or gone</h2>{old.map(row)}</section>}
      <DataTools />
    </>
  );
}
/** Backup and restore. Imported files are cleaned by the same code that reads saved state. */
export function DataTools() {
  const input = useRef<HTMLInputElement>(null);
  const save = () => { const { favourites, lists, communities, regions, version } = store().get(); download('ocean-playground-backup.json', 'application/json', JSON.stringify({ app: 'oceanplayground', version, exported: new Date().toISOString(), communities, regions, favourites, lists }, null, 2)); };
  const load = async (file?: File) => {
    if (!file) return;
    try {
      if (file.size > 3e6) throw new Error('too big');
      const { parseState } = await import('../lib/store.ts'), raw = await file.text();
      if (JSON.parse(raw)?.app !== 'oceanplayground') throw new Error('wrong file');
      const x = parseState(raw);
      store().update((s) => ({ ...s, communities: [...new Set([...s.communities, ...x.communities])], regions: [...new Set([...s.regions, ...x.regions])], favourites: [...s.favourites, ...x.favourites.filter((f) => !s.favourites.some((o) => o.id === f.id))], lists: [...s.lists, ...x.lists.filter((l) => !s.lists.some((o) => o.id === l.id))] }));
      toast({ text: 'Backup restored. Nothing you already had was replaced.' });
    } catch { toast({ text: 'That file isn’t an Ocean Playground backup.' }); }
  };
  return <div class="data-tools"><p>Favourites, itineraries and followed communities are kept only in this browser. Clearing your browser data erases them.</p><button type="button" class="btn" onClick={save}>Save a backup</button><button type="button" class="btn" onClick={() => input.current!.click()}>Restore a backup</button><input ref={input} type="file" accept="application/json,.json" hidden onChange={(e) => { void load(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></div>;
}
export function download(name: string, type: string, body: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
