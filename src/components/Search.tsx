import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Item, ItemType, JobItem, NewsItem } from '../lib/types.ts';
import { geo, getEvents, getJobs, getNews, getPlaces, placeName, region, useLoad, useNow } from '../lib/client.ts';
import { isOver, today } from '../lib/dates.ts';
import { norm } from '../lib/text.ts';
import { TYPE_MANY } from '../lib/taxonomy.ts';
import { ItemRow, JobRow, NewsRow } from './rows.tsx';
import { Failed } from './ui.tsx';

const LINK: Record<ItemType, string> = { event: '/events/', attraction: '/attractions/', dining: '/dining/', stay: '/stays/' };
/** All words must appear. A match at the start of the name ranks above one in the middle, then the venue or town. */
function rank(q: string, name: string, rest: string) { const n = norm(name), h = `${n} ${norm(rest)}`; if (!q.split(' ').every((w) => h.includes(w))) return 0; return n === q ? 5 : n.startsWith(q) ? 4 : ` ${n}`.includes(` ${q}`) ? 3 : n.includes(q) ? 2 : 1; }
const top = <T,>(l: T[], f: (x: T) => number) => l.map((x) => [f(x), x] as const).filter(([r]) => r).sort((a, b) => b[0] - a[0]).map(([, x]) => x);
export default function Search({ builtAt }: { builtAt: string }) {
  const [raw, setRaw] = useState(''), q = norm(raw), now = useNow(builtAt), day = today(now);
  useEffect(() => setRaw((new URLSearchParams(location.search).get('q') ?? '').slice(0, 80)), []);
  const l = useLoad(() => Promise.all([getEvents(), getPlaces(), getNews(), getJobs()]), [[], [], [], []] as [Item[], Item[], NewsItem[], JobItem[]]);
  const r = useMemo(() => {
    if (q.length < 2) return null; const [ev, pl, nw, jb] = l.data, item = (i: Item) => rank(q, i.title, `${i.venue ?? ''} ${placeName(i.communityId)} ${i.cuisine ?? ''}`), places = top(pl, item);
    return { towns: top(geo.communities, (c) => rank(q, c.name, (c.aliases ?? []).join(' '))), regions: top(geo.regions, (x) => rank(q, x.name, '')), event: top(ev.filter((e) => !isOver(e, now)), item), attraction: places.filter((p) => p.type === 'attraction'), dining: places.filter((p) => p.type === 'dining'), stay: places.filter((p) => p.type === 'stay'), news: top(nw, (n) => rank(q, n.title, `${n.publisher} ${n.communityIds.map(placeName).join(' ')}`)), jobs: top(jb.filter((j) => !j.closes || j.closes >= day), (j) => rank(q, j.title, `${j.employer} ${placeName(j.communityId)}`)) };
  }, [q, l.data, day]);
  const n = r ? r.towns.length + r.regions.length + r.event.length + r.attraction.length + r.dining.length + r.stay.length + r.news.length + r.jobs.length : 0, enc = encodeURIComponent(raw.trim());
  const head = (t: string, c: number, href: string) => <div class="sec-head"><h2>{t} <span class="n">{c}</span></h2>{c > 6 && <a href={href}>All {c}</a>}</div>;
  return (
    <>
      <form class="search-page" role="search" action="/search/" onSubmit={(e) => e.preventDefault()}><label class="sr" for="q">Search</label><input id="q" type="search" name="q" autoFocus value={raw} placeholder="A town, venue, event, restaurant, employer…" onInput={(e) => { setRaw(e.currentTarget.value); history.replaceState(null, '', e.currentTarget.value ? `?q=${encodeURIComponent(e.currentTarget.value)}` : location.pathname); }} /></form>
      <p class="results-count" role="status">{!r ? 'Type at least two letters.' : l.loading ? 'Searching…' : n ? `${n.toLocaleString('en-CA')} results` : `Nothing matches “${raw}”. Check the spelling, or try the town name.`}</p>
      {l.error && <Failed retry={l.retry} what="Listings" />}
      {r && !l.loading && <div class="found">
        {r.towns.length + r.regions.length > 0 && <section><div class="sec-head"><h2>Places</h2></div><ul class="town-list">{r.regions.map((x) => <li key={x.id}><a href={`/region/${x.slug}/`}>{x.name}</a> <small>Region</small></li>)}{r.towns.slice(0, 12).map((c) => <li key={c.id}><a href={`/community/${c.slug}/`}>{c.name}</a> <small>{region(c.regionId)?.name}</small></li>)}</ul></section>}
        {(['event', 'attraction', 'dining', 'stay'] as ItemType[]).map((t) => r[t].length > 0 && <section key={t}>{head(TYPE_MANY[t], r[t].length, `${LINK[t]}?q=${enc}`)}<ul class="rows">{r[t].slice(0, 6).map((i) => <ItemRow key={i.id} i={i} now={day} />)}</ul></section>)}
        {r.news.length > 0 && <section>{head('News', r.news.length, `/news/?q=${enc}`)}<ul class="rows">{r.news.slice(0, 6).map((x) => <NewsRow key={x.id} n={x} now={day} />)}</ul></section>}
        {r.jobs.length > 0 && <section>{head('Jobs', r.jobs.length, `/jobs/?q=${enc}`)}<ul class="rows">{r.jobs.slice(0, 6).map((j) => <JobRow key={j.id} j={j} now={day} />)}</ul></section>}
      </div>}
    </>
  );
}
