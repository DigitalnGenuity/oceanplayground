# Before launch

Only the owner can do or approve these.

- [ ] Look through the site: download `site` from the latest Checks run on the pull request, or run `npm run build && npm run preview`.
- [ ] Turn on Job Bank when its XML feed for job sites is approved (requested by the owner, https://www.jobbank.gc.ca/network). Until then its imported postings stay up until they close or reach 45 days, and public employers fill in. Private-sector jobs will be scarce. CareerBeacon needs written consent first.
- [ ] Say whether staging can go on a subdomain of the current plan.
- [ ] Create the `production` environment in GitHub with a required reviewer.
- [ ] Approve the switch-over date, the Plesk branch change and stopping the old jobs. Steps are in [the runbook](runbook.md#publish).
- [ ] Set up the scheduled refresh from [refresh-task.md](refresh-task.md) and check its first run.
- [ ] Decide later whether refreshes may publish without a review.

## Not yet proven

- The Nova Scotia Health job list and the Global News and The Coast feeds answer (the `sources` job in Checks tries them on every pull request). Every other source, including the Province's news, has to be read by Claude in the scheduled refresh, and that hasn't been run yet.
- The site hasn't run on the real host. Clean addresses, compression rules and range requests for the map need checking there.
- Photo licences came from the old site's credits and weren't rechecked at the source.
- About 25 places have a checked price. Imported events have no prices or start times, because the old data had none.
- Listings from open map data (most places to eat and stay) may include closed businesses.
