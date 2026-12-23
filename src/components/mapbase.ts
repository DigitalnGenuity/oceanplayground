import type { Map as GLMap, StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { geo } from '../lib/client.ts';

export type Bounds = [number, number, number, number];
export const NS: Bounds = [-66.4, 43.35, -59.7, 47.1];
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const dark = () => (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
export function palette() {
  return dark()
    ? { sea: '#0d2329', land: '#1b2a2f', water: '#0d2329', road: '#33474d', major: '#48626a', text: '#c9d5d5', halo: '#142024', event: '#f0917a', attraction: '#6fcabf', dining: '#e5c07a', stay: '#9db7f0', ink: '#10191d', cluster: '#dfe9e7', clusterText: '#10191d' }
    : { sea: '#cfe0e0', land: '#f7f6f2', water: '#cfe0e0', road: '#e0ded6', major: '#cbc7bb', text: '#33454b', halo: '#f7f6f2', event: '#c14f34', attraction: '#174f54', dining: '#8a5a00', stay: '#3f55a5', ink: '#ffffff', cluster: '#163c44', clusterText: '#ffffff' };
}
function style(p: ReturnType<typeof palette>): StyleSpecification {
  const o = location.origin, w = (a: number, b: number, c: number) => ['interpolate', ['exponential', 1.5], ['zoom'], 6, a, 11, b, 15, c] as never;
  return {
    version: 8, glyphs: `${o}/map/fonts/{fontstack}/{range}.pbf`,
    sources: {
      ns: { type: 'vector', url: `pmtiles://${o}/map/nova-scotia.pmtiles`, attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>, <a href="https://overturemaps.org/">Overture Maps</a>' },
      towns: { type: 'geojson', data: { type: 'FeatureCollection', features: geo.communities.filter((c) => c.lat != null).map((c) => ({ type: 'Feature', properties: { n: c.name, k: BIG.has(c.id) ? 0 : 1 }, geometry: { type: 'Point', coordinates: [c.lon!, c.lat!] } })) } },
    },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': p.sea } },
      { id: 'land', type: 'fill', source: 'ns', 'source-layer': 'land', paint: { 'fill-color': p.land } },
      { id: 'water', type: 'fill', source: 'ns', 'source-layer': 'water', paint: { 'fill-color': p.water } },
      { id: 'minor', type: 'line', source: 'ns', 'source-layer': 'minor', minzoom: 12, paint: { 'line-color': p.road, 'line-width': w(.3, .6, 4) } },
      { id: 'roads', type: 'line', source: 'ns', 'source-layer': 'roads', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['match', ['get', 'c'], 1, p.major, 2, p.major, p.road] as never, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 6, ['match', ['get', 'c'], 1, 1.1, .5], 11, ['match', ['get', 'c'], 1, 2.6, 2, 1.8, 1.2], 15, ['match', ['get', 'c'], 1, 9, 2, 8, 6]] as never } },
      { id: 'road-names', type: 'symbol', source: 'ns', 'source-layer': 'minor', minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'] as never, 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } },
      { id: 'road-names-main', type: 'symbol', source: 'ns', 'source-layer': 'roads', minzoom: 11.5, layout: { 'symbol-placement': 'line', 'text-field': ['coalesce', ['get', 'n'], ['get', 'r'], ''] as never, 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } },
      ...[0, 1].map((k) => ({ id: `towns-${k}`, type: 'symbol' as const, source: 'towns', minzoom: k ? 8.4 : 5.5, filter: ['==', ['get', 'k'], k] as never, layout: { 'text-field': ['get', 'n'] as never, 'text-font': ['Noto Sans Medium'], 'text-size': (k ? 12 : 13), 'text-anchor': 'top' as const, 'text-offset': [0, .7] as [number, number], 'text-padding': 6 }, paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.6 } })),
    ],
  };
}
const BIG = new Set(['halifax', 'sydney', 'truro', 'yarmouth', 'bridgewater', 'antigonish', 'amherst', 'kentville', 'digby', 'new-glasgow', 'port-hawkesbury', 'cheticamp', 'liverpool', 'shelburne', 'ingonish', 'guysborough', 'parrsboro', 'lunenburg', 'sheet-harbour', 'annapolis-royal', 'baddeck', 'windsor']);


let ready = false;
/** The basemap is a file on this site, so looking at the map sends nothing to a map company. */
export async function baseMap(box: HTMLElement, label: string, o: { bounds: Bounds; still?: boolean }) {
  const [ml, pm] = await Promise.all([import('maplibre-gl'), import('pmtiles'), import('maplibre-gl/dist/maplibre-gl.css')]);
  if (!ready) { ml.setWorkerUrl(workerUrl); ml.addProtocol('pmtiles', new pm.Protocol().tile); ready = true; }
  const map: GLMap = new ml.Map({ container: box, style: style(palette()), bounds: o.bounds, fitBoundsOptions: { padding: 16 }, minZoom: 4.6, maxZoom: 17, maxBounds: [-71, 40.5, -55, 49.5], attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false, fadeDuration: calm() ? 0 : 200, interactive: !o.still });
  map.touchZoomRotate.disableRotation();
  if (!o.still) map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
  map.getCanvas().setAttribute('aria-label', label);
  const refresh = () => { const t = new MutationObserver(() => map.setStyle(style(palette()))); t.observe(document.documentElement, { attributeFilter: ['data-theme'] }); return () => t.disconnect(); };
  return { map, palette, refresh };
}
