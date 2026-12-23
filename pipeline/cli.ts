import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { geo, load, readJson, save, sources, validate, writeJson } from './db.ts';
import { importLegacy, legacyFiles } from './legacy.ts';
import { archive } from './lifecycle.ts';
import { refresh } from './refresh.ts';
import { buildIndexes } from './indexes.ts';
import { get, type HttpState } from './http.ts';
import { buildPhotos, checkAssets } from './photos.ts';
import { collectors } from './collectors/index.ts';

const HELP = `Usage: npm run data -- <command>

  refresh [--dry-run] [--force] [--type events|news|jobs] [--source id,id]   fetch due sources, archive, validate, save
  ingest <file.json> [--dry-run]    add candidates Claude collected: [{ "sourceId": "...", "items": [...] }]
  archive [--dry-run]               move ended events to the archive
  validate                          check every stored record
  index                             rebuild public/data from the store
  due                               list sources that Claude should check on this run
  status                            last run, source health and quarantine
  check-sources                     fetch each feed once and report, saving nothing
  import-legacy                     import data/legacy (safe to repeat)
  check-dist                        make sure nothing private is in the built site`;
const { positionals: [cmd, file], values: v } = parseArgs({ allowPositionals: true, options: { 'dry-run': { type: 'boolean' }, force: { type: 'boolean' }, type: { type: 'string' }, source: { type: 'string' } } });
const root = path.resolve(import.meta.dirname, '..'), dry = !!v['dry-run'];
const fail = (m: string): never => { console.error(m); process.exit(1); };
const report = (r: Awaited<ReturnType<typeof refresh>>) => { console.log(JSON.stringify(r, null, 1)); if (r.status === 'failed') process.exit(1); };
const dueList = () => { const h = readJson<HttpState>('state/http.json', {}); return sources().filter((s) => s.enabled && s.access === 'assistant' && s.id !== 'official-site' && (!h[s.url]?.checked || Date.now() - Date.parse(h[s.url]!.checked!) >= s.everyHours * 36e5 * .9)); };

switch (cmd) {
  case 'refresh': report(await refresh({ dryRun: dry, force: v.force, type: v.type, only: v.source?.split(',') })); break;
  case 'ingest': {
    if (!file) fail('Name the candidates file.');
    const c = JSON.parse(fs.readFileSync(file!, 'utf8'));
    if (!Array.isArray(c) || c.some((x) => typeof x?.sourceId !== 'string' || !Array.isArray(x.items))) fail('Expected [{ "sourceId": "...", "items": [...] }]');
    report(await refresh({ dryRun: dry, candidates: c })); break;
  }
  case 'archive': { const d = load(), n = archive(d); if (!dry) save(d); console.log(`${n} ended events ${dry ? 'would move' : 'moved'} to the archive`); break; }
  case 'validate': { const d = load(), e = [...validate(d), ...checkAssets()]; if (e.length) fail(e.join('\n')); console.log(`Valid: ${d.events.length} active events, ${d.archive.length} archived, ${d.news.length} news, ${d.jobs.length} jobs, ${d.places.length} places`); break; }
  case 'index': await buildPhotos(root); console.log(buildIndexes(path.join(root, 'public/data'))); break;
  case 'due': console.log(JSON.stringify(dueList().map(({ id, publisher, url, content, geography, trust, notes }) => ({ id, publisher, url, content, geography, trust, notes })), null, 1)); break;
  case 'status': {
    const h = readJson<HttpState>('state/http.json', {});
    console.log(JSON.stringify({ lastRun: readJson('state/last-run.json', null), sources: sources().map((s) => ({ id: s.id, enabled: s.enabled, ...(({ checked, ok, error }) => ({ checked, ok, error }))(h[s.feed ?? s.url] ?? {}) })), quarantined: readJson<unknown[]>('quarantine/candidates.json', []).length }, null, 1)); break;
  }
  case 'check-sources': for (const s of sources().filter((x) => x.enabled && collectors[x.access])) {
    try { const r = await get(s.feed ?? s.url, {}, { tries: 1 }); const items = collectors[s.access]!(r.body, s); console.log(`ok    ${s.id}: ${items.length} items, newest "${items[0]?.title ?? ''}"${items[0]?.type === 'job' ? ` (${items[0].community}, posted ${items[0].posted}, closes ${items[0].closes})` : ''}`); } catch (e) { console.log(`FAIL  ${s.id}: ${(e as Error).message}`); }
  } break;
  case 'import-legacy': {
    const d = load(), r = importLegacy(d, legacyFiles(), geo(), sources()); archive(d);
    const e = validate(d); if (e.length) fail(e.slice(0, 20).join('\n'));
    if (!dry) { save(d); writeJson('quarantine/legacy.json', r.quarantine); }
    console.log(r.count, `${r.quarantine.length} quarantined`, r.quarantine.slice(0, 10).map((q) => `${q.file} ${q.id}: ${q.reason}`)); break;
  }
  case 'check-dist': {
    const bad: string[] = [], walk = (d: string) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (/\.(ts|tsx|astro|ndjson|py|parquet|env|map|lock)$|^\.git/.test(f.name) || /quarantine|sources\.json|runs\.json/.test(p)) bad.push(p); } };
    walk(path.join(root, 'dist')); if (bad.length) fail(`These must not be published:\n${bad.join('\n')}`); console.log('dist holds no source or private files'); break;
  }
  default: console.log(HELP); if (cmd) process.exit(1);
}
