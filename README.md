# lodge-pricing-r1

Demo of dynamic nightly prices for four fictional safari lodges in a made-up
conservancy in the Maasai Mara, Kenya. A lodge costs more when there is more
wildlife near it. All data is synthetic.

## Run

```
npm run serve
```

Then open http://localhost:8000. There is nothing to install: plain HTML, CSS
and JavaScript, with Leaflet loaded from a CDN. Node 18 or newer is only needed
for the tests and the data generator.

## Pricing

```
price = clamp(base × (1 + 0.3 × tanh(S / S0)), floor, ceiling)
```

`S` is the wildlife score of a lodge: species weight × animals detected by
camera traps within 2 km in the last 7 days, plus a bonus for each collared
animal within 1 km in the last 24 hours. Rare species weigh more. The logic and
all constants are in `src/pricing.js`.

The slider above the map sets the look-back window for camera trap detections,
from 1 to 30 days, and the prices follow. `S` is a sum, so a longer window
gives higher prices.

```
npm test
```

## Sensitive species

Black rhino never affects a price and never shows on the page. A price jump
near a lodge would tell a poacher where a rhino is. The list is
`SENSITIVE_SPECIES` in `src/pricing.js` and it is applied three times:

1. The generator drops these species before it writes `data/data.json`.
2. The score skips them, whatever data it is given.
3. The page filters the loaded data once more before it draws anything.

## Data

`data/data.json` holds the lodges, 12 camera traps with 30 days of detections
(Camtrap DP field names) and 5 collared animals with 7 days of hourly fixes
(Movebank field names).

"Now" on the page is the `referenceTime` in the data file, not the clock of the
browser, so the demo keeps working when the data gets older. To make fresh data
that ends at the current hour:

```
npm run generate
```
