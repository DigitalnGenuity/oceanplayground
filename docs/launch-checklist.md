# Launch checklist

The host has served this site from `release` since December 23, 2026. What is left needs the owner.

- [ ] Turn on Job Bank when its XML feed for job sites is approved (requested by the owner, https://www.jobbank.gc.ca/network). Until then its imported postings stay up until they close or reach 45 days, and public employers fill in. Private-sector jobs will be scarce. CareerBeacon needs written consent first.
- [ ] Say whether staging can go on a subdomain of the current plan.
- [x] Switch the Plesk branch to `release`.
- [ ] Stop the old scheduled jobs that write to `main`.
- [x] Set up the scheduled refresh from [refresh-task.md](refresh-task.md) and check its first run.
- [x] Decide whether refreshes may publish without a review: yes, when only listings change and every check passes.

## Not yet proven

- The Nova Scotia Health job list and the Global News and The Coast feeds answer (the `sources` job in Checks tries them on every pull request). Claude reads the others in the scheduled refresh, a few each run. The first run covered eight.
- `www.oceanplayground.ca` hasn't been checked. Clean addresses, the 404 page and map range requests were checked on the live host.
- Photo licences came from the old site's credits and weren't rechecked at the source.
- Imported events have no start times, because the old data had none.
- Listings from open map data (most places to eat and stay) may include closed businesses.
