import type { Item, JobItem, NewsItem } from '../lib/types.ts';
import { ago, fmtDay, fmtShort, fmtTime, fmtWhen, today, daysBetween, addDays } from '../lib/dates.ts';
import { itemUrl, kindLabel } from '../lib/taxonomy.ts';
import { community, placeName, regionName, where } from '../lib/client.ts';
import { AddButton, Icon, MapLink, Photo, PriceTag, SaveButton } from './ui.tsx';

const Actions = ({ item }: { item: Item }) => <div class="row-actions"><MapLink item={item} /><SaveButton item={item} /><AddButton item={item} /></div>;
export const Status = ({ i }: { i: Item }) => (i.lifecycle === 'cancelled' ? <strong class="status status-bad">Cancelled</strong> : i.archived ? <strong class="status">Ended</strong> : i.lifecycle === 'rescheduled' ? <strong class="status status-warn">New date</strong> : null);

export function ItemRow({ i, now, dated = true, active, distance }: { i: Item; now: string; dated?: boolean; active?: boolean; distance?: number }) {
  return (
    <li class={`row row-${i.type}`} data-active={active || undefined} id={`r-${i.id}`}>
      <div class="row-main">
        <h3><a href={itemUrl(i)}>{i.title}</a> <Status i={i} /></h3>
        <p class="meta">
          {i.type === 'event' && dated && <span class="when">{fmtWhen(i, now)}</span>}
          {i.type === 'event' && !dated && i.startTime && <span class="when">{fmtTime(i.startTime)}</span>}
          {i.venue && <span>{i.venue}</span>}<span>{where(i)}</span><span>{kindLabel(i.type, i.kind, i.cuisine)}</span>
          {distance != null && <span>{distance < 1 ? 'under 1' : Math.round(distance)} km in a straight line</span>}
        </p>
      </div>
      <PriceTag price={i.price} />
      <Actions item={i} />
    </li>
  );
}
export function PhotoCard({ i, now }: { i: Item; now: string }) {
  return (
    <li class="card">
      <a class="card-photo" href={itemUrl(i)} tabIndex={-1} aria-hidden="true"><Photo id={i.image!} /></a>
      <div class="card-body"><div><h3><a href={itemUrl(i)}>{i.title}</a></h3><p class="meta">{i.type === 'event' && <span class="when">{fmtWhen(i, now)}</span>}<span>{where(i)}</span><span>{kindLabel(i.type, i.kind, i.cuisine)}</span></p><PriceTag price={i.price} /></div><Actions item={i} /></div>
    </li>
  );
}
export const RowList = ({ items, now, wide }: { items: Item[]; now: string; wide?: boolean }) => <ul class={wide ? 'rows two' : 'rows'}>{items.map((i) => <ItemRow key={i.id} i={i} now={now} />)}</ul>;
export const dayHeading = (d: string, now: string) => (d === now ? `Today, ${fmtShort(d)}` : d === addDays(now, 1) ? `Tomorrow, ${fmtShort(d)}` : fmtDay(d) + (d.slice(0, 4) === now.slice(0, 4) ? '' : `, ${d.slice(0, 4)}`));
/** Groups by day. Things already running go under their own heading, so a two-month light show does not bury tonight. */
export function EventDays({ items, now, active }: { items: Item[]; now: string; active?: string }) {
  const running: Item[] = [], days = new Map<string, Item[]>();
  for (const i of items) if (!i.archived && i.start! < now) running.push(i); else days.set(i.start!, [...(days.get(i.start!) ?? []), i]);
  const group = (k: string, title: string, l: Item[], dated: boolean) => <section class="day" key={k}><h2 class="day-h">{title}</h2><ul class="rows">{l.map((i) => <ItemRow key={i.id} i={i} now={now} dated={dated || i.start !== i.end} active={active === i.id} />)}</ul></section>;
  const list = [...days], first = list.filter(([d]) => d <= now), rest = list.filter(([d]) => d > now), past = list.some(([, l]) => l[0]!.archived);
  return <>{!past && first.map(([d, l]) => group(d, dayHeading(d, now), l, false))}{running.length > 0 && group('on', 'On now', running, true)}{(past ? list : rest).map(([d, l]) => group(d, dayHeading(d, now), l, false))}</>;
}
export function NewsRow({ n, now }: { n: NewsItem; now: string }) {
  return (
    <li class="row row-news">
      <div class="row-main"><h3><a href={n.url} rel="noopener external">{n.title}<Icon name="out" /></a></h3>{n.summary && <p class="sum">{n.summary}</p>}
        <p class="meta"><span class="when">{n.publisher}</span><time dateTime={n.date}>{ago(n.date, now)}</time><span>{n.communityIds.length ? n.communityIds.map(placeName).join(', ') : 'Province-wide'}</span><span>{n.topic}</span></p></div>
    </li>
  );
}
export function JobRow({ j, now }: { j: JobItem; now: string }) {
  const left = j.closes ? daysBetween(now, j.closes) : undefined;
  return (
    <li class="row row-job">
      <div class="row-main"><h3><a href={j.url} rel="noopener external">{j.title}<Icon name="out" /></a></h3>
        <p class="meta"><span class="when">{j.employer}</span><span>{community(j.communityId)?.name ?? (regionName(j.regionId) || 'Multiple locations')}</span><span>{j.sector}</span><span>Posted {ago(j.posted, now).replace(/^(Today|Yesterday)$/, (s) => s.toLowerCase())}</span>{j.closes && <span class={left! <= 3 ? 'soon' : ''}>Closes {left === 0 ? 'today' : fmtShort(j.closes)}</span>}<span>{j.publisher}</span></p></div>
      <span class={`price ${j.pay ? '' : 'price-unknown'}`}>{j.pay ?? 'Pay not listed'}</span>
    </li>
  );
}
export const day = (d: Date) => today(d);
