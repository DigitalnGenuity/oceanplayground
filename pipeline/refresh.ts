import fs from 'node:fs';
import path from 'node:path';
import { geo, load, readJson, ROOT, save, sources, validate, writeJson, type Data } from './db.ts';
import { get, type Fetcher, type HttpState } from './http.ts';
import { collectors, nextPage } from './collectors/index.ts';
import { apply, setTrust, type Rejected } from './normalize.ts';
import { archive, guard } from './lifecycle.ts';
import { today } from '../src/lib/dates.ts';
import type { Source } from './schema.ts';

export interface Options { dryRun?: boolean; only?: string[]; type?: string; force?: boolean; fetcher?: Fetcher; candidates?: { sourceId: string; items: unknown[] }[]; at?: Date; delay?: number }
export interface SourceResult { id: string; status: 'ok' | 'unchanged' | 'not-due' | 'needs-claude' | 'failed' | 'disabled'; found?: number; error?: string }
export interface Run { id: string; started: string; finished?: string; status: 'success' | 'partial' | 'failed'; dryRun: boolean; sources: SourceResult[]; counts: Record<string, number>; warnings: string[] }

const LOCK = path.join(ROOT, 'state/refresh.lock'), STALE = 2 * 36e5;
export function lock(): () => void {
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  try { fs.writeFileSync(LOCK, `${process.pid} ${new Date().toISOString()}`, { flag: 'wx' }); }
  catch {
    if (Date.now() - fs.statSync(LOCK).mtimeMs < STALE) throw new Error('another refresh is running (data/state/refresh.lock)');
    fs.rmSync(LOCK, { force: true }); fs.writeFileSync(LOCK, `${process.pid} ${new Date().toISOString()}`, { flag: 'wx' });
  }
  return () => fs.rmSync(LOCK, { force: true });
}
const due = (s: Source, h: HttpState, at: Date) => { const c = h[s.feed ?? s.url]?.checked; return !c || at.getTime() - Date.parse(c) >= s.everyHours * 36e5 * .9; };

export async function refresh(o: Options = {}): Promise<Run> {
  const at = o.at ?? new Date(), now = today(at), release = lock();
  const run: Run = { id: at.toISOString().replace(/[-:]/g, '').slice(0, 15), started: at.toISOString(), status: 'success', dryRun: !!o.dryRun, sources: [], counts: { added: 0, updated: 0, unchanged: 0, rejected: 0, archived: 0 }, warnings: [] };
  try {
    const g = geo(), all = sources(), http = readJson<HttpState>('state/http.json', {}), before = load(), d: Data = structuredClone(before), rejected: Rejected[] = [];
    setTrust(all);
    const problems = validate(before, g);
    if (problems.length) throw new Error(`stored data is not valid, nothing was changed: ${problems.slice(0, 5).join(' | ')}`);
    const take = (src: Source, items: unknown[]) => {
      for (const c of items) {
        const r = apply(d, c, src, g, now);
        if ('rejected' in r) { run.counts.rejected!++; const x = c as { title?: unknown; url?: unknown }; rejected.push({ sourceId: src.id, reason: r.rejected, title: String(x?.title ?? '').slice(0, 200), url: typeof x?.url === 'string' ? x.url.slice(0, 500) : undefined, candidate: c }); }
        else run.counts[r.change]!++;
      }
    };
    const picked = all.filter((s) => (!o.only?.length || o.only.includes(s.id)) && (!o.type || s.content.includes(o.type as Source['content'][number])));
    for (const id of o.only ?? []) if (!all.some((s) => s.id === id)) throw new Error(`no source called ${id}`);
    if (o.candidates) for (const c of o.candidates) {
      const src = all.find((s) => s.id === c.sourceId);
      if (!src) throw new Error(`no source called ${c.sourceId}`);
      if (!src.enabled) throw new Error(`source ${c.sourceId} is disabled: ${src.notes ?? ''}`);
      take(src, c.items); run.sources.push({ id: src.id, status: 'ok', found: c.items.length });
      if (src.access === 'assistant') (http[src.url] ??= {}).checked = at.toISOString();
    } else {
      const one = async (s: Source): Promise<void> => {
        const key = s.feed ?? s.url, collect = collectors[s.access];
        if (!s.enabled) { run.sources.push({ id: s.id, status: 'disabled' }); return; }
        if (!o.force && !due(s, http, at)) { run.sources.push({ id: s.id, status: 'not-due' }); return; }
        if (!collect) { run.sources.push({ id: s.id, status: s.access === 'assistant' ? 'needs-claude' : 'not-due' }); return; }
        try {
          const r = await get(key, http, { fetcher: o.fetcher, delay: o.delay, conditional: !o.force });
          const items = r.status === 'ok' ? collect(r.body, s) : [];
          let last = items.length; const full = s.access === 'careers' && r.status === 'ok';
          for (let n = 1, u; (u = nextPage(s, n, last)); n++) { const p = collect((await get(u, {}, { fetcher: o.fetcher, delay: o.delay, conditional: false })).body, s); last = p.length; items.push(...p); }
          if (r.status === 'ok') take(s, items);
          // A career site lists every open posting, so one that is missing has been filled or withdrawn.
          if (full && items.length && last < 25) { const open = new Set(items.map((i) => i.record)); d.jobs = d.jobs.filter((j) => { const mine = j.sources.every((x) => x.sourceId === s.id), n = j.url.match(/\/(\d{6,})\/?$/)?.[1]; return !mine || !n || open.has(n); }); }
          http[key] = { ...http[key], checked: at.toISOString(), ok: at.toISOString(), error: undefined, errorAt: undefined };
          run.sources.push({ id: s.id, status: r.status, found: items.length });
        } catch (e) {
          http[key] = { ...http[key], error: (e as Error).message, errorAt: at.toISOString() };
          run.sources.push({ id: s.id, status: 'failed', error: (e as Error).message });
        }
      };
      await Promise.all(picked.map(one));
    }
    run.counts.archived = archive(d, at);
    const err = validate(d, g), drops = guard(before, d, now);
    if (err.length || drops.length) throw new Error(`refused to save: ${[...drops, ...err].slice(0, 8).join(' | ')}`);
    if (run.sources.some((s) => s.status === 'failed')) { run.status = 'partial'; run.warnings.push(...run.sources.filter((s) => s.status === 'failed').map((s) => `${s.id}: ${s.error}`)); }
    run.finished = new Date().toISOString();
    if (!o.dryRun) {
      save(d); writeJson('state/http.json', http);
      const q = readJson<(Rejected & { at: string })[]>('quarantine/candidates.json', []);
      const k = (r: { sourceId: string; title: string; url?: string }) => `${r.sourceId}|${r.url}|${r.title}`, seen = new Set(rejected.map(k));
      if (rejected.length) writeJson('quarantine/candidates.json', [...q.filter((r) => !seen.has(k(r))), ...rejected.map((r) => ({ at: now, ...r }))].slice(-500));
    }
  } catch (e) { run.status = 'failed'; run.finished = new Date().toISOString(); run.warnings.push((e as Error).message); }
  finally { if (!o.dryRun) logRun(run); release(); }
  return run;
}
/** The last 40 runs, about ten days, stay in the repository. Older ones are in its history. */
export function logRun(r: Run) {
  const runs = readJson<Run[]>('state/runs.json', []);
  writeJson('state/runs.json', [...runs, r].slice(-40));
  writeJson('state/last-run.json', { id: r.id, started: r.started, finished: r.finished, status: r.status, counts: r.counts, failed: r.sources.filter((s) => s.status === 'failed').map((s) => s.id) });
}
