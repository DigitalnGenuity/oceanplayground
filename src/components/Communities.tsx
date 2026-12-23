import { lazy, Suspense } from 'preact/compat';
import { useMemo, useState } from 'preact/hooks';
import { geo, placeName, regionName, store, toast, useReady, useStore } from '../lib/client.ts';
import { norm } from '../lib/text.ts';
import { Icon } from './ui.tsx';

const FollowMap = lazy(() => import('./FollowMap.tsx'));
export type Counts = Record<string, { events: number; places: number; news: number; jobs: number }>;

/** Search, list and map, all writing to the one follow setting. */
export function CommunityPicker({ counts, short }: { counts?: Counts; short?: boolean }) {
  const s = useStore(), [q, setQ] = useState(''), [map, setMap] = useState(false), ready = useReady(), k = norm(q);
  const hit = useMemo(() => geo.communities.filter((c) => !k || [c.name, c.county, regionName(c.regionId), ...(c.aliases ?? [])].some((n) => norm(n).includes(k))), [k]);
  const box = (kind: 'communities' | 'regions', id: string, name: string, extra?: string) => <label class="follow" key={kind + id}><input type="checkbox" checked={s[kind].includes(id)} onChange={() => store().toggle(kind, id)} /><span>{name}{extra && <small>{extra}</small>}</span></label>;
  return (
    <div class="picker">
      <div class="picker-top"><label>Find a community<input type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} placeholder="Falmouth, Chéticamp, Kings…" /></label><button type="button" class="btn" aria-pressed={map} onClick={() => setMap(!map)}><Icon name="map" />{map ? 'Hide map' : 'Choose on a map'}</button></div>
      <p class="sr" role="status">{k ? `${hit.length} communities match` : ''}</p>
      {map && ready && <div class="map-wrap follow-map"><Suspense fallback={<p class="map-msg">Loading map…</p>}><FollowMap /></Suspense></div>}
      {(!short || k) && geo.regions.map((r) => {
        const l = hit.filter((c) => c.regionId === r.id);
        return l.length ? <fieldset key={r.id} class="region-pick"><legend><a href={`/region/${r.slug}/`}>{r.name}</a></legend>{!k && box('regions', r.id, `All of ${r.name}`, 'Follow the whole region')}<div class="follow-grid">{l.map((c) => <div class="follow-row" key={c.id}>{box('communities', c.id, c.name, counts?.[c.id]?.events ? `${counts[c.id]!.events} upcoming` : undefined)}{!short && <a href={`/community/${c.slug}/`} aria-label={`${c.name} page`}>Page</a>}</div>)}</div></fieldset> : null;
      })}
      {k && !hit.length && <p class="empty">No community matches “{q}”. Try a nearby town or a county.</p>}
    </div>
  );
}
export function Following() {
  const s = useStore(), n = s.communities.length + s.regions.length;
  if (!n) return null;
  const chip = (kind: 'communities' | 'regions', id: string) => { const name = kind === 'regions' ? regionName(id) : placeName(id); return name ? <li key={kind + id}><button type="button" onClick={() => store().toggle(kind, id)}>{kind === 'regions' ? `All of ${name}` : name}<Icon name="close" /><span class="sr">Stop following</span></button></li> : null; };
  return <ul class="chips" aria-label="Communities you follow">{s.regions.map((x) => chip('regions', x))}{s.communities.map((x) => chip('communities', x))}<li><button type="button" class="link" onClick={() => { const was = { communities: s.communities, regions: s.regions }; store().update((x) => ({ ...x, communities: [], regions: [] })); toast({ text: 'Stopped following everything', undo: () => store().update((x) => ({ ...x, ...was })) }); }}>Clear all</button></li></ul>;
}
export default function CommunitiesPage({ counts }: { counts: Counts }) { return <><Following /><CommunityPicker counts={counts} /></>; }
