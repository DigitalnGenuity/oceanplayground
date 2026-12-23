/** Polite fetching: robots.txt, one request at a time per host, bounded size, time and retries, conditional requests. */
export interface HttpState { [url: string]: { etag?: string; lastModified?: string; ok?: string; error?: string; errorAt?: string; checked?: string } }
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
const UA = 'OceanPlaygroundBot/2 (+https://oceanplayground.ca/sources/)';
const MAX = 5_000_000;
const last = new Map<string, number>();
const robots = new Map<string, Promise<string>>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function robotsAllows(txt: string, path: string, agent = 'oceanplaygroundbot'): boolean {
  const groups: { agents: string[]; rules: [boolean, string][] }[] = [];
  let g: (typeof groups)[number] | undefined, inRules = false;
  for (const line of txt.split(/\r?\n/)) {
    const m = line.replace(/#.*/, '').match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*$/i);
    if (!m) continue;
    const k = m[1]!.toLowerCase(), v = m[2]!;
    if (k === 'user-agent') { if (!g || inRules) { g = { agents: [], rules: [] }; groups.push(g); inRules = false; } g.agents.push(v.toLowerCase()); }
    else if ((k === 'allow' || k === 'disallow') && g) { inRules = true; if (v) g.rules.push([k === 'allow', v]); }
  }
  const mine = groups.filter((x) => x.agents.some((a) => a !== '*' && agent.includes(a)));
  let best: [boolean, number] = [true, -1];
  for (const x of mine.length ? mine : groups.filter((x) => x.agents.includes('*'))) for (const [ok, r] of x.rules) {
    const re = new RegExp('^' + r.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\?\$$/, '$'));
    if (re.test(path) && (r.length > best[1] || (r.length === best[1] && ok))) best = [ok, r.length];
  }
  return best[0];
}

export async function get(url: string, state: HttpState, o: { fetcher?: Fetcher; tries?: number; timeout?: number; delay?: number; conditional?: boolean } = {}): Promise<{ status: 'ok' | 'unchanged'; body: string }> {
  const { fetcher = fetch, tries = 3, timeout = 20000, delay = 1500, conditional = true } = o, u = new URL(url);
  const raw = async (target: string, headers: Record<string, string> = {}) => {
    const wait = (last.get(u.host) ?? 0) + delay - Date.now(); if (wait > 0) await sleep(wait);
    last.set(u.host, Date.now());
    return fetcher(target, { headers: { 'user-agent': UA, ...headers }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  };
  if (!robots.has(u.origin)) robots.set(u.origin, raw(u.origin + '/robots.txt').then(async (r) => (r.ok ? (await r.text()).slice(0, 500_000) : r.status >= 500 ? 'User-agent: *\nDisallow: /' : '')));
  let txt: string;
  try { txt = await robots.get(u.origin)!; } catch (e) { robots.delete(u.origin); throw new Error(`robots.txt could not be read: ${(e as Error).message}`); }
  if (!robotsAllows(txt, u.pathname + u.search)) throw new Error('robots.txt does not allow this address');
  const s = (state[url] ??= {});
  let err: Error | undefined;
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(delay * 2 ** i);
    try {
      const h: Record<string, string> = {};
      if (conditional && s.etag) h['if-none-match'] = s.etag;
      if (conditional && s.lastModified) h['if-modified-since'] = s.lastModified;
      const r = await raw(url, h);
      if (r.status === 304) return { status: 'unchanged', body: '' };
      if (r.status === 429 || r.status >= 500) { err = new Error(`HTTP ${r.status}`); continue; }
      if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { final: true });
      const body = await r.text();
      if (body.length > MAX) throw Object.assign(new Error('response too large'), { final: true });
      s.etag = r.headers.get('etag') ?? undefined; s.lastModified = r.headers.get('last-modified') ?? undefined;
      return { status: 'ok', body };
    } catch (e) { err = e as Error; if ((e as { final?: boolean }).final) break; }
  }
  throw err ?? new Error('failed');
}
