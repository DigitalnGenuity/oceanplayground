import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';

const read = (f: string) => JSON.parse(fs.readFileSync(`dist/data/${f}.json`, 'utf8'));
const events = read('events') as { id: string; title: string; slug: string; communityId?: string; start: string; end: string }[];
const archive = read(`archive/${read('archive/index')[0].month}`) as typeof events;
const PAGES = ['/', '/my-communities/', '/explore/', '/map/', '/communities/', '/community/lunenburg/', '/region/cape-breton/', '/events/', '/attractions/', '/dining/', '/stays/', '/news/', '/jobs/', `/event/${events[0]!.slug}/`, '/attraction/ross-farm-museum-1599/', '/itineraries/', '/itinerary/?id=none', '/favourites/', '/search/?q=halifax', '/about/', '/sources/', '/photo-credits/', '/privacy/', '/404.html'];
const seed = (page: Page, s: object, key = 'op.state') => page.addInitScript(([k, v]) => { if (!localStorage.getItem('seeded')) { localStorage.setItem(k!, v!); localStorage.setItem('seeded', '1'); } }, [key, JSON.stringify(key === 'op.state' ? { version: 1, ...s } : s)]);
const state = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('op.state') ?? '{}'));
const errors = (page: Page) => { const l: string[] = []; page.on('pageerror', (e) => l.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/404 \(Not Found\)/.test(m.text())) l.push(m.text()); }); page.on('request', (r) => { if (!r.url().startsWith('http://localhost:4399') && !/^(data|blob):/.test(r.url())) l.push(`outside request: ${r.url()}`); }); return l; };

test.describe('every page', () => {
  for (const [w, h] of [[320, 700], [390, 844], [768, 1024], [1024, 768], [1440, 900]] as const) test(`fits ${w}px without errors or outside requests`, async ({ page }) => {
    test.setTimeout(90_000); await page.setViewportSize({ width: w, height: h }); const bad = errors(page);
    for (const u of PAGES) { await page.goto(u); await page.waitForLoadState('networkidle'); const x = await page.evaluate(() => { const o = document.documentElement.scrollWidth - innerWidth; return o > 0 ? [o, ...[...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 3).map((e) => e.className || e.tagName)] : null; }); expect.soft(x, u).toBeNull(); expect.soft(await page.locator('h1').count(), `${u} h1`).toBe(1); }
    expect(bad).toEqual([]);
  });
  for (const scheme of ['light', 'dark'] as const) for (const [name, part] of [['first half', PAGES.slice(0, 12)], ['second half', PAGES.slice(12)]] as const) test(`passes WCAG checks in ${scheme}, ${name}`, async ({ page }) => {
    test.setTimeout(90_000); await page.emulateMedia({ colorScheme: scheme });
    for (const u of part) { await page.goto(u); await page.waitForLoadState('networkidle'); const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze(); expect.soft(r.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.html.slice(0, 120)).join(' | ')}`), u).toEqual([]); }
  });
});

test.describe('finding things', () => {
  test('home search lands on filtered results that survive a reload', async ({ page }) => {
    await page.goto('/'); await page.getByLabel('Where').first().selectOption('halifax'); await page.getByLabel('When').first().selectOption('all'); await page.getByRole('button', { name: 'Find' }).click();
    await expect(page).toHaveURL(/regions=halifax/); await expect(page.getByRole('button', { name: /Halifax Region.*Remove/ })).toBeVisible(); const n = await page.locator('.results-bar strong').textContent(); await page.reload(); await expect(page.locator('.results-bar strong')).toHaveText(n!);
  });
  test('filters by type, clears, and explains an empty result', async ({ page }) => {
    await page.goto('/events/'); await expect(page.locator('.results-bar strong')).toHaveText(/^\d+ events$/); await page.getByLabel('Music').check(); await expect(page).toHaveURL(/kinds=music/);
    await page.getByLabel('Search', { exact: true }).fill('zzzz'); await expect(page.getByText('No events match.')).toBeVisible(); await page.getByRole('button', { name: 'Clear filters' }).click(); await expect(page.locator('.row').first()).toBeVisible(); await expect(page).toHaveURL(/\/events\/$/);
  });
  test('archived events stay out until asked for, then say so', async ({ page }) => {
    await page.goto('/events/'); await expect(page.getByText('Ended', { exact: true })).toHaveCount(0); const get = page.waitForResponse(/archive\/20/); await page.getByLabel('Show archived events').check(); await get; await expect(page).toHaveURL(/archived=1/);
    await page.getByLabel('Search', { exact: true }).fill(archive[0]!.title); const row = page.locator('.row', { hasText: archive[0]!.title }).first(); await expect(row.getByText('Ended')).toBeVisible(); await expect(row.getByRole('button', { name: /itinerary/ })).toHaveCount(0);
    await page.goto(`/event/${archive[0]!.slug}/`); await expect(page.getByText('This event has ended.')).toBeVisible(); await expect(page.getByRole('button', { name: 'Add to itinerary' })).toHaveCount(0);
  });
  test('search groups towns, places, news and jobs', async ({ page }) => { await page.goto('/search/?q=cheticamp'); await expect(page.getByRole('link', { name: 'Chéticamp', exact: true })).toBeVisible(); await page.getByRole('searchbox').last().fill('halifax'); await expect(page.getByRole('heading', { name: /^News/ })).toBeVisible(); await expect(page.getByRole('heading', { name: /^Jobs/ })).toBeVisible(); });
  test('a failed download says so and can be retried', async ({ page }) => { let down = true; await page.route('**/data/news.json*', (r) => (down ? r.abort() : r.continue())); await page.goto('/news/'); await expect(page.getByRole('alert')).toContainText('could not be loaded'); down = false; await page.getByRole('button', { name: 'Try again' }).click(); await expect(page.locator('.row').first()).toBeVisible(); });
  test('an unknown address gets the 404 page', async ({ page }) => { const r = await page.goto('/event/nope/'); expect(r!.status()).toBe(404); await expect(page.getByRole('heading', { name: 'We can’t find that page' })).toBeVisible(); });
});

test.describe('communities', () => {
  test('follows far-apart towns and keeps them after switching mode and reloading', async ({ page }) => {
    await page.goto('/my-communities/'); const box = page.getByLabel('Find a community'); for (const t of ['Yarmouth', 'Sydney']) { await box.fill(t); await page.getByRole('checkbox', { name: new RegExp(`^${t}`) }).first().check(); }
    await page.getByRole('link', { name: 'Explore Nova Scotia' }).first().click(); await page.getByLabel('Where').selectOption('r:halifax'); await page.goto('/my-communities/'); await expect(page.locator('.chips').first()).toContainText('Yarmouth'); await expect(page.locator('.chips').first()).toContainText('Sydney'); expect((await state(page)).communities).toEqual(['yarmouth', 'sydney']);
  });
  test('says when a quiet town has nothing, without widening the area by itself', async ({ page }) => { const busy = new Set(events.map((e) => e.communityId)), c = (read('geo').communities as { id: string; name: string }[]).find((x) => !busy.has(x.id))!; await seed(page, { communities: [c.id] }); await page.goto('/my-communities/'); await expect(page.getByText('No events listed here right now')).toBeVisible(); await expect(page.getByRole('button', { name: 'Include places within 25 km' })).toBeVisible(); });
  test('brings picks across from the old site once', async ({ page }) => {
    await seed(page, { places: ['Falmouth', 'Halifax'], saved: [events[0]!.id, archive[0]!.id] }, 's2s'); await page.goto('/my-communities/'); await expect(page.getByText(/Your picks from the old site came with you/)).toBeVisible(); await page.getByRole('button', { name: 'Got it' }).click();
    await page.goto('/favourites/'); await expect(page.getByRole('link', { name: events[0]!.title, exact: true })).toBeVisible(); await expect(page.getByRole('heading', { name: 'Ended or gone' })).toBeVisible(); const s = await state(page); expect(s.communities).toEqual(['falmouth', 'halifax']); expect(s.favourites).toHaveLength(2); expect(await page.evaluate(() => localStorage.getItem('s2s'))).toContain('Falmouth');
  });
});

test.describe('itineraries', () => {
  const stop = (key: string, title: string, price: object, x = {}) => ({ key, itemId: `p-${key}`, snapshot: { type: 'attraction', kind: 'museum', title, slug: key, price }, ...x });
  test('saves, plans, reorders by keyboard and pointer, moves and restores', async ({ page }) => {
    await page.goto('/attractions/'); const rows = page.locator('.rows .row'); await expect(rows.first().getByRole('button', { name: /^Save/ })).toBeVisible(); await rows.nth(0).getByRole('button', { name: /^Save/ }).click();
    for (const i of [0, 1, 2]) { await rows.nth(i).getByRole('button', { name: /itinerary/ }).click(); await expect(page.locator('.toast')).toContainText('Added to My trip'); }
    await rows.nth(0).getByRole('button', { name: /itinerary/ }).click(); await expect(page.locator('.toast')).toContainText('already in'); await page.locator('.toast a').click();
    const titles = () => page.locator('.stop h3').allTextContents(); await expect(page.locator('.stop')).toHaveCount(3); const [a, b, c] = await titles();
    await page.getByRole('button', { name: `Move ${c} up` }).focus(); await page.keyboard.press('Enter'); expect(await titles()).toEqual([a, c, b]);
    const grip = (await page.locator('.grip').nth(2).boundingBox())!, to = (await page.locator('.stop').first().boundingBox())!; await page.mouse.move(grip.x + 10, grip.y + 10); await page.mouse.down(); await page.mouse.move(to.x + 80, to.y + 30, { steps: 5 }); await page.mouse.up(); expect(await titles()).toEqual([b, a, c]);
    await page.evaluate(() => { const l: string[] = ((window as any).log = []); for (const t of ['pointerdown', 'pointerup', 'click', 'toggle', 'scroll', 'resize']) window.addEventListener(t, (e) => { const x = e.target as Element, m = e as MouseEvent; l.push(`${Math.round(performance.now())} ${t} ${x.tagName ?? 'doc'}.${x.className ?? ''} ${m.clientX ?? ''},${m.clientY ?? ''} ${(x as HTMLDetailsElement).open ?? ''} y${scrollY}`); }, true); new PerformanceObserver((es) => es.getEntries().forEach((e) => l.push(`${Math.round(e.startTime)} shift ${(e as any).value} ${(e as any).sources?.map((s: any) => `${s.node?.className || s.node?.nodeName}:${s.previousRect.y}>${s.currentRect.y}`).join(' ')}`))).observe({ type: 'layout-shift', buffered: true }); });
    await page.locator('.stop-edit summary').first().click(); await page.waitForTimeout(1500); expect(await page.locator('.stop-edit').first().evaluate((d: HTMLDetailsElement) => d.open), (await page.evaluate(() => (window as any).log)).join('\n')).toBe(true); await page.getByLabel('Note').first().fill('Bring boots'); await page.getByLabel('Note').first().blur(); await page.getByLabel('Move or copy').first().selectOption('move:new'); await expect(page.locator('.stop')).toHaveCount(2); await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.locator('.stop')).toHaveCount(3);
    await page.reload(); expect(await titles()).toEqual([b, a, c]); await expect(page.getByText('Bring boots').first()).toBeVisible(); await page.goto('/favourites/'); await expect(page.locator('.row')).toHaveCount(1);
  });
  test('adds up CA$250 to 360 and keeps unknown prices apart', async ({ page }) => {
    const p = (low: number, high: number, unit: string) => ({ state: 'range', low, high, unit, currency: 'CAD', basis: 'published' });
    await seed(page, { lists: [{ id: 'trip1', name: 'Weekend', people: 2, rooms: 1, nights: 1, extras: [], stops: [stop('aaaa', 'Museum', p(15, 20, 'adult')), stop('bbbb', 'Supper', p(20, 35, 'meal')), stop('cccc', 'Inn', p(180, 250, 'room-night')), stop('dddd', 'Mystery', { state: 'unknown' })] }] });
    await page.goto('/itinerary/?id=trip1'); await expect(page.locator('.total strong')).toHaveText('CA$250–360'); await expect(page.getByText('1 stop has no known price')).toBeVisible(); await page.getByLabel('Nights', { exact: true }).fill('2'); await page.getByLabel('Nights', { exact: true }).blur(); await expect(page.locator('.total strong')).toHaveText('CA$430–610');
    await page.getByLabel('Target, CA$').fill('400'); await page.getByLabel('Target, CA$').blur(); await expect(page.getByText('Over target by at least CA$30.')).toBeVisible();
  });
  test('keeps saved stops that changed or vanished, with a warning', async ({ page }) => {
    const e = events.find((x) => x.start > '2027-01-10' && x.start === x.end)!; await seed(page, { lists: [{ id: 'trip1', name: 'W', people: 2, rooms: 1, nights: 1, extras: [], stops: [{ key: 'aaaa', itemId: e.id, snapshot: { type: 'event', kind: 'music', title: e.title, slug: e.slug, start: '2027-01-02', end: '2027-01-02', price: { state: 'unknown' } } }, { key: 'bbbb', itemId: 'e-gone', snapshot: { type: 'event', kind: 'music', title: 'Vanished', slug: 'vanished', start: '2099-01-02', end: '2099-01-02', price: { state: 'unknown' }, url: 'https://example.ca/' } }] }] });
    await page.goto('/itinerary/?id=trip1'); await expect(page.getByText(/Details changed. You added it for Jan 2/)).toBeVisible(); await expect(page.getByText('No longer listed')).toBeVisible(); await page.getByRole('button', { name: 'Use the new details' }).click(); await expect(page.getByText(/Details changed/)).toHaveCount(0);
  });
  test('exports and imports, deletes with undo, and handles a missing link', async ({ page }) => {
    await seed(page, { lists: [{ id: 'trip1', name: 'Weekend', people: 2, rooms: 1, nights: 1, extras: [], stops: [stop('aaaa', 'Museum', { state: 'free' }, { day: '2027-01-03' })] }] }); await page.goto('/itinerary/?id=trip1');
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]), file = await d.path(); const [i] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Calendar file' }).click()]); expect(fs.readFileSync(await i.path(), 'utf8')).toContain('BEGIN:VEVENT');
    await page.goto('/itineraries/'); await page.locator('input[type=file]').first().setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: fs.readFileSync(file) }); await expect(page.locator('.trips .row')).toHaveCount(2); await page.locator('input[type=file]').first().setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') }); await expect(page.locator('.toast')).toContainText('isn’t an Ocean Playground itinerary');
    await page.getByRole('button', { name: /^Delete/ }).first().click(); await expect(page.locator('.trips .row')).toHaveCount(1); await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.locator('.trips .row')).toHaveCount(2); await page.goto('/itinerary/?id=nope'); await expect(page.getByRole('heading', { name: 'Itinerary not found' })).toBeVisible(); expect((await state(page)).lists).toHaveLength(2);
  });
  test('asks which list when there are several', async ({ page }) => {
    await seed(page, { lists: ['One', 'Two'].map((name, i) => ({ id: `trip${i}`, name, people: 2, rooms: 1, nights: 1, extras: [], stops: [] })) }); await page.goto('/dining/'); const b = page.locator('.row').first().getByRole('button', { name: /itinerary/ }); await b.click(); const d = page.getByRole('dialog'); await expect(d).toBeVisible(); await page.keyboard.press('Escape'); await expect(d).toHaveCount(0); await expect(b).toBeFocused(); await b.click(); await d.getByRole('button', { name: /^Two/ }).click(); expect((await state(page)).lists[1].stops).toHaveLength(1);
  });
});

test.describe('map', () => {
  type M = { getZoom(): number; loaded(): boolean; queryRenderedFeatures(o: object): { properties: { id?: string; point_count?: number }; geometry: { coordinates: [number, number] } }[]; project(c: [number, number]): { x: number; y: number }; getStyle(): object };
  const ready = async (page: Page) => { await expect(page.locator('.map-msg')).toHaveCount(0, { timeout: 20000 }); await page.waitForFunction(() => { const m = (document.querySelector('.map-canvas') as unknown as { _map?: M } | null)?._map; return m?.loaded() && m.queryRenderedFeatures({ layers: ['clusters', 'pts'] }).length > 0; }, null, { timeout: 20000 }); };
  const zoom = (page: Page) => page.evaluate(() => (document.querySelector('.map-canvas') as unknown as { _map: M })._map.getZoom());
  const spot = (page: Page, cluster: boolean) => page.evaluate((c) => { const el = document.querySelector('.map-canvas')!, m = (el as unknown as { _map: M })._map, b = el.getBoundingClientRect(); const all = m.queryRenderedFeatures({ layers: ['clusters', 'pts'] }).map((f) => ({ c: !!f.properties.point_count, ...m.project(f.geometry.coordinates) })); const f = all.filter((x) => x.c === c && x.x > 60 && x.y > 220 && x.x < b.width - 80 && x.y < b.height - 80).sort((p, q) => near(q) - near(p))[0]!; function near(x: { x: number; y: number }) { return Math.min(...all.filter((o) => o.x !== x.x || o.y !== x.y).map((o) => Math.hypot(o.x - x.x, o.y - x.y))); } return { x: b.x + f.x, y: b.y + f.y }; }, cluster);
  test('draws land and clusters that count every pin, and opens them', async ({ page }) => {
    await page.goto('/map/'); await ready(page); const z = await zoom(page), total = await page.evaluate(() => (document.querySelector('.map-canvas') as unknown as { _map: M })._map.queryRenderedFeatures({ layers: ['clusters', 'pts'] }).reduce((n, f) => n + (f.properties.point_count ?? 1), 0)); const shown = +(await page.locator('.results-bar strong').textContent())!.replace(/\D/g, ''); expect(total).toBeGreaterThan(shown * .95); expect(total).toBeLessThanOrEqual(shown);
    expect(await page.evaluate(() => (document.querySelector('.map-canvas') as unknown as { _map: M })._map.queryRenderedFeatures({ layers: ['land'] }).length)).toBeGreaterThan(0); const p = await spot(page, true); await page.mouse.move(p.x, p.y); await expect(page.locator('.tip')).toBeVisible(); await page.mouse.click(p.x, p.y); await expect.poll(() => zoom(page)).toBeGreaterThan(z);
  });
  test('a pin opens its card, and the list and map follow each other', async ({ page }) => {
    await page.goto('/map/?regions=eastern-shore&types=attraction'); await ready(page); const p = await spot(page, false); await page.mouse.click(p.x, p.y); const sheet = page.locator('.sheet'); await expect(sheet.getByRole('link', { name: 'Details' })).toBeVisible(); const t = (await sheet.locator('h2').textContent())!; await sheet.getByRole('button', { name: 'Save' }).click(); await sheet.getByRole('button', { name: 'Add to itinerary' }).click(); const s = await state(page); expect(s.favourites).toHaveLength(1); expect(s.lists[0].stops[0].snapshot.title).toBe(t);
    const row = page.locator('.results .row').nth(1), name = (await row.locator('h3 a').textContent())!; await row.getByRole('link', { name: /on the map/ }).click(); await expect(sheet.locator('h2')).toHaveText(name); await expect(row).toHaveAttribute('data-active', 'true'); await sheet.getByRole('button', { name: 'Close' }).click(); await expect(sheet).toHaveCount(0);
  });
  test('a listing link opens the map on that listing, and an ended one says so', async ({ page }) => { await page.goto(`/map/?item=${events[5]!.id}`); await expect(page.locator('.sheet h2')).toHaveText(events[5]!.title, { timeout: 20000 }); const a = (archive as (typeof archive[0] & { lat?: number })[]).find((x) => x.lat)!; await page.goto(`/map/?item=${a.id}`); await expect(page.locator('.sheet')).toContainText('This event has ended.', { timeout: 20000 }); });
  test('lists every item at one address', async ({ page }) => { await page.goto('/map/?q=neptune+theatre&types=event'); await ready(page); for (let i = 0; i < 6 && !(await page.locator('.sheet .pick').count()); i++) { const p = await page.evaluate(() => { const el = document.querySelector('.map-canvas')!, m = (el as unknown as { _map: M })._map, b = el.getBoundingClientRect(), f = m.queryRenderedFeatures({ layers: ['clusters'] })[0]!, q = m.project(f.geometry.coordinates); return { x: b.x + q.x, y: b.y + q.y }; }); await page.mouse.click(p.x, p.y); await page.waitForTimeout(400); } expect(await page.locator('.sheet .pick li').count()).toBeGreaterThan(1); await page.locator('.sheet .pick button').first().click(); await expect(page.locator('.sheet').getByRole('link', { name: 'Details' })).toBeVisible(); });
  test('falls back to the list when the map cannot run', async ({ page }) => { await page.route('**/maplibre-gl*.js', (r) => r.abort()); await page.goto('/map/'); await expect(page.getByText('The map can’t be shown in this browser')).toBeVisible(); await expect(page.locator('.results .row').first()).toBeVisible(); });
});
