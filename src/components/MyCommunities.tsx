import { useEffect, useState } from 'preact/hooks';
import type { Item, JobItem, NewsItem } from '../lib/types.ts';
import { community, geo, getEvents, getJobs, getNews, getPlaces, store, useLoad, useNow, useReady, useStore } from '../lib/client.ts';
import { inPlace, matches, NO_FILTERS, sortItems } from '../lib/filters.ts';
import { nearby } from '../lib/geo.ts';
import { RANGES, today, type RangeKey } from '../lib/dates.ts';
import { plural } from '../lib/text.ts';
import { CommunityPicker, Following, type Counts } from './Communities.tsx';
import { EventDays, ItemRow, JobRow, NewsRow } from './rows.tsx';
import { newsIn } from './NewsJobs.tsx';
import { Failed } from './ui.tsx';

const none: [Item[], NewsItem[], JobItem[], Item[]] = [[], [], [], []];
export default function MyCommunities({ builtAt, counts }: { builtAt: string; counts: Counts }) {
  const s = useStore(), ready = useReady(), now = useNow(builtAt), day = today(now), [when, setWhen] = useState<RangeKey>('30'), [edit, setEdit] = useState(false), [near, setNear] = useState(false), [show, setShow] = useState(12);
  const l = useLoad(() => Promise.all([getEvents(), getNews(), getJobs(), getPlaces()]), none);
  useEffect(() => store().update((x) => (x.mode === 'communities' ? x : { ...x, mode: 'communities' })), []);
  const n = s.communities.length + s.regions.length;
  // Choosing the first town must not close the picker while someone is still choosing.
  useEffect(() => { if (ready && !n && !store().get().communities.length && !store().get().regions.length) setEdit(true); }, [ready, n]);
  if (!ready) return <p class="empty">Loading your communities…</p>;
  const c = near ? [...new Set([...s.communities, ...s.communities.flatMap((id) => { const x = community(id); return x ? nearby(x, geo.communities, 5, 25).map((y) => y.community.id) : []; })])] : s.communities, r = s.regions;
  const [ev, news, jobs, places] = l.data, names = () => '';
  const mine = ev.filter((i) => matches(i, { ...NO_FILTERS, communities: c, regions: r }, names, now)), events = sortItems(mine.filter((i) => matches(i, { ...NO_FILTERS, when }, names, now)), { sort: 'date', archived: false }, day);
  const local = news.filter((x) => newsIn(x, c, r)), wide = news.filter((x) => !x.communityIds.length), work = jobs.filter((j) => inPlace(j, c, r) && (!j.closes || j.closes >= day)), things = places.filter((p) => p.type === 'attraction' && inPlace(p, c, r));
  const q = new URLSearchParams(); if (c.length) q.set('communities', c.join(',')); if (r.length) q.set('regions', r.join(','));
  const newest = local.slice(0, 6);
  return (
    <>
      <Migrated />
      {n ? <div class="mine-head"><Following /><div class="mine-tools"><button type="button" class="btn" aria-expanded={edit} onClick={() => setEdit(!edit)}>{edit ? 'Done' : 'Add or change'}</button>{s.communities.length > 0 && <label class="check"><input type="checkbox" checked={near} onChange={(e) => setNear(e.currentTarget.checked)} />Include places within 25 km</label>}</div></div> : <p class="lead">Pick the places you care about: home, work, where family live. They are saved in this browser, with no account.</p>}
      {(edit || !n) && <CommunityPicker counts={counts} />}
      {!n ? null : l.error ? <Failed retry={l.retry} what="Your listings" /> : l.loading ? <p class="empty">Loading your communities…</p> : (
        <div class="dash">
          <section class="dash-main" aria-labelledby="h-ev"><div class="sec-head"><h2 id="h-ev">Upcoming events</h2><label class="sort"><span class="sr">When</span><select value={when} onChange={(e) => { setWhen(e.currentTarget.value as RangeKey); setShow(12); }}>{RANGES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label></div>
            {events.length ? <><EventDays items={events.slice(0, show)} now={day} />{events.length > show && <button type="button" class="btn more" onClick={() => setShow(show + 20)}>Show {Math.min(20, events.length - show)} more</button>}</> : <div class="empty"><p>{mine.length ? `Nothing in this period. ${plural(mine.length, 'event')} later on.` : 'No events listed here right now. Smaller places often have gaps in coverage.'}</p>{mine.length ? <button type="button" class="btn" onClick={() => setWhen('all')}>Show all upcoming</button> : !near && s.communities.length > 0 && <button type="button" class="btn" onClick={() => setNear(true)}>Include places within 25 km</button>}</div>}
            <p class="sec-links"><a href={`/events/?${q}`}>All events here</a><a href={`/events/?${q}&archived=1`}>Archived events</a><a href={`/map/?${q}&types=event`}>On the map</a></p></section>
          <div class="dash-side">
            <section aria-labelledby="h-nw"><h2 id="h-nw">Local news</h2>{newest.length ? <ul class="rows">{newest.map((x) => <NewsRow key={x.id} n={x} now={day} />)}</ul> : <p class="empty">No recent stories name these communities.</p>}{wide.length > 0 && <details><summary>Province-wide stories ({wide.length})</summary><ul class="rows">{wide.slice(0, 6).map((x) => <NewsRow key={x.id} n={x} now={day} />)}</ul></details>}<p class="sec-links"><a href="/news/?where=mine">More news</a></p></section>
            <section aria-labelledby="h-jb"><h2 id="h-jb">Who’s hiring nearby</h2>{work.length ? <ul class="rows">{work.slice(0, 6).map((j) => <JobRow key={j.id} j={j} now={day} />)}</ul> : <p class="empty">No current postings in these communities.</p>}<p class="sec-links"><a href="/jobs/?where=mine">{work.length > 6 ? `All ${work.length} jobs` : 'Job search'}</a></p></section>
            {things.length > 0 && <section aria-labelledby="h-th"><h2 id="h-th">Things to do nearby</h2><ul class="rows">{things.slice(0, 5).map((i) => <ItemRow key={i.id} i={i} now={day} />)}</ul><p class="sec-links"><a href={`/attractions/?${q}`}>All {things.length} attractions</a></p></section>}
          </div>
        </div>
      )}
    </>
  );
}
function Migrated() {
  const m = useStore().migrated;
  if (!m || m.seen || !(m.followed + m.saved + m.unmatchedPlaces.length)) return null;
  return <div class="notice"><p>Your picks from the old site came with you: {plural(m.followed, 'community', 'communities')} and {plural(m.saved, 'saved event')}, now in <a href="/favourites/">Favourites</a>.{m.unmatchedPlaces.length > 0 && ` We couldn’t match ${m.unmatchedPlaces.join(', ')}.`}</p><button type="button" class="btn" onClick={() => store().update((s) => ({ ...s, migrated: { ...s.migrated!, seen: true } }))}>Got it</button></div>;
}
/** Home page module. */
export function AroundYou({ builtAt }: { builtAt: string }) {
  const s = useStore(), ready = useReady(), now = useNow(builtAt), day = today(now), n = s.communities.length + s.regions.length, l = useLoad(() => (n ? Promise.all([getEvents(), getNews(), getJobs()]) : Promise.resolve([[], [], []] as [Item[], NewsItem[], JobItem[]])), [[], [], []] as [Item[], NewsItem[], JobItem[]], [n > 0]);
  if (!ready || !n) return <div class="around"><h2>Around your community</h2><p>Follow your town, and the others that matter to you, for local events, news and jobs in one place.</p><CommunityPicker short /><p class="sec-links"><a href="/communities/">Browse all communities</a></p></div>;
  const ev = sortItems(l.data[0].filter((i) => matches(i, { ...NO_FILTERS, communities: s.communities, regions: s.regions }, () => '', now)), { sort: 'date', archived: false }, day);
  return <div class="around"><h2>Around your communities</h2><Following />{!l.loading && <><p class="meta"><span>{plural(ev.length, 'upcoming event')}</span><span>{plural(l.data[1].filter((x) => newsIn(x, s.communities, s.regions)).length, 'recent story', 'recent stories')}</span><span>{plural(l.data[2].filter((j) => inPlace(j, s.communities, s.regions) && (!j.closes || j.closes >= day)).length, 'job')}</span></p><ul class="rows">{ev.slice(0, 4).map((i) => <ItemRow key={i.id} i={i} now={day} />)}</ul></>}<p><a class="btn btn-primary" href="/my-communities/">Open My Communities</a></p></div>;
}
