# How it works

```
sources ─▶ collectors ─┐
                       ├─▶ normalize ─▶ validate ─▶ data/store ─▶ index ─▶ Astro build ─▶ dist
Claude, source pages ──┘       │            │
                            quarantine   refuse to save
```

## Choices

**Static pages (Astro, TypeScript, Preact).** Every public page is written out as HTML at build time and works on the current Apache host without Node. Interactive parts load on top. The code that filters a list in the browser is the same code that renders its first screen.

**Records in files, not a database.** The brief suggests PostgreSQL with PostGIS. This build stores about 2,700 records as JSON lines, checked against a schema on every run. That size filters in a few milliseconds in the browser, costs nothing, gives a full history and makes rollback a git operation. The host's database support has not been tested, and a database would need hosting that isn't approved. The cost: no queries from outside, and it stops being comfortable at roughly 20,000 active records or when visitors need accounts. All reads and writes go through `load()` and `save()` in `pipeline/db.ts`, so those two functions are what a move to PostgreSQL would replace.

**The map is a file on the site.** `public/map/nova-scotia.pmtiles` (about 10 MB) is read in small slices. No map company is involved, so there are no fees, keys, usage limits or visitor data leaving the site. It needs a host that answers byte-range requests, which Apache does.

**Saved things stay in the browser.** `src/lib/store.ts` keeps followed communities, favourites and itineraries under `op.state` with a version number. `Backend` in that file is where a signed-in, synced version would attach.

## Data rules

- **IDs never change.** An event keeps its ID when its date, title or venue changes. The old site's IDs were kept, so saved favourites still match.
- **An unknown is stored as unknown.** A price needs an amount, a unit, a source link and the date it was checked, or validation fails. Budgets count unknown prices separately.
- **Position says how good it is.** `exact` and `venue` are real spots. `community` means the town's centre, and the site labels it approximate. No match means no pin.
- **Towns are matched by exact name or alias.** Unknown or ambiguous names go to quarantine.
- **Dates are Atlantic calendar dates.** An event with no end time lasts until midnight in Halifax.
- **Ended events move to the archive** and keep their page. They're left out of lists and maps unless someone turns on "Show archived events".
- **A collapse stops the save.** If active events, news, jobs or places fall by more than 40% in one run, or the archive shrinks, nothing is written.

## Saved data from the old site

The old site kept picks under `s2s` as `{ places, saved }`. On the first visit, towns are matched by name and saved events by ID, then `op.state.migrated` is set so it never runs twice. `s2s` is left alone as a backup. This only works on the same address, `https://oceanplayground.ca`. Browsers treat `www.` as a different site, so picks made there stay there.

## Licences

| Material | Licence | Condition |
|---|---|---|
| Overture Maps places | CDLA Permissive 2.0 | Credited on the Sources page |
| Overture base, transportation, divisions (map, town positions) | ODbL, from OpenStreetMap | "© OpenStreetMap contributors" on the map and Sources page. If the map file is changed and shared, the data stays under ODbL |
| Photos | CC0, public domain, CC BY, CC BY-SA | Listed one by one on Photo credits. Validation rejects a photo without a credit |
| Inter, Noto Sans | SIL OFL 1.1 | None on the site |
