---
name: add-lodge
description: Add a lodge to the lodge pricing demo. Takes a lodge name and a position in words or coordinates, adds the lodge to the generator with a base rate, floor and ceiling in line with the other lodges, regenerates the data, runs the tests and commits. Use when asked to add a lodge or camp to the demo, or with /add-lodge.
argument-hint: <lodge name>, <position in words or as latitude, longitude>
---

# Add a lodge

Input: `$ARGUMENTS`

Lodges are defined in the `lodges` list in `scripts/generate_data.mjs`.
`data/data.json` is generated from it. Never edit `data/data.json` by hand.

## 1. Read the input

Get a name and a position from the input. If one of the two is missing, or the
position cannot be turned into a point (for example "near the river", which
the data does not have), stop and ask. Do not guess.

Read the current `lodges` list and the `traps` list in the generator first.

* The name must not be in the list already.
* The name must be fictional. If the user gives the name of a real lodge or
  camp, say so and ask for another one.

## 2. Work out the position

The generator stores a lodge as `x` and `y`: km east and km north of `CENTRE`
(-1.3, 35.2). Round both to one decimal.

* **In words**, relative to the centre, a lodge or a camera trap ("2 km north
  of Enkare Bend Lodge", "halfway between CT07 and CT12", "at the centre"):
  take the `x` and `y` of the reference from the generator and add the offset.
  North is +y, east is +x.
* **As coordinates** (latitude, longitude in decimal degrees):

  ```
  y = (latitude + 1.3) × 111.195
  x = (longitude − 35.2) × 111.195 × cos(1.3°)      cos(1.3°) = 0.99974
  ```

Then check the point:

* The conservancy is about 8 x 8 km. If `x` or `y` is outside -4.5 to 4.5,
  stop and ask if that is intended. Coordinates far outside are most likely a
  typing error or a swapped latitude and longitude.
* If the point is less than 0.5 km from another lodge, say so and ask.

## 3. Choose the rates

If the user gave a base rate, floor or ceiling, use those. Otherwise derive
them from the lodges that are in the list now, not from numbers in this file:

* **Base rate:** the median of the existing base rates, rounded to 10 USD.
  If the user describes the lodge ("budget", "luxury"), use the lowest or the
  highest existing base rate.
* **Floor:** base × the average floor to base ratio of the existing lodges,
  rounded to 10 USD.
* **Ceiling:** base × the average ceiling to base ratio of the existing
  lodges, rounded to 10 USD.

Check that floor ≤ base ≤ ceiling.

## 4. Edit and regenerate

Add one line at the end of the `lodges` list in `scripts/generate_data.mjs`,
in the same form as the others:

```js
{ name: 'Name', x: 0.0, y: 0.0, baseRate: 500, floor: 420, ceiling: 650 },
```

Regenerate with the reference time that is in the data file now, so that only
the lodge changes and all detections and collar fixes stay the same:

```
node scripts/generate_data.mjs "$(node -p "require('./data/data.json').referenceTime")"
```

`git diff --stat` must show one added line in `data/data.json` and one in the
generator. If more of the data file changed, something else is wrong. Stop and
find out before going on.

## 5. Check

```
npm test
grep -c Diceros data/data.json
```

All tests must pass and the grep must print 0. Then print the price table:

```
node --input-type=module -e "
import { readFileSync } from 'node:fs';
import { priceLodges } from './src/pricing.js';
const d = JSON.parse(readFileSync('data/data.json'));
for (const r of priceLodges(d, d.referenceTime))
  console.log(r.lodge.name, r.lodge.baseRate, r.score.toFixed(1), r.price);
"
```

The new lodge must be in it, with a price between its floor and ceiling. A
score of 0 is valid when no camera trap is within 2 km, but mention it,
because the lodge then always costs its base rate.

If a check fails, do not commit. Report what failed.

## 6. Commit

Commit only the generator and the data file:

```
git add scripts/generate_data.mjs data/data.json
git commit -m "Add lodge <name>"
```

Do not push. A push to `main` publishes the site, so that stays with the user.

## 7. Report

Give the name, the position (x, y and latitude, longitude), the three rates
and how they were derived, the wildlife score, today's price, the test result
and the commit hash. Say that it is not pushed yet.
