import { useEffect, useRef, useState } from 'preact/hooks';
import type { Map as GLMap, GeoJSONSource, MapGeoJSONFeature } from 'maplibre-gl';
import { baseMap, calm as isCalm, NS, type Bounds } from './mapbase.ts';
import type { Item } from '../lib/types.ts';
import { where } from '../lib/client.ts';
import { fmtWhen, today } from '../lib/dates.ts';
import { itemUrl, kindLabel, TYPE_MANY } from '../lib/taxonomy.ts';
import { priceLabel } from '../lib/price.ts';
import { AddButton, Icon, Photo, PriceTag, SaveButton } from './ui.tsx';
import { Status } from './rows.tsx';

export type { Bounds } from './mapbase.ts';
const spot = (f: MapGeoJSONFeature) => (f.geometry as unknown as { coordinates: [number, number] }).coordinates;
const SHAPES = { event: '●', attraction: '◆', dining: '■', stay: '▲' } as const;

/** Shape as well as colour tells the types apart. */
function pin(type: Item['type'], fill: string, ring: string, faded: boolean, scale = 2) {
  const s = 26 * scale, c = document.createElement('canvas'); c.width = c.height = s;
  const x = c.getContext('2d')!, m = s / 2, r = 8.2 * scale; x.globalAlpha = faded ? .55 : 1;
  x.beginPath();
  if (type === 'event') x.arc(m, m, r, 0, 7);
  else if (type === 'attraction') { x.moveTo(m, m - r * 1.25); x.lineTo(m + r * 1.25, m); x.lineTo(m, m + r * 1.25); x.lineTo(m - r * 1.25, m); x.closePath(); }
  else if (type === 'dining') x.rect(m - r * .9, m - r * .9, r * 1.8, r * 1.8);
  else { x.moveTo(m, m - r * 1.2); x.lineTo(m + r * 1.2, m + r * .95); x.lineTo(m - r * 1.2, m + r * .95); x.closePath(); }
  x.lineJoin = 'round'; x.lineWidth = 3.6 * scale; x.strokeStyle = ring; x.stroke(); x.fillStyle = fill; x.fill();
  return x.getImageData(0, 0, s, s);
}
const fc = (items: Item[]) => ({ type: 'FeatureCollection' as const, features: items.filter((i) => i.lat != null).map((i) => ({ type: 'Feature' as const, properties: { id: i.id, t: `${i.type}${i.archived ? '-old' : ''}` }, geometry: { type: 'Point' as const, coordinates: [i.lon!, i.lat!] } })) });

interface Props { items: Item[]; selected?: string; onSelect?: (id?: string) => void; onArea?: (b: Bounds) => void; fit?: number; route?: boolean; label: string; view?: string }
export default function MapView({ items, selected, onSelect, onArea, fit = 0, route, label, view }: Props) {
  const box = useRef<HTMLDivElement>(null), map = useRef<GLMap | null>(null), now = today();
  const byId = useRef(new Map<string, Item>()); byId.current = new Map(items.map((i) => [i.id, i]));
  const latest = useRef(items); latest.current = items;
  const sel = selected ? byId.current.get(selected) : undefined, selNow = useRef(sel); selNow.current = sel;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading'), [group, setGroup] = useState<Item[]>([]), [moved, setMoved] = useState<Bounds | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; items: Item[]; more: number } | null>(null), hide = useRef<ReturnType<typeof setTimeout>>(undefined), tipKey = useRef('');
  const hold = () => clearTimeout(hide.current), drop = () => { clearTimeout(hide.current); hide.current = setTimeout(() => { tipKey.current = ''; setTip(null); }, 280); };
  const selRef = useRef(onSelect); selRef.current = onSelect;

  useEffect(() => {
    let dead = false, off = () => {};
    (async () => {
      if (dead || !box.current) return;
      const calm = isCalm(), saved = view ? (() => { try { return JSON.parse(sessionStorage.getItem(view) ?? 'null'); } catch { return null; } })() : null;
      const { map: m, palette, refresh } = await baseMap(box.current, label, { bounds: NS });
      if (dead) { m.remove(); return; }
      if (saved && Array.isArray(saved.c)) m.jumpTo({ center: saved.c, zoom: saved.z });
      map.current = m;
      const layers = () => {
        const p = palette();
        for (const t of ['event', 'attraction', 'dining', 'stay'] as const) for (const old of [false, true]) { const id = `${t}${old ? '-old' : ''}`, img = pin(t, p[t], p.ink, old); if (m.hasImage(id)) m.updateImage(id, img); else m.addImage(id, img, { pixelRatio: 2 }); }
        // Clustering never switches off, so items at one address always show a count and open as a list.
        m.addSource('pts', { type: 'geojson', data: fc(latest.current), cluster: !route, clusterRadius: 38, clusterMaxZoom: 22, maxzoom: 23 });
        if (route) { m.addSource('line', { type: 'geojson', data: line(latest.current) }); m.addLayer({ id: 'line', type: 'line', source: 'line', paint: { 'line-color': p.attraction, 'line-width': 2, 'line-dasharray': [1.5, 1.8] } }); }
        m.addLayer({ id: 'clusters', type: 'circle', source: 'pts', filter: ['has', 'point_count'], paint: { 'circle-color': p.cluster, 'circle-radius': ['step', ['get', 'point_count'], 14, 10, 17, 50, 21, 200, 26], 'circle-stroke-color': p.ink, 'circle-stroke-width': 1.5 } });
        m.addLayer({ id: 'counts', type: 'symbol', source: 'pts', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Medium'], 'text-size': 13, 'text-allow-overlap': true }, paint: { 'text-color': p.clusterText } });
        m.addSource('sel', { type: 'geojson', data: fc([]) }); m.addLayer({ id: 'sel', type: 'circle', source: 'sel', paint: { 'circle-radius': 17, 'circle-color': p.cluster, 'circle-opacity': .18, 'circle-stroke-color': p.cluster, 'circle-stroke-width': 2 } });
        m.addLayer({ id: 'pts', type: 'symbol', source: 'pts', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['get', 't'], 'icon-allow-overlap': true } });
        m.addLayer({ id: 'sel-pin', type: 'symbol', source: 'sel', layout: { 'icon-image': ['get', 't'], 'icon-allow-overlap': true } });
        if (selNow.current) (m.getSource('sel') as GeoJSONSource).setData(fc([selNow.current]));
        if (route) m.addLayer({ id: 'nums', type: 'symbol', source: 'pts', layout: { 'text-field': ['to-string', ['+', ['coalesce', ['get', 'n'], 0], 1]], 'text-font': ['Noto Sans Medium'], 'text-size': 13, 'text-variable-anchor': ['bottom', 'right', 'left', 'top'], 'text-radial-offset': 1 }, paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 2 } });
      };
      m.on('style.load', () => { layers(); if (!dead) setState('ready'); });
      m.on('error', (e) => { if (!m.isStyleLoaded() && /webgl|style/i.test(String(e.error?.message))) setState('failed'); });
      const inside = async (f: MapGeoJSONFeature, max = 200): Promise<Item[]> => (f.properties.cluster ? (await (m.getSource('pts') as GeoJSONSource).getClusterLeaves(f.properties.cluster_id, max, 0)).map((l) => l.properties!.id as string) : [f.properties.id as string]).flatMap((id) => byId.current.get(id) ?? []);
      const at = (pt: { x: number; y: number }) => m.queryRenderedFeatures([[pt.x - 5, pt.y - 5], [pt.x + 5, pt.y + 5]] as never, { layers: ['clusters', 'pts'] });
      m.on('click', async (e) => {
        const f = at(e.point); setTip(null);
        if (!f.length) { setGroup([]); selRef.current?.(undefined); return; }
        const c = f.find((x) => x.properties.cluster);
        if (c) {
          const z = await (m.getSource('pts') as GeoJSONSource).getClusterExpansionZoom(c.properties.cluster_id);
          if (z <= 15.5) { m.easeTo({ center: spot(c), zoom: z + .3, duration: calm ? 0 : 450 }); return; }
          setGroup(await inside(c)); selRef.current?.(undefined); return;
        }
        const all = [...new Map((await Promise.all(f.map((x) => inside(x)))).flat().map((i) => [i.id, i])).values()];
        if (all.length > 1) { setGroup(all); selRef.current?.(undefined); } else { setGroup([]); selRef.current?.(all[0]?.id); }
      });
      m.on('mousemove', async (e) => {
        const f = at(e.point)[0]; m.getCanvas().style.cursor = f ? 'pointer' : '';
        if (!f) { if (tipKey.current) { tipKey.current = ''; drop(); } return; }
        const key = String(f.properties.cluster_id ?? f.properties.id); hold();
        if (key === tipKey.current) return;
        tipKey.current = key; const l = await inside(f, 5), n = Number(f.properties.point_count ?? 1);
        if (tipKey.current !== key) return;
        const [lng, lat] = spot(f), q = m.project([lng, lat]);
        setTip({ x: q.x, y: q.y, items: l, more: n - l.length });
      });
      m.on('movestart', () => { tipKey.current = ''; setTip(null); });
      m.on('moveend', (e) => { const b = m.getBounds(); if (view) sessionStorage.setItem(view, JSON.stringify({ c: m.getCenter().toArray(), z: m.getZoom() })); if ((e as { originalEvent?: unknown }).originalEvent) setMoved([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]); });
      const theme = refresh();
      const size = new ResizeObserver(() => m.resize()); size.observe(box.current);
      off = () => { theme(); size.disconnect(); m.remove(); };
      (box.current as unknown as { _map: GLMap })._map = m;
    })().catch(() => !dead && setState('failed'));
    return () => { dead = true; off(); map.current = null; };
  }, []);

  useEffect(() => {
    if (state !== 'ready') return;
    const m = map.current!, d = fc(items); if (route) d.features.forEach((f, n) => Object.assign(f.properties, { n }));
    (m.getSource('pts') as GeoJSONSource | undefined)?.setData(d); if (route) (m.getSource('line') as GeoJSONSource | undefined)?.setData(line(items));
    setGroup((g) => g.filter((i) => byId.current.has(i.id)));
  }, [items, state]);
  useEffect(() => {
    if (state !== 'ready') return;
    const l = items.filter((i) => i.lat != null), m = map.current!;
    if (!fit && !route) return;
    if (!l.length) { m.fitBounds(NS, { padding: 16, duration: 0 }); return; }
    const x = l.map((i) => i.lon!), y = l.map((i) => i.lat!);
    m.fitBounds([Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)], { padding: 56, maxZoom: 13, duration: 0 }); setMoved(null);
  }, [fit, state, route && items.length]);
  useEffect(() => {
    if (state !== 'ready') return;
    const m = map.current!; (m.getSource('sel') as GeoJSONSource | undefined)?.setData(fc(sel ? [sel] : []));
    if (sel?.lat == null) return;
    setGroup([]);
    const p = m.project([sel.lon!, sel.lat!]), b = box.current!.getBoundingClientRect(), out = p.x < 40 || p.y < 40 || p.x > b.width - 40 || p.y > b.height * .6;
    if (out || m.getZoom() < 8.5) m.easeTo({ center: [sel.lon!, sel.lat!], zoom: Math.max(m.getZoom(), sel.approx ? 11 : 13), offset: [0, -60], duration: isCalm() ? 0 : 500 });
  }, [selected, state, !!sel]);

  const types = [...new Set(items.map((i) => i.type))];
  return (
    <div class="map" onKeyDown={(e) => { if (e.key === 'Escape') { setTip(null); setGroup([]); onSelect?.(undefined); } }}>
      <div class="map-canvas" ref={box} />
      {state === 'loading' && <p class="map-msg">Loading map…</p>}
      {state === 'failed' && <div class="map-msg" role="alert"><p>The map can’t be shown in this browser. Everything on it is in the list.</p></div>}
      {state === 'ready' && !route && types.length > 1 && <ul class="legend">{types.map((t) => <li key={t}><span class={`dot dot-${t}`} aria-hidden="true">{SHAPES[t]}</span>{TYPE_MANY[t]}</li>)}</ul>}
      {state === 'ready' && !route && <div class="map-tools">{moved && onArea && <button type="button" class="btn" onClick={() => { onArea(moved); setMoved(null); }}>Search this area</button>}<button type="button" class="btn" onClick={() => { map.current!.fitBounds(NS, { padding: 16, duration: 0 }); setMoved(null); }}>All of Nova Scotia</button></div>}
      {tip && <div class="tip" style={{ left: `${tip.x}px`, top: `${tip.y}px` }} onPointerEnter={hold} onPointerLeave={drop}>
        {tip.items.length === 1 && tip.more === 0 ? <TipOne i={tip.items[0]!} now={now} /> : <ul>{tip.items.map((i) => <li key={i.id}><button type="button" onClick={() => { setTip(null); onSelect?.(i.id); }}>{i.title}</button></li>)}{tip.more > 0 && <li class="meta">and {tip.more} more. Click to open.</li>}</ul>}
      </div>}
      {group.length > 0 && <div class="sheet" role="region" aria-label={`${group.length} listings here`}><SheetHead title={`${group.length} listings here`} close={() => setGroup([])} /><ul class="pick">{group.map((i) => <li key={i.id}><button type="button" onClick={() => { setGroup([]); onSelect?.(i.id); }}><span>{i.title}</span><small>{i.type === 'event' ? fmtWhen(i, now) : kindLabel(i.type, i.kind, i.cuisine)}{i.approx ? ' (approximate spot)' : ''}</small></button></li>)}</ul></div>}
      {sel && group.length === 0 && <div class="sheet" role="region" aria-label={sel.title} aria-live="polite">
        <SheetHead title={sel.title} href={itemUrl(sel)} close={() => onSelect?.(undefined)} />
        {sel.image && <Photo id={sel.image} sizes="360px" wide />}
        <p class="meta"><Status i={sel} />{sel.start && <span class="when">{fmtWhen(sel, now)}</span>}{sel.venue && <span>{sel.venue}</span>}<span>{where(sel)}</span><span>{kindLabel(sel.type, sel.kind, sel.cuisine)}</span></p>
        {sel.archived && <p class="note">This event has ended.</p>}{sel.approx && <p class="note">Pin shows {where(sel)}, not the exact address.</p>}
        <PriceTag price={sel.price} />
        <div class="actions-wide"><AddButton item={sel} label /><SaveButton item={sel} label /><a class="btn" href={itemUrl(sel)}>Details</a></div>
      </div>}
    </div>
  );
}
const line = (items: Item[]) => ({ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: items.filter((i) => i.lat != null).map((i) => [i.lon!, i.lat!]) } });
const SheetHead = ({ title, href, close }: { title: string; href?: string; close: () => void }) => <div class="sheet-head"><h2>{href ? <a href={href}>{title}</a> : title}</h2><button type="button" class="icon-btn" onClick={close}><Icon name="close" /><span class="sr">Close</span></button></div>;
const TipOne = ({ i, now }: { i: Item; now: string }) => <><strong>{i.title}</strong><span>{i.type === 'event' ? fmtWhen(i, now) : kindLabel(i.type, i.kind, i.cuisine)}, {where(i)}</span>{i.price.state !== 'unknown' && <span>{priceLabel(i.price)}</span>}</>;
