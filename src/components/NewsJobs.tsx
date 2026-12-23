import { useEffect, useMemo, useState } from 'preact/hooks';
import type { JobItem, NewsItem } from '../lib/types.ts';
import { geo, getJobs, getNews, placeName, useLoad, useNow, useReady, useStore } from '../lib/client.ts';
import { inPlace } from '../lib/filters.ts';
import { today } from '../lib/dates.ts';
import { norm, plural } from '../lib/text.ts';
import { SECTORS, TOPICS } from '../lib/taxonomy.ts';
import { Failed } from './ui.tsx';
import { JobRow, NewsRow } from './rows.tsx';

const id = /^[a-z0-9-]{1,60}$/;
function useQuery(kind: string) {
  const [f, set] = useState({ q: '', where: '', kind: '', wide: true, pay: false });
  useEffect(() => { const p = new URLSearchParams(location.search), w = p.get('where') ?? '', n = w.replace(/^[cr]:/, ''); set({ q: (p.get('q') ?? '').slice(0, 80), where: w === 'mine' || id.test(n) ? w : '', kind: p.get(kind) ?? '', wide: p.get('wide') !== '0', pay: p.get('pay') === '1' }); }, []);
  const put = (x: Partial<typeof f>) => { const n = { ...f, ...x }; set(n); const p = new URLSearchParams(); if (n.q) p.set('q', n.q); if (n.where) p.set('where', n.where); if (n.kind) p.set(kind, n.kind); if (!n.wide) p.set('wide', '0'); if (n.pay) p.set('pay', '1'); history.replaceState(null, '', location.pathname + (p.size ? `?${p}` : '')); };
  return [f, put] as const;
}
function Where({ value, put, mine }: { value: string; put: (v: string) => void; mine: boolean }) {
  return <label>Where<select value={value} onChange={(e) => put(e.currentTarget.value)}><option value="">All of Nova Scotia</option>{mine && <option value="mine">Communities I follow</option>}<optgroup label="Regions">{geo.regions.map((r) => <option key={r.id} value={`r:${r.id}`}>{r.name}</option>)}</optgroup><optgroup label="Communities">{geo.communities.map((c) => <option key={c.id} value={`c:${c.id}`}>{c.name}</option>)}</optgroup></select></label>;
}
const scope = (w: string, s: { communities: string[]; regions: string[] }) => (w === 'mine' ? [s.communities, s.regions] : w.startsWith('c:') ? [[w.slice(2)], []] : w.startsWith('r:') ? [[], [w.slice(2)]] : [[], []]) as [string[], string[]];
export const newsIn = (n: NewsItem, c: string[], r: string[]) => (!c.length && !r.length) || n.communityIds.some((x) => inPlace({ communityId: x, regionId: geo.communities.find((g) => g.id === x)?.regionId }, c, r));

export function NewsList({ builtAt, initial, total }: { builtAt: string; initial: NewsItem[]; total: number }) {
  const s = useStore(), ready = useReady(), day = today(useNow(builtAt)), [f, put] = useQuery('topic'), [show, setShow] = useState(30), l = useLoad(getNews, initial);
  const [c, r] = scope(f.where, s), local = !!(c.length || r.length);
  const hits = useMemo(() => l.data.filter((n) => (!f.kind || n.topic === f.kind) && (!f.q || norm(f.q).split(' ').every((w) => norm(`${n.title} ${n.summary ?? ''} ${n.publisher} ${n.communityIds.map(placeName).join(' ')}`).includes(w)))), [l.data, f.q, f.kind]);
  const near = hits.filter((n) => newsIn(n, c, r)), wide = local ? hits.filter((n) => !n.communityIds.length) : [];
  return (
    <div class="browser">
      <form class="filters open flat" role="search" onSubmit={(e) => e.preventDefault()}><label class="f-q">Search<input type="search" value={f.q} onInput={(e) => put({ q: e.currentTarget.value })} placeholder="Headline, town or publisher" /></label><Where value={f.where} put={(v) => put({ where: v })} mine={s.communities.length + s.regions.length > 0} /><label>Topic<select value={f.kind} onChange={(e) => put({ kind: e.currentTarget.value })}><option value="">All topics</option>{TOPICS.map((t) => <option key={t}>{t}</option>)}</select></label></form>
      <div class="results"><div class="results-bar"><p role="status"><strong>{plural(ready && !l.loading ? near.length : total, 'story', 'stories')}</strong></p></div>
        {l.error ? <Failed retry={l.retry} what="News" /> : <>{near.length ? <ul class="rows">{near.slice(0, show).map((n) => <NewsRow key={n.id} n={n} now={day} />)}</ul> : !l.loading && <p class="empty">No recent stories name {local ? 'this area' : 'that'}.</p>}{near.length > show && <button type="button" class="btn more" onClick={() => setShow(show + 30)}>Show more</button>}
          {wide.length > 0 && <section class="day"><h2 class="day-h">Province-wide</h2><ul class="rows">{wide.slice(0, 15).map((n) => <NewsRow key={n.id} n={n} now={day} />)}</ul></section>}</>}</div>
    </div>
  );
}
export function JobsList({ builtAt, initial, total }: { builtAt: string; initial: JobItem[]; total: number }) {
  const s = useStore(), ready = useReady(), day = today(useNow(builtAt)), [f, put] = useQuery('sector'), [show, setShow] = useState(30), l = useLoad(getJobs, initial);
  const [c, r] = scope(f.where, s);
  const hits = l.data.filter((j) => (!j.closes || j.closes >= day) && inPlace(j, c, r) && (!f.kind || j.sector === f.kind) && (!f.pay || j.pay) && (!f.q || norm(f.q).split(' ').every((w) => norm(`${j.title} ${j.employer} ${placeName(j.communityId)}`).includes(w))));
  return (
    <div class="browser">
      <form class="filters open flat" role="search" onSubmit={(e) => e.preventDefault()}><label class="f-q">Search<input type="search" value={f.q} onInput={(e) => put({ q: e.currentTarget.value })} placeholder="Job title or employer" /></label><Where value={f.where} put={(v) => put({ where: v })} mine={s.communities.length + s.regions.length > 0} /><label>Type of work<select value={f.kind} onChange={(e) => put({ kind: e.currentTarget.value })}><option value="">All types</option>{SECTORS.map((t) => <option key={t}>{t}</option>)}</select></label><label class="check"><input type="checkbox" checked={f.pay} onChange={(e) => put({ pay: e.currentTarget.checked })} />Pay listed</label></form>
      <div class="results"><div class="results-bar"><p role="status"><strong>{plural(ready && !l.loading ? hits.length : total, 'job')}</strong></p></div>
        {l.error ? <Failed retry={l.retry} what="Jobs" /> : hits.length ? <><ul class="rows">{hits.slice(0, show).map((j) => <JobRow key={j.id} j={j} now={day} />)}</ul>{hits.length > show && <button type="button" class="btn more" onClick={() => setShow(show + 30)}>Show more</button>}</> : <p class="empty">No current postings match. {f.where && <button type="button" class="link" onClick={() => put({ where: '' })}>Look across Nova Scotia</button>}</p>}</div>
    </div>
  );
}
