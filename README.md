# Ocean Playground

What's on in Nova Scotia: events, attractions, places to eat and stay, local news and jobs, by community, with a map, favourites and trip budgets.

The site is built from files in this repository into plain HTML, CSS and JavaScript. There is no server program, no database to run, no account and no tracker.

## Run it

Needs Node 22.18 or later.

```
npm ci
npm run dev        # http://localhost:4321, reloads as you edit
npm run build      # writes dist/
npm run preview    # serves dist/ the way the host does
npm test           # data, dates, prices, storage, refresh
npm run e2e        # browser journeys, screen sizes, accessibility (build first)
```

## Where things are

| Folder | What's in it |
|---|---|
| `src/pages`, `src/layouts` | One file per route |
| `src/components` | Interactive parts (Preact) and shared page layouts |
| `src/lib` | Dates, prices, filters, itineraries, browser storage. No page code |
| `src/styles/site.css` | Colours and spacing as tokens, then every style |
| `data/store` | The records: one JSON object per line. Ended events are in `data/store/archive` by month |
| `data/registry` | Communities, regions, sources, venues, photo credits |
| `data/curated` | Hand-checked facts and prices, each with its source |
| `pipeline` | Collecting, checking, archiving and indexing |
| `public/map` | The map file and its lettering |

## Read next

- [How it works and why](docs/architecture.md)
- [Running it: refresh, publish, roll back, fix](docs/runbook.md)
- [Instructions for the scheduled refresh](docs/refresh-task.md)
- [Before launch: what the owner decides](docs/launch-checklist.md)

This repository is public. Never commit passwords, tokens, the host's webhook address or anyone's private data.
