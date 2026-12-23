import type { ComponentChildren } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Item } from '../lib/types.ts';
import { placeName, store, toast, useNow, useReady, useStore } from '../lib/client.ts';
import { budget, BUDGET_LABEL, moveStop, newItinerary, reconcile, stopCost, toIcs, uid, type BudgetCategory, type Extra, type ExtraCategory, type Itinerary, type Stop } from '../lib/itinerary.ts';
import { cleanList } from '../lib/store.ts';
import { fmtDay, fmtShort, fmtTime, fmtWhen, isDay, isOver, today } from '../lib/dates.ts';
import { itemUrl, kindLabel } from '../lib/taxonomy.ts';
import { money } from '../lib/price.ts';
import { plural, slugify } from '../lib/text.ts';
import { DataTools, STATUS_TEXT, asItem, download, useLive } from './Saved.tsx';
import { Icon, PriceTag } from './ui.tsx';

const MapView = lazy(() => import('./MapView.tsx'));
const dates = (l: Itinerary) => { const d = l.stops.map((s) => s.day).filter((x): x is string => !!x).sort(); return d.length ? (d[0] === d.at(-1) ? fmtDay(d[0]!) : `${fmtShort(d[0]!)} to ${fmtShort(d.at(-1)!)}`) : ''; };
const total = (b: ReturnType<typeof budget>) => `${b.estimated ? 'About ' : ''}${money(b.low, b.high)}${b.openEnded ? ' or more' : ''}`;
function remove(l: Itinerary, then?: () => void) { store().removeList(l.id); then?.(); toast({ text: `Deleted ${l.name}`, undo: () => store().putList(l) }); }

export function TripList() {
  const s = useStore(), ready = useReady(), [name, setName] = useState(''), file = useRef<HTMLInputElement>(null);
  if (!ready) return <p class="empty">Loading…</p>;
  const bring = async (f?: File) => {
    if (!f) return;
    try {
      if (f.size > 1e6) throw new Error('too big');
      const x = JSON.parse(await f.text()), l = x?.app === 'oceanplayground' ? cleanList(x.itinerary) : undefined;
      if (!l) throw new Error('not an itinerary');
      if (store().get().lists.some((o) => o.id === l.id)) l.id = uid();
      store().putList(l); toast({ text: `Imported ${l.name}`, href: `/itinerary/?id=${l.id}`, link: 'Open' });
    } catch { toast({ text: 'That file isn’t an Ocean Playground itinerary.' }); }
  };
  return (
    <>
      <form class="inline-form" onSubmit={(e) => { e.preventDefault(); const l = newItinerary(name || 'New trip'); store().putList(l); location.href = `/itinerary/?id=${l.id}`; }}><label>Name a new itinerary<input value={name} maxLength={80} onInput={(e) => setName(e.currentTarget.value)} placeholder="Saturday with the kids" /></label><button class="btn btn-primary">Create</button></form>
      {s.lists.length ? <ul class="rows trips">{[...s.lists].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((l) => { const b = budget(l); return (
        <li key={l.id} class="row"><div class="row-main"><h2><a href={`/itinerary/?id=${l.id}`}>{l.name}</a></h2><p class="meta"><span>{plural(l.stops.length, 'stop')}</span>{dates(l) && <span class="when">{dates(l)}</span>}<span>{plural(l.people, 'person', 'people')}</span></p></div>
          <span class="price">{l.stops.length + l.extras.length === 0 ? '' : b.low + b.high === 0 && b.unknown ? 'No prices known' : <>{total(b)}{b.unknown > 0 && <small>{plural(b.unknown, 'price')} unknown</small>}</>}</span>
          <div class="row-actions"><button type="button" class="icon-btn" title="Delete" onClick={() => remove(l)}><Icon name="trash" /><span class="sr">Delete {l.name}</span></button></div></li>); })}</ul>
        : <div class="empty"><p>No itineraries yet. Create one here, or use the plus button on any event, attraction, restaurant or stay.</p><a class="btn" href="/explore/">Explore Nova Scotia</a></div>}
      <p><button type="button" class="link" onClick={() => file.current!.click()}>Import an itinerary file</button><input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { void bring(e.currentTarget.files?.[0]); e.currentTarget.value = ''; }} /></p>
      <DataTools />
    </>
  );
}

export default function Trip({ builtAt }: { builtAt: string }) {
  const s = useStore(), ready = useReady(), [id, setId] = useState<string | null>(null), now = useNow(builtAt);
  useEffect(() => setId(new URLSearchParams(location.search).get('id')), []);
  const l = s.lists.find((x) => x.id === id);
  useEffect(() => { if (l) document.title = `${l.name} | Ocean Playground`; }, [l?.name]);
  if (!ready || id === null && !ready) return <p class="empty">Loading…</p>;
  if (!l) return <div class="empty"><h1>Itinerary not found</h1><p>Itineraries are saved only in the browser that made them, so a link opened on another device won’t find one.</p><a class="btn btn-primary" href="/itineraries/">Your itineraries</a></div>;
  return <TripEditor key={l.id} l={l} others={s.lists.filter((x) => x.id !== l.id)} now={now} />;
}

/** Not a <details>: Chrome 153 leaves one blank when it is opened after its row has been reordered. */
function Fields({ title, children }: { title: string; children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  return <div class="stop-edit"><button type="button" class="disclose" aria-expanded={open} aria-label={`Edit ${title}`} onClick={() => setOpen(!open)}>Edit</button>{open && <div class="stop-fields">{children}</div>}</div>;
}

function TripEditor({ l, others, now }: { l: Itinerary; others: Itinerary[]; now: Date }) {
  const day = today(now), live = useLive(l.stops.map((s) => s.itemId)), [map, setMap] = useState(true), [sel, setSel] = useState<string>(), [say, setSay] = useState('');
  const edit = (f: (x: Itinerary) => Itinerary) => { store().editList(l.id, f); if (store().failed) toast({ text: 'Your browser blocked saving. Export this itinerary before you close the tab.' }); };
  const setStop = (key: string, x: Partial<Stop>) => edit((o) => ({ ...o, stops: o.stops.map((s) => (s.key === key ? { ...s, ...x } : s)) }));
  // Chosen days first, in order, then everything without a day. Inside a day the visitor's own order stands.
  const groups = useMemo(() => { const m = new Map<string, Stop[]>(); for (const s of l.stops) { const k = s.day ?? ''; m.set(k, [...(m.get(k) ?? []), s]); } return [...m].sort(([a], [b]) => (a || '9').localeCompare(b || '9')); }, [l.stops]);
  const flat = groups.flatMap(([, x]) => x), located = flat.filter((s) => (live.map.get(s.itemId) ?? s.snapshot).lat != null);
  const route: Item[] = useMemo(() => located.map((s) => ({ ...asItem(s.itemId, s.snapshot, live.map.get(s.itemId)) })), [l.stops, live.map]);
  const b = budget(l), num = (s: Stop) => located.indexOf(s) + 1;
  const step = (s: Stop, g: Stop[], d: 1 | -1) => { const o = g[g.indexOf(s) + d]; if (!o) return; edit((x) => moveStop(x, s.key, x.stops.findIndex((y) => y.key === o.key) - x.stops.findIndex((y) => y.key === s.key))); setSay(`${s.snapshot.title} moved to position ${g.indexOf(s) + d + 1} of ${g.length}`); };
  const [drag, setDrag] = useState<{ key: string; over?: string } | null>(null);
  const over = (e: PointerEvent) => (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-stop]') as HTMLElement | null)?.dataset.stop;
  const drop = (e: PointerEvent) => {
    const to = over(e), key = drag?.key; setDrag(null); if (!to || !key || to === key) return;
    edit((x) => { const a = x.stops.findIndex((y) => y.key === key), t = x.stops.findIndex((y) => y.key === to), target = x.stops[t]!; return moveStop({ ...x, stops: x.stops.map((y) => (y.key === key ? { ...y, day: target.day } : y)) }, key, t - a); });
  };
  const send = (s: Stop, to: string, copy: boolean) => {
    const t = to === 'new' ? newItinerary('New trip') : store().get().lists.find((x) => x.id === to); if (!t) return;
    if (t.stops.some((x) => x.itemId === s.itemId)) { toast({ text: `${s.snapshot.title} is already in ${t.name}` }); return; }
    const before = store().get().lists;
    store().putList({ ...t, stops: [...t.stops, { ...s, key: uid() }] }); if (!copy) edit((x) => ({ ...x, stops: x.stops.filter((y) => y.key !== s.key) }));
    toast({ text: `${copy ? 'Copied' : 'Moved'} to ${t.name}`, href: `/itinerary/?id=${t.id}`, link: 'Open', undo: () => store().update((st) => ({ ...st, lists: before })) });
  };
  const drop1 = (s: Stop) => { const i = l.stops.indexOf(s); edit((x) => ({ ...x, stops: x.stops.filter((y) => y.key !== s.key) })); toast({ text: `Removed ${s.snapshot.title}`, undo: () => edit((x) => ({ ...x, stops: [...x.stops.slice(0, i), s, ...x.stops.slice(i)] })) }); };
  const ics = () => download(`${slugify(l.name) || 'itinerary'}.ics`, 'text/calendar', toIcs(l.name, flat.map((s) => ({ id: s.itemId, s: s.snapshot, day: s.day, time: s.time, place: placeName(s.snapshot.communityId) }))));
  const dated = flat.some((s) => s.day || s.snapshot.start);
  return (
    <div class="trip">
      <header class="trip-head"><p class="crumb"><a href="/itineraries/">Itineraries</a></p>
        <h1><label class="sr" for="trip-name">Itinerary name</label><input id="trip-name" class="trip-name" value={l.name} maxLength={80} onChange={(e) => { const v = e.currentTarget.value.trim(); if (v) edit((x) => ({ ...x, name: v })); else e.currentTarget.value = l.name; }} /></h1>
        <div class="trip-tools"><button type="button" class="btn" onClick={() => print()}>Print</button><button type="button" class="btn" disabled={!dated} onClick={ics}>Calendar file</button><button type="button" class="btn" onClick={() => download(`${slugify(l.name) || 'itinerary'}.json`, 'application/json', JSON.stringify({ app: 'oceanplayground', version: 1, itinerary: l }, null, 2))}>Export</button><button type="button" class="btn" onClick={() => { const c = { ...structuredClone(l), id: uid(), name: `${l.name} (copy)`.slice(0, 80), createdAt: new Date().toISOString() }; store().putList(c); location.href = `/itinerary/?id=${c.id}`; }}>Duplicate</button><button type="button" class="btn" onClick={() => remove(l, () => { history.replaceState(null, '', '/itineraries/'); location.reload(); })}>Delete</button></div>
      </header>
      <p class="sr" role="status">{say}</p>
      <div class="trip-grid">
        <div class="trip-stops">
          {!l.stops.length && <div class="empty"><p>No stops yet. Use the plus button on any listing to add it here.</p><a class="btn btn-primary" href="/explore/">Find things to add</a></div>}
          {groups.map(([d, g]) => <section class="day" key={d || 'any'}><h2 class="day-h">{d ? fmtDay(d) : groups.length > 1 ? 'No day chosen' : 'Stops'}</h2>
            <ol class="stops">{g.map((s, i) => { const lv = live.map.get(s.itemId), c = stopCost(s, l), st = live.settled ? reconcile(s.snapshot, lv) : 'ok', it = asItem(s.itemId, s.snapshot, lv), ended = it.type === 'event' && (it.archived || isOver(it, now)), off = s.day && it.start && (s.day < it.start || s.day > (it.end ?? it.start)), priced = lv && JSON.stringify([lv.price.state, lv.price.low, lv.price.high]) !== JSON.stringify([s.snapshot.price.state, s.snapshot.price.low, s.snapshot.price.high]); return (
              <li key={s.key} data-stop={s.key} class={`stop ${drag?.key === s.key ? 'dragging' : ''} ${drag?.over === s.key && drag.key !== s.key ? 'over' : ''} ${sel === s.itemId ? 'on' : ''}`}>
                <span class="num">{num(s) || '–'}</span>
                <div class="stop-main">
                  <h3>{it.slug && (lv || !live.settled) ? <a href={itemUrl(it)}>{it.title}</a> : it.title}</h3>
                  <p class="meta">{it.type === 'event' && <span class="when">{fmtWhen(it, day)}</span>}{s.time && <span>Planned {fmtTime(s.time)}</span>}<span>{kindLabel(it.type, it.kind, it.cuisine)}</span><span>{[it.venue, placeName(it.communityId)].filter(Boolean).join(', ')}</span></p>
                  {(ended || st === 'over') ? <p class="flag">Ended</p> : st !== 'ok' && <p class={`flag flag-${st}`}>{STATUS_TEXT[st]}{s.snapshot.start && lv && lv.start !== s.snapshot.start ? `. You added it for ${fmtShort(s.snapshot.start)}.` : ''}{(st === 'changed' || st === 'rescheduled') && lv && <> <button type="button" class="link" onClick={() => setStop(s.key, { snapshot: { ...s.snapshot, start: lv.start, end: lv.end, startTime: lv.startTime, endTime: lv.endTime }, day: s.day && lv.start === lv.end ? lv.start : s.day })}>Use the new details</button></>}{st === 'missing' && s.snapshot.url && <> <a href={s.snapshot.url} rel="noopener external">Check the source</a></>}</p>}
                  {off && !ended && <p class="flag flag-changed">Your chosen day is outside this event’s dates.</p>}
                  {priced && s.override == null && lv && <p class="flag flag-changed">Price is now listed as <PriceTag price={lv.price} />. <button type="button" class="link" onClick={() => setStop(s.key, { snapshot: { ...s.snapshot, price: lv.price } })}>Use it</button></p>}
                  {s.note && <p class="stop-note">{s.note}</p>}
                  <Fields title={s.snapshot.title}>
                    <label>Day<input type="date" value={s.day ?? ''} onChange={(e) => setStop(s.key, { day: isDay(e.currentTarget.value) ? e.currentTarget.value : undefined })} /></label>
                    <label>Your time<input type="time" value={s.time ?? ''} onChange={(e) => setStop(s.key, { time: e.currentTarget.value || undefined })} /></label>
                    <label>{it.type === 'dining' ? 'Meals each' : it.type === 'stay' ? 'Nights' : 'Tickets each'}<input type="number" min="0" max="99" value={s.qty ?? ''} placeholder={it.type === 'stay' ? String(l.nights) : '1'} onChange={(e) => setStop(s.key, { qty: e.currentTarget.value === '' ? undefined : Math.min(99, Math.max(0, +e.currentTarget.value)) })} /></label>
                    <label>Your own total, CA$<input type="number" min="0" step="1" value={s.override ?? ''} onChange={(e) => setStop(s.key, { override: e.currentTarget.value === '' ? undefined : Math.max(0, +e.currentTarget.value) })} /></label>
                    <label class="wide">Note<textarea maxLength={1000} rows={2} value={s.note ?? ''} onChange={(e) => setStop(s.key, { note: e.currentTarget.value.trim() || undefined })} /></label>
                    <label class="wide">Move or copy<select value="" onChange={(e) => { const [how, to] = e.currentTarget.value.split(':'); if (to) send(s, to, how === 'copy'); e.currentTarget.value = ''; }}><option value="">Choose an itinerary…</option>{others.map((o) => <option key={`m${o.id}`} value={`move:${o.id}`}>Move to {o.name}</option>)}<option value="move:new">Move to a new itinerary</option>{others.map((o) => <option key={`c${o.id}`} value={`copy:${o.id}`}>Copy to {o.name}</option>)}</select></label>
                    {it.type === 'attraction' && <p class="note wide">A planned time doesn’t mean it’s open then. Check hours with the operator.</p>}
                  </Fields>
                </div>
                <div class="stop-cost"><strong class={c.known ? '' : 'price-unknown'}>{c.known ? (c.how === 'Free' ? 'Free' : money(c.low, c.high)) : 'Price unknown'}</strong>{c.known && c.how !== 'Free' && <small>{c.how}{c.estimated && !c.yours ? ', estimate' : ''}{c.openEnded ? ', starting price' : ''}</small>}{c.yours && s.snapshot.price.state !== 'unknown' && <small>Listed: <PriceTag price={s.snapshot.price} /></small>}</div>
                <div class="stop-tools"><button type="button" class="icon-btn grip" title="Drag to reorder" tabIndex={-1} aria-hidden="true" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag({ key: s.key }); }} onPointerMove={(e) => { if (drag) setDrag({ key: drag.key, over: over(e) }); }} onPointerUp={drop} onPointerCancel={() => setDrag(null)}><Icon name="drag" /></button>
                  <button type="button" class="icon-btn" disabled={i === 0} title="Move up" onClick={() => step(s, g, -1)}><Icon name="up" /><span class="sr">Move {it.title} up</span></button><button type="button" class="icon-btn" disabled={i === g.length - 1} title="Move down" onClick={() => step(s, g, 1)}><Icon name="down" /><span class="sr">Move {it.title} down</span></button>
                  {it.lat != null && <a class="icon-btn" title={it.approx ? 'Town on Google Maps' : 'Directions on Google Maps'} rel="noopener external" href={`https://www.google.com/maps/${it.approx ? 'search' : 'dir'}/?api=1&${it.approx ? 'query' : 'destination'}=${it.lat},${it.lon}`}><Icon name="pin" /><span class="sr">{it.approx ? 'Approximate location of' : 'Directions to'} {it.title} on Google Maps</span></a>}
                  <button type="button" class="icon-btn" title="Remove" onClick={() => drop1(s)}><Icon name="trash" /><span class="sr">Remove {it.title}</span></button></div>
              </li>); })}</ol></section>)}
        </div>
        <aside class="trip-side"><Budget l={l} b={b} edit={edit} />
          {route.length > 0 && <section class="trip-map"><div class="sec-head"><h2>Map</h2><button type="button" class="link" aria-expanded={map} onClick={() => setMap(!map)}>{map ? 'Hide' : 'Show'}</button></div>{map && <><div class="map-wrap"><Suspense fallback={<p class="map-msg">Loading map…</p>}><MapView items={route} route selected={sel} onSelect={setSel} label={`Map of ${l.name}`} /></Suspense></div><p class="note">Lines join your stops in order. They aren’t driving routes.{located.length < flat.length ? ` ${plural(flat.length - located.length, 'stop')} without a known location left off.` : ''}</p></>}</section>}
        </aside>
      </div>
    </div>
  );
}

const CATS: [ExtraCategory, string][] = [['transport', 'Transport'], ['food', 'Food'], ['lodging', 'Lodging'], ['other', 'Other']];
function Budget({ l, b, edit }: { l: Itinerary; b: ReturnType<typeof budget>; edit: (f: (x: Itinerary) => Itinerary) => void }) {
  const [x, setX] = useState<{ label: string; category: ExtraCategory; amount: string }>({ label: '', category: 'transport', amount: '' });
  const n = (k: 'people' | 'rooms' | 'nights', label: string, min: number, max: number) => <label>{label}<input type="number" min={min} max={max} value={l[k]} onChange={(e) => { const v = Math.round(+e.currentTarget.value); edit((o) => ({ ...o, [k]: Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : o[k] })); }} /></label>;
  const known = b.by.size > 0;
  return (
    <section class="budget" aria-labelledby="h-bud"><h2 id="h-bud">Budget</h2>
      <div class="party">{n('people', 'People', 1, 99)}{n('rooms', 'Rooms', 0, 50)}{n('nights', 'Nights', 0, 90)}</div>
      {known || b.unknown ? <><p class="total" role="status"><strong>{known ? total(b) : 'No prices known yet'}</strong>{known && l.people > 1 && <span>{money(Math.round(b.low / l.people), Math.round(b.high / l.people))} each</span>}</p>
        {b.unknown > 0 && <p class="flag flag-changed">{plural(b.unknown, 'stop has', 'stops have')} no known price and {b.unknown === 1 ? 'isn’t' : 'aren’t'} counted. Add your own total under Edit.</p>}
        {known && <dl>{(Object.keys(BUDGET_LABEL) as BudgetCategory[]).filter((c) => b.by.has(c)).map((c) => <div key={c}><dt>{BUDGET_LABEL[c]}</dt><dd>{money(b.by.get(c)!.low, b.by.get(c)!.high)}</dd></div>)}</dl>}</> : <p class="note">Costs add up here as you add stops.</p>}
      <label class="target">Target, CA$<input type="number" min="0" step="10" value={l.target ?? ''} onChange={(e) => { const v = e.currentTarget.value; edit((o) => ({ ...o, target: v === '' ? undefined : Math.max(0, +v) })); }} /></label>
      {l.target != null && known && <p class={`flag ${b.low > l.target ? 'flag-cancelled' : 'flag-ok'}`}>{b.low > l.target ? `Over target by at least ${money(b.low - l.target)}.` : b.high > l.target ? `Could go over target by ${money(b.high - l.target)}.` : `Within target, with ${money(l.target - b.high)} to spare${b.unknown ? ' before unknown prices' : ''}.`}</p>}
      {l.extras.length > 0 && <ul class="extras">{l.extras.map((e: Extra) => <li key={e.id}><span>{e.label}</span><span>{money(e.amount)}</span><button type="button" class="icon-btn" onClick={() => edit((o) => ({ ...o, extras: o.extras.filter((y) => y.id !== e.id) }))}><Icon name="close" /><span class="sr">Remove {e.label}</span></button></li>)}</ul>}
      <details class="add-extra"><summary>Add another expense</summary><form onSubmit={(e) => { e.preventDefault(); const amount = +x.amount; if (!x.label.trim() || !(amount >= 0)) return; edit((o) => ({ ...o, extras: [...o.extras, { id: uid(), label: x.label.trim().slice(0, 80), category: x.category, amount }] })); setX({ ...x, label: '', amount: '' }); }}><label>What<input required maxLength={80} value={x.label} onInput={(e) => setX({ ...x, label: e.currentTarget.value })} placeholder="Gas" /></label><label>Type<select value={x.category} onChange={(e) => setX({ ...x, category: e.currentTarget.value as ExtraCategory })}>{CATS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label><label>CA$<input required type="number" min="0" step="0.01" value={x.amount} onInput={(e) => setX({ ...x, amount: e.currentTarget.value })} /></label><button class="btn">Add</button></form></details>
      <p class="note">A planning aid, not a quote. Taxes, tips, parking and fees may be extra.</p>
    </section>
  );
}
