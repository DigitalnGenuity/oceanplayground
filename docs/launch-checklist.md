# Before launch

Only the owner can do or approve these.

- [ ] Look through the site: download `site` from the latest Checks run on the pull request, or run `npm run build && npm run preview`.
- [ ] Confirm the hosting renewal date and that the plan stays active past launch. The brief says January 23, 2027.
- [ ] Decide on job listings. Job Bank supplied most of the old ones and its terms prohibit automated collection, so it's switched off here. Imported postings drop out 45 days after they were posted. Options: ask Job Bank for permission or a data feed, find other sources, or run with fewer jobs.
- [ ] Say whether staging can go on a subdomain of the current plan.
- [ ] Create the `production` environment in GitHub with a required reviewer.
- [ ] Approve the switch-over date, the Plesk branch change and stopping the old jobs. Steps are in [the runbook](runbook.md#publish).
- [ ] Set up the scheduled refresh from [refresh-task.md](refresh-task.md) and check its first run.
- [ ] Decide later whether refreshes may publish without a review.

## Not yet proven

- The Global News and The Coast feeds answer (the `sources` job in Checks tries them on every pull request). Every other source, including the Province's news, has to be read by Claude in the scheduled refresh, and that hasn't been run yet.
- The site hasn't run on the real host. Clean addresses, compression rules and range requests for the map need checking there.
- Photo licences came from the old site's credits and weren't rechecked at the source.
- About 25 places have a checked price. Imported events have no prices or start times, because the old data had none.
- Listings from open map data (most places to eat and stay) may include closed businesses.
