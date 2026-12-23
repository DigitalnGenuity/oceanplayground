import { useEffect, useRef, useState } from 'preact/hooks';
import { geo, store } from '../lib/client.ts';
import { baseMap, NS } from './mapbase.ts';

/** Click a town to follow or unfollow it. The checklist below does the same without a map. */
export default function FollowMap() {
  const box = useRef<HTMLDivElement>(null), [bad, setBad] = useState(false);
  useEffect(() => {
    let off = () => {}, dead = false;
    baseMap(box.current!, 'Map of communities. The checklist below does the same thing.', { bounds: NS }).then(({ map, palette, refresh }) => {
      if (dead) { map.remove(); return; }
      const data = () => { const s = new Set(store().get().communities); return { type: 'FeatureCollection' as const, features: geo.communities.filter((c) => c.lat != null).map((c) => ({ type: 'Feature' as const, properties: { id: c.id, on: s.has(c.id) }, geometry: { type: 'Point' as const, coordinates: [c.lon!, c.lat!] } })) }; };
      const add = () => { const p = palette(); map.addSource('c', { type: 'geojson', data: data() }); map.addLayer({ id: 'c', type: 'circle', source: 'c', paint: { 'circle-radius': ['case', ['get', 'on'], 9, 6], 'circle-color': ['case', ['get', 'on'], p.attraction, p.halo], 'circle-stroke-color': p.attraction, 'circle-stroke-width': 2 } }); };
      map.on('style.load', add); const themed = refresh();
      map.on('click', 'c', (e) => store().toggle('communities', String(e.features![0]!.properties.id)));
      map.on('mouseenter', 'c', () => { map.getCanvas().style.cursor = 'pointer'; }); map.on('mouseleave', 'c', () => { map.getCanvas().style.cursor = ''; });
      const un = store().subscribe(() => (map.getSource('c') as { setData(d: unknown): void } | undefined)?.setData(data()));
      off = () => { un(); themed(); map.remove(); };
    }).catch(() => setBad(true));
    return () => { dead = true; off(); };
  }, []);
  return <div class="map"><div class="map-canvas" ref={box} />{bad && <p class="map-msg">The map can’t be shown in this browser. Use the list below.</p>}</div>;
}
