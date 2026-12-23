import { lazy, Suspense } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Item, ItemType } from '../lib/types.ts';
import { fromQuery, matches, NO_FILTERS, sortItems, toQuery, type Filters } from '../lib/filters.ts';
import { community, geo, getData, getEvents, getPlaces, placeName, region, regionName, toast, useLoad, useNow, useReady, useStore } from '../lib/client.ts';
import { km } from '../lib/geo.ts';
import { addDays, RANGES, today, type RangeKey } from '../lib/dates.ts';
import { kindsFor, TYPE_MANY } from '../lib/taxonomy.ts';
import { plural } from '../lib/text.ts';
import { Failed, Icon } from './ui.tsx';
import { EventDays, ItemRow, PhotoCard } from './rows.tsx';
import type { Bounds } from './MapView.tsx';

const MapView = lazy(() => import('./MapView.tsx'));
const PAGE = 30;
interface Props {
  builtAt: string; initial: Item[]; total: number; types: ItemType[]; base?: Partial<Filters>;
  layout?: 'list' | 'map'; /** Lets the visitor choose what kinds of thing to include. */ pickTypes?: boolean;
  /** Community and region pages fix the place. */ fixedPlace?: boolean; compact?: boolean; what: string;
}
const NOUN: Record<ItemType, string> = { event: 'event', attraction: 'attraction', dining: 'place to eat', stay: 'place to stay' };

export default function Browser({ builtAt, initial, total, types, base = {}, layout = 'list', pickTypes, fixedPlace, compact, what }: Props) {
  const now = useNow(builtAt), day = today(now), ready = useReady(), st = useStore();
  const defaults = useMemo(() => ({ ...NO_FILTERS, types, ...base }), []);
  const [f, setF] = useState<Filters>(defaults), [view, setView] = useState<'list' | 'map'>(layout), [show, setShow] = useState(PAGE), [sel, setSel] = useState<string>(), [fit, setFit] = useState(0), [area, setArea] = useState<Bounds | null>(null), [open, setOpen] = useState(false);
  const wantEvents = f.types.includes('event'), wantPlaces = f.types.some((t) => t !== 'event');
  const [wantFit, setWantFit] = useState(false), focus = useRef<string | null>(null), top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const read = () => {
      const p = new URLSearchParams(location.search); setF(fromQuery(location.search, defaults)); if (p.get('view') === 'map') setView('map');
      // A filtered link opens zoomed to its results. A bare one keeps the last view.
      if (['communities', 'regions', 'near', 'q'].some((k) => p.has(k)) || base.communities || base.regions) setWantFit(true);
      focus.current = p.get('item');
      if (focus.current) setSel(focus.current);
    };
    read(); addEventListener('popstate', read); return () => removeEventListener('popstate', read);
  }, []);
  const load = useLoad<Item[]>(async () => {
    if (!ready) return initial;
    const id = focus.current, ev = wantEvents || (id && !id.startsWith('p-')) ? await getEvents() : [], pl = wantPlaces || id?.startsWith('p-') ? await getPlaces() : [];
    return [...ev, ...pl];
  }, initial, [wantEvents, wantPlaces, ready]);

  // The archive is fetched one month at a time, and only after someone asks for it.
  useEffect(() => { if (wantFit && ready && !load.loading) { setFit((n) => n + 1); setWantFit(false); } }, [wantFit, ready, load.loading]);
  const [months, setMonths] = useState<{ month: string; count: number }[]>([]), [old, setOld] = useState<Item[]>([]), [got, setGot] = useState(0), [oldErr, setOldErr] = useState(false);
  const more = async (n = 1) => {
    try {
      const ix = months.length ? months : await getData<{ month: string; count: number }[]>('archive/index'); setMonths(ix);
      const next = f.when === 'custom' && f.from ? ix.filter((m) => m.month >= f.from!.slice(0, 7) && (!f.to || m.month <= addDays(f.to, 60).slice(0, 7))) : ix.slice(0, got + n);
      const l = await Promise.all(next.map((m) => getData<Item[]>(`archive/${m.month}`))); setOld(l.flat()); setGot(next.length); setOldErr(false);
    } catch { setOldErr(true); }
  };
  useEffect(() => { if (f.archived && wantEvents) void more(got ? 0 : 1); }, [f.archived, f.when, f.from, f.to, wantEvents]);

  const names = (c?: string, r?: string) => `${placeName(c)} ${regionName(r)}`;
  const list = useMemo(() => {
    const pool = f.archived ? [...load.data, ...old.filter((o) => !load.data.some((i) => i.id === o.id))] : load.data;
    // An event that ended since the last build counts as archived straight away.
    let l = pool.filter((i) => matches(i, f, names, now)).map((i) => (i.type === 'event' && !i.archived && i.end! < day ? { ...i, archived: true } : i));
    if (area) l = l.filter((i) => i.lat != null && i.lon! >= area[0] && i.lon! <= area[2] && i.lat >= area[1] && i.lat <= area[3]);
    return sortItems(l, f, day);
  }, [load.data, old, f, day, area]);
  const mapItems = useMemo(() => { const x = sel && !list.some((i) => i.id === sel) ? load.data.find((i) => i.id === sel) ?? old.find((i) => i.id === sel) : undefined; return x ? [...list, x] : list; }, [list, sel, load.data]);
  // A link to a listing that has since ended still opens it, marked as ended.
  useEffect(() => { const id = focus.current; if (!id || !ready || load.loading || load.data.some((i) => i.id === id) || id.startsWith('p-')) return; focus.current = null; void import('../lib/client.ts').then((c) => c.findItems([id])).then((m) => { const i = m.get(id); if (i) { setOld((o) => [...o, i]); setSel(id); } else { setSel(undefined); toast({ text: 'That listing is no longer available.' }); } }).catch(() => {}); }, [load.loading, load.data, ready]);

  const put = (x: Partial<Filters>) => {
    const next = { ...f, ...x }; setF(next); setShow(PAGE); setArea(null); setFit((n) => n + 1); if (x.archived === false) { setOld([]); setGot(0); }
    sync(next, view);
  };
  const sync = (n: Filters, v: string) => { const q = new URLSearchParams(toQuery(n, defaults)); if (v === 'map' && layout !== 'map') q.set('view', 'map'); history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '')); };
  const swap = (v: 'list' | 'map') => { setView(v); sync(f, v); };
  const clear = () => { setF(defaults); setArea(null); setShow(PAGE); setFit((n) => n + 1); setOld([]); setGot(0); sync(defaults, view); };
  const active = chips(f, defaults, put, fixedPlace), count = ready ? list.length : total;
  const only = f.types.length === 1 ? f.types[0]! : undefined, noun = only ? NOUN[only] : 'result';
  const followed = st.communities.length + st.regions.length;
  const grouped = only === 'event' && f.sort === 'date';
  const photo = f.types.every((t) => t === 'attraction') && !f.q && f.sort === 'date' ? list.filter((i) => i.image) : [];
  const rest = photo.length ? list.filter((i) => !i.image) : list, shown = rest.slice(0, show);
  const dist = (i: Item) => (f.near && i.lat != null ? km(f.near, i as { lat: number; lon: number }) : undefined);
  const mixed = f.types.length > 1 && f.sort === 'date';

  const results = (
    <div class="results" ref={top}>
      <div class="results-bar">
        <p role="status" aria-live="polite"><strong>{count === 1 ? `1 ${noun}` : `${count.toLocaleString('en-CA')} ${noun === 'place to eat' ? 'places to eat' : noun === 'place to stay' ? 'places to stay' : noun + 's'}`}</strong>{area ? ' in this area' : ''}{load.loading && ready ? ', updating' : ''}</p>
        <label class="sort">Sort<select value={f.sort} onChange={(e) => put({ sort: e.currentTarget.value as Filters['sort'] })}><option value="date">{only && only !== 'event' ? 'Best described first' : 'Soonest first'}</option><option value="name">Name</option><option value="price">Lowest price</option>{f.near && <option value="distance">Nearest first</option>}</select></label>
        <div class="seg" role="group" aria-label="View"><button type="button" aria-pressed={view === 'list'} onClick={() => swap('list')}><Icon name="list" />List</button><button type="button" aria-pressed={view === 'map'} onClick={() => swap('map')}><Icon name="map" />Map</button></div>
      </div>
      {active.length > 0 && <ul class="chips" aria-label="Filters in use">{active.map((c) => <li key={c.label}><button type="button" onClick={c.off}>{c.label}<Icon name="close" /><span class="sr">Remove filter</span></button></li>)}<li><button type="button" class="link" onClick={clear}>Clear all</button></li></ul>}
      {load.error ? <Failed retry={load.retry} what="Listings" /> : ready && !load.loading && !list.length ? (
        <div class="empty"><p>No {what} match.</p>
          {fixedPlace && f.communities[0] ? <Nearby id={f.communities[0]} /> : active.length > 0 ? <button type="button" class="btn" onClick={clear}>Clear filters</button> : wantEvents && !f.archived ? <button type="button" class="btn" onClick={() => put({ archived: true })}>Show archived events</button> : null}</div>
      ) : (
        <>
          {photo.length > 0 && <ul class="cards">{photo.map((i) => <PhotoCard key={i.id} i={i} now={day} />)}</ul>}
          {grouped ? <EventDays items={shown} now={day} active={sel} /> : mixed ? f.types.map((t) => { const l = rest.filter((i) => i.type === t); return l.length ? <section key={t} class="day"><h2 class="day-h">{TYPE_MANY[t]} <span class="n">{l.length.toLocaleString('en-CA')}</span></h2><ul class="rows">{l.slice(0, Math.max(8, Math.floor(show / 2.5))).map((i) => <ItemRow key={i.id} i={i} now={day} active={sel === i.id} distance={dist(i)} />)}</ul></section> : null; })
            : <ul class="rows">{shown.map((i) => <ItemRow key={i.id} i={i} now={day} active={sel === i.id} distance={dist(i)} />)}</ul>}
          {(mixed ? f.types.some((t) => rest.filter((i) => i.type === t).length > Math.max(8, Math.floor(show / 2.5))) : rest.length > show) && ready && <button type="button" class="btn more" onClick={() => setShow(show + PAGE)}>Show more</button>}
        </>
      )}
      {f.archived && wantEvents && f.when !== 'custom' && got < months.length && <button type="button" class="btn more" onClick={() => void more()}>Load {plural(months[got]!.count, 'event')} from an earlier month</button>}
      {oldErr && <Failed retry={() => void more()} what="Archived events" />}
    </div>
  );
  const pickRow = (id?: string) => { setSel(id); if (id) requestAnimationFrame(() => document.getElementById(`r-${id}`)?.scrollIntoView({ block: 'nearest' })); };

  return (
    <div class={`browser ${view === 'map' ? 'is-map' : ''} ${compact ? 'is-compact' : ''}`} onClickCapture={(e) => {
      const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-map]');
      if (a && view === 'map' && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setSel(a.dataset.map); }
    }}>
      <div class="browser-top"><button type="button" class="btn filter-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="filter" />Filters{active.length ? ` (${active.length})` : ''}</button>{compact && wantEvents && <label class="check switch"><input type="checkbox" checked={f.archived} onChange={(e) => put({ archived: e.currentTarget.checked })} />Show archived events</label>}</div>
      <form class={`filters ${open ? 'open' : ''}`} role="search" aria-label={`Filter ${what}`} onSubmit={(e) => { e.preventDefault(); setOpen(false); }}>
        <label class="f-q">Search<input type="search" value={f.q} placeholder={fixedPlace ? 'Name or venue' : 'Name, venue or town'} onInput={(e) => put({ q: e.currentTarget.value })} /></label>
        {!fixedPlace && <WherePicker f={f} put={put} followed={followed > 0 ? { communities: st.communities, regions: st.regions } : undefined} />}
        {wantEvents && <When f={f} put={put} day={day} />}
        {pickTypes && <fieldset><legend>Show</legend><div class="checks">{(['event', 'attraction', 'dining', 'stay'] as ItemType[]).map((t) => <label key={t}><input type="checkbox" checked={f.types.includes(t)} onChange={(e) => { const n = e.currentTarget.checked ? [...f.types, t] : f.types.filter((x) => x !== t); if (n.length) put({ types: (['event', 'attraction', 'dining', 'stay'] as ItemType[]).filter((x) => n.includes(x)), kinds: [] }); else e.currentTarget.checked = true; }} />{TYPE_MANY[t]}</label>)}</div></fieldset>}
        {f.types.filter((t) => Object.keys(kindsFor(t)).length && (only || t === 'event' || t === 'attraction')).map((t) => <fieldset key={t} class="f-kinds"><legend>{t === 'event' ? 'Interests' : t === 'attraction' ? 'Kind of place' : 'Kind of stay'}</legend><div class="checks">{Object.entries(kindsFor(t)).map(([k, n]) => <label key={k}><input type="checkbox" checked={f.kinds.includes(k)} onChange={(e) => put({ kinds: e.currentTarget.checked ? [...f.kinds, k] : f.kinds.filter((x) => x !== k) })} />{n}</label>)}</div></fieldset>)}
        <fieldset><legend>Cost</legend><div class="f-cost"><select aria-label="Cost" value={f.cost} onChange={(e) => put({ cost: e.currentTarget.value as Filters['cost'] })}><option value="any">Any cost</option><option value="free">Free</option><option value="paid">Paid</option></select>
          {only && <label class="money">Up to CA$<input type="number" min="0" step="5" inputMode="numeric" value={f.max ?? ''} onChange={(e) => put({ max: e.currentTarget.value === '' ? undefined : Math.max(0, +e.currentTarget.value) })} />{only === 'stay' ? 'a night' : 'a person'}</label>}</div>
          <label class="check"><input type="checkbox" checked={f.hideUnknown} onChange={(e) => put({ hideUnknown: e.currentTarget.checked })} />Hide unknown prices</label></fieldset>
        {!compact && wantEvents && <label class="check switch"><input type="checkbox" checked={f.archived} onChange={(e) => put({ archived: e.currentTarget.checked })} />Show archived events</label>}
      </form>
      {view === 'map' ? <div class="split"><div class="map-wrap"><Suspense fallback={<p class="map-msg">Loading map…</p>}>{ready && <MapView items={mapItems} selected={sel} onSelect={pickRow} fit={focus.current ? 0 : fit} onArea={(b) => setArea(b)} label={`Map of ${what}. The same listings are in the list beside it.`} view={layout === 'map' && !focus.current ? 'op.map' : undefined} />}</Suspense></div>{results}</div> : results}
    </div>
  );
}

function When({ f, put, day }: { f: Filters; put: (x: Partial<Filters>) => void; day: string }) {
  return (
    <fieldset class="f-when"><legend>When</legend>
      <select aria-label="When" value={f.when} onChange={(e) => { const w = e.currentTarget.value as RangeKey; put({ when: w, ...(w === 'custom' ? { from: f.from ?? day, to: f.to } : { from: undefined, to: undefined }) }); }}>{RANGES.map(([k, n]) => <option key={k} value={k}>{k === 'all' && f.archived ? 'Any date' : n}</option>)}<option value="custom">Choose dates</option></select>
      {f.when === 'custom' && <div class="dates"><label>From<input type="date" value={f.from ?? ''} min={f.archived ? undefined : day} onChange={(e) => put({ from: e.currentTarget.value || undefined })} /></label><label>To<input type="date" value={f.to ?? ''} min={f.from} onChange={(e) => put({ to: e.currentTarget.value || undefined })} /></label></div>}
    </fieldset>
  );
}
function WherePicker({ f, put, followed }: { f: Filters; put: (x: Partial<Filters>) => void; followed?: { communities: string[]; regions: string[] } }) {
  const [near, setNear] = useState(false), [town, setTown] = useState('halifax'), [r, setR] = useState(25), [msg, setMsg] = useState('');
  const go = (lat: number, lon: number, label: string) => { put({ near: { lat, lon, km: r, label }, communities: [], regions: [], sort: 'distance' }); setNear(false); setMsg(''); };
  const value = f.near ? 'near' : f.communities.length + f.regions.length > 1 ? 'many' : f.regions[0] ? `r:${f.regions[0]}` : f.communities[0] ? `c:${f.communities[0]}` : '';
  return (
    <fieldset class="f-where"><legend>Where</legend>
      <select aria-label="Where" value={value} onChange={(e) => {
        const v = e.currentTarget.value;
        if (v === 'near') { setNear(true); return; }
        put({ near: undefined, sort: f.sort === 'distance' ? 'date' : f.sort, ...(v === 'mine' ? followed! : { communities: v.startsWith('c:') ? [v.slice(2)] : [], regions: v.startsWith('r:') ? [v.slice(2)] : [] }) });
      }}>
        <option value="">All of Nova Scotia</option>{followed && <option value="mine">Communities I follow</option>}{value === 'many' && <option value="many" disabled>Several places</option>}<option value="near">{f.near ? `Within ${f.near.km} km of ${f.near.label}` : 'Within a distance of…'}</option>
        <optgroup label="Regions">{geo.regions.map((x) => <option key={x.id} value={`r:${x.id}`}>{x.name}</option>)}</optgroup><optgroup label="Communities">{geo.communities.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}</optgroup>
      </select>
      {near && <div class="near"><label>From<select value={town} onChange={(e) => setTown(e.currentTarget.value)}>{geo.communities.filter((c) => c.lat != null).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label>Within<select value={r} onChange={(e) => setR(+e.currentTarget.value)}>{[10, 25, 50, 100].map((n) => <option key={n} value={n}>{n} km</option>)}</select></label>
        <button type="button" class="btn" onClick={() => { const c = community(town)!; go(c.lat!, c.lon!, c.name); }}>Use this town</button>
        <button type="button" class="btn" onClick={() => { if (!navigator.geolocation) { setMsg('This browser can’t share a location. Pick a town instead.'); return; } navigator.geolocation.getCurrentPosition((p) => go(p.coords.latitude, p.coords.longitude, 'my location'), () => setMsg('Your location wasn’t shared. Pick a town instead.'), { maximumAge: 6e5, timeout: 1e4 }); }}>Use my location</button>
        <p class="note">{msg || 'Straight-line distance, not driving distance.'}</p></div>}
    </fieldset>
  );
}
function Nearby({ id }: { id: string }) {
  const c = community(id)!, r = region(c.regionId)!;
  return <p>This may only mean no source covers {c.name} yet. <a href={`/region/${r.slug}/`}>See all of {r.name}</a>.</p>;
}
function chips(f: Filters, d: Filters, put: (x: Partial<Filters>) => void, fixed?: boolean): { label: string; off: () => void }[] {
  const out: { label: string; off: () => void }[] = [];
  if (f.q) out.push({ label: `“${f.q}”`, off: () => put({ q: '' }) });
  if (!fixed) { for (const x of f.regions) out.push({ label: regionName(x), off: () => put({ regions: f.regions.filter((y) => y !== x) }) }); for (const x of f.communities) out.push({ label: placeName(x) || x, off: () => put({ communities: f.communities.filter((y) => y !== x) }) }); }
  if (f.near) out.push({ label: `Within ${f.near.km} km of ${f.near.label}`, off: () => put({ near: undefined, sort: 'date' }) });
  if (f.when !== d.when) out.push({ label: f.when === 'custom' ? `${f.from ?? '…'} to ${f.to ?? 'any date'}` : RANGES.find(([k]) => k === f.when)![1], off: () => put({ when: d.when, from: undefined, to: undefined }) });
  for (const k of f.kinds) out.push({ label: kindsFor('event')[k] ?? kindsFor('attraction')[k] ?? kindsFor('stay')[k] ?? k, off: () => put({ kinds: f.kinds.filter((y) => y !== k) }) });
  if (f.cost !== 'any') out.push({ label: f.cost === 'free' ? 'Free' : 'Paid', off: () => put({ cost: 'any' }) });
  if (f.max != null) out.push({ label: `Up to CA$${f.max}`, off: () => put({ max: undefined }) });
  if (f.hideUnknown) out.push({ label: 'Known prices only', off: () => put({ hideUnknown: false }) });
  if (f.archived && !d.archived) out.push({ label: 'Archived shown', off: () => put({ archived: false }) });
  return out;
}
