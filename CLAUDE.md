# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A demo of dynamic nightly prices for four fictional safari lodges in a made-up
conservancy in the Maasai Mara. A lodge costs more when there is more wildlife
near it. All data is synthetic. The site is live on GitHub Pages at
https://petervanlunteren.github.io/lodge-pricing-r1/, served from the root of
`main`, so every push to `main` publishes.

## Commands

There is nothing to install and no build or lint step. `package.json` has no
dependencies. Node 18 or newer is needed for the tests and the generator only.

```
npm test                                              # all tests (node:test)
node --test --test-name-pattern="rhino" tests/        # tests whose name matches
npm run generate                                      # rewrite data/data.json, ending at the current hour
node scripts/generate_data.mjs 2026-12-02T11:00:00Z   # same, for a fixed reference time
npm run serve                                         # http://localhost:8000
```

The page must be opened over http, not as a file, because it uses ES modules
and `fetch`.

## Hard constraints

* **Plain files only.** No framework, no bundler, no build step, no npm
  dependencies. Leaflet comes from a CDN script tag in `index.html` with an
  integrity hash, and is used as the global `L`. If the Leaflet version
  changes, the hashes must change with it.
* **Sensitive species never leak.** Black rhino must never affect a price and
  never appear on the page or in `data/data.json`. A price jump near a lodge
  would tell a poacher where a rhino is. The repo and the site are public, so a
  record in the data file is a leak even if nothing draws it. See below.

## Architecture

`src/pricing.js` is the core. It is pure: no DOM, no fetch, no clock. "Now" is
always passed in. It holds every pricing constant, the species weights and
`SENSITIVE_SPECIES`. Both other scripts import from it, so the browser runs the
same code the tests cover:

* `src/app.js` (browser) fetches `data/data.json`, calls `priceLodges` once and
  draws both the map and the table from that one result, so they cannot
  disagree. It imports the constants to print the formula on the page.
* `scripts/generate_data.mjs` (Node) builds the synthetic data with a seeded
  random generator and writes `data/data.json`. The same seed and reference
  time give the same file.

Price: `clamp(base × (1 + MAX_UPLIFT × tanh(S / S0)), floor, ceiling)`, rounded
to whole dollars. `S` is species weight × count for camera trap observations
within 2 km in the last 7 days, plus `COLLAR_BONUS` for each collared animal
with a fix within 1 km in the last 24 hours. An animal counts once. The 7 days
are the default: a slider on the page passes 1 to 30 days as `windowDays`, and
`render` in `app.js` redraws everything that depends on it. The score
is never negative, so the floor only matters when it is above the base rate.
`S0` was tuned by hand against the generated data so the four lodges spread
over the range. If the generator's trap rates or positions change, check the
spread again.

### The sensitive species rule has three layers

All three use `SENSITIVE_SPECIES` from `src/pricing.js`. Keep all three.

1. The generator creates rhino detections on purpose, then drops them with
   `withoutSensitive` before writing. `observationID`s are assigned after the
   drop, so no gap shows where a record was removed. It prints the dropped
   count.
2. `wildlifeScore` skips sensitive species in observations and in collar
   fixes, whatever data it is given.
3. `app.js` filters the loaded observations once, before anything is drawn.

After regenerating, `grep -c Diceros data/data.json` must print 0.

### Data

`data/data.json` is one file with `referenceTime`, `taxonomic`, `lodges`,
`deployments`, `observations` and `fixes`. It is generated, so change the
generator and not the file.

* Camera trap records use Camtrap DP field names (`deploymentID`,
  `eventStart`, `scientificName`, `count`). Collar fixes use Movebank field
  names with hyphens (`location-lat`, `individual-local-identifier`), so they
  need bracket access.
* Species are keyed by scientific name everywhere. Common names for display
  come from `taxonomic` in the data file, not from the code.
* Times are ISO 8601 in UTC. The page shows them in East Africa Time.
* "Now" on the page is `referenceTime` from the data file, not the browser
  clock. With the browser clock every score would drop to zero once the
  committed data is more than a week old.
* The generator defines positions in km east and north of the conservancy
  centre and converts them to latitude and longitude. Trap positions and
  collar home ranges are placed so the lodges get clearly different scores,
  one lodge hits its ceiling, and two lodges get a collar bonus.
