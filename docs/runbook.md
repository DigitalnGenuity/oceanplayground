# Running the site

All commands run from the repository folder after `npm ci`.

| To do this | Run |
|---|---|
| Refresh every source that's due | `npm run refresh` |
| See what a refresh would do, saving nothing | `npm run refresh -- --dry-run` |
| Refresh one source now | `npm run refresh -- --force --source global-halifax` |
| Refresh one kind | `npm run refresh -- --type news` |
| Add records Claude collected | `npm run data ingest <file.json>` |
| Archive ended events only | `npm run data archive` |
| Check all records | `npm run data validate` |
| See the last run and each source's health | `npm run data status` |
| Test every feed without saving | `npm run data check-sources` |

Behind a proxy (Claude's cloud environments use one), set `NODE_USE_ENV_PROXY=1` first.

## What a run reports

`success`: every due source answered. `partial`: some failed, their stored records were kept, and the rest was saved. `failed`: nothing was saved. The reason is in `warnings`. The last 40 runs are in `data/state/runs.json`, and the site's Sources page shows the last refresh time.

## When something goes wrong

**"stored data is not valid"**: someone edited `data/store` by hand. The message names the record. Fix it or `git checkout data/store`.

**"events fell from 170 to 60"**: a source probably changed its pages. Run `npm run data status`, then `check-sources`. If the fall is real, archive or remove the records in a reviewed pull request, not in a refresh.

**"another refresh is running"**: wait. A lock left by a crash clears itself after two hours, or delete `data/state/refresh.lock`.

**Records in quarantine**: `data/quarantine/candidates.json` gives a reason for each. For an unknown town, add an alias in `data/registry/communities.json`. Next time it's collected it will pass.

## Add or stop a source

Sources are in `data/registry/sources.json`. Before adding one, read its terms and robots.txt. Prefer an RSS feed, calendar file or structured data. Set `access` to `rss`, `ical`, `jsonld`, `careers` (SAP SuccessFactors job sites), or `assistant` when a page has to be read by Claude. To stop one, set `"enabled": false` and say why in `notes`. Its existing records stay until they end.

Jobs come from employers' own career sites. A posting that leaves the employer's list leaves this site at the next refresh. Left out on purpose:

- **Job Bank**: its terms of use prohibit robots and automated collection. It does offer an XML feed to approved job sites (https://www.jobbank.gc.ca/network), which the owner has requested. When it's approved, add the feed as a source.
- **IWK Health**: its terms page couldn't be opened. The entry is ready and switched off.
- **Schools** (jobs.ednet.ns.ca): the site refuses automated requests. The entry is switched off. Don't work around a refusal by posing as a browser.
- **CareerBeacon**: its terms of service (section 4) don't name scraping, but copying or distributing any part of the site needs prior consent, and a link back doesn't replace that. Halifax, NSCC and many towns post there, so those jobs are missing until it agrees.
- **Indeed**: a commercial board whose terms haven't been checked.
- **GoodWork**: its terms don't address collection, and most of its listings are remote or in other provinces.

## Stop everything

1. Pause the scheduled task at claude.ai/code/routines.
2. In GitHub, disable the Release workflow under Actions.

The live site keeps working. It just stops changing.

## Update places and the map

Overture publishes monthly. Every few months is enough.

```
pip install pyarrow shapely tippecanoe
python3 pipeline/geo/pull_overture.py <release> /tmp/geo places areas land wide water roads minor
python3 pipeline/geo/build_places.py /tmp/geo/places.parquet <release>
python3 pipeline/geo/build_basemap.py /tmp/geo
npm run data validate
```

Hand-checked facts are in `data/curated/places.json` and always win. Recheck prices there at least once a season.

## Publish

The host copies whatever is on the branch it watches. Today that is `main`, holding the old site's files. `main` must not receive this code until the host watches `release` instead, or visitors would get source files.

First time (needs the owner):

1. Write down the commit now live, tag it `pre-redesign-<date>`, and download a copy of `/httpdocs`.
2. In GitHub, Settings > Environments, create `production` and add yourself as a required reviewer.
3. Stop the old scheduled jobs that write to `main`. Rerun the import with their last output: copy the four JSON files to `data/legacy`, then `npm run data import-legacy`. Records already here are left alone.
4. In Plesk, turn off automatic deployment for the repository, so the merge can't reach the live site.
5. Merge to `main`, then run Actions > Release.
6. In Plesk, change the deployed branch to `release`. If the plan allows a subdomain, do this for a password-protected staging address first and go through the list below.
7. Deploy, then check the list below. Turn automatic deployment back on.

After that, each release is Actions > Release. Pushing `release` triggers the host.

Check: both `https://oceanplayground.ca` and `https://www.oceanplayground.ca` (one should redirect to the other) · a community page reloads · a made-up address shows the 404 page · the map draws land and streets (if it's blank, the host isn't answering range requests for `/map/nova-scotia.pmtiles`) · `/data/` and `/.git/` don't list files · an old visitor's picks appear in Favourites · old files such as `events.json` are gone from `/httpdocs`.

If the live site looks old: compare the last commit on `release` with the deployed commit in Plesk, then look at GitHub Settings > Webhooks > Recent Deliveries.

## Roll back

- **Bad release**: on `release`, `git revert <commit>` and push. The host redeploys the earlier files. Then fix `main`.
- **Bad data**: `git revert` the refresh commit on `main`, run `npm run data validate`, then Release. Later records aren't touched.
- **Back to the old site**: point Plesk at the `pre-redesign-<date>` tag's commit on its own branch. Visitors' old picks are still in their browsers.

Never force-push `main`.

## Growth

Two builds of the same data on the same day are identical, so a release only adds the pages that changed. If the `release` branch gets large after a year or so, start it again from a single commit. It holds nothing that `main` can't rebuild.
