// Generates the synthetic demo data and writes data/data.json.
//
//   node scripts/generate_data.mjs [referenceTime]
//
// referenceTime is an ISO 8601 time and defaults to now. It is rounded down to
// the hour. The same seed and reference time always give the same file.

import { writeFileSync } from 'node:fs';
import { isSensitive, withoutSensitive } from '../src/pricing.js';

const SEED = 42;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const CAMERA_DAYS = 30;
const COLLAR_HOURS = 7 * 24;
const KM_PER_DEGREE = 111.195;
const CENTRE = { latitude: -1.3, longitude: 35.2 }; // fictional Olkeri Conservancy

const reference = process.argv[2] ? new Date(process.argv[2]) : new Date();
if (Number.isNaN(reference.getTime())) {
  console.error(`Not a valid time: ${process.argv[2]}`);
  process.exit(1);
}
const now = Math.floor(reference.getTime() / HOUR_MS) * HOUR_MS;

// Seeded random numbers (mulberry32).
let state = SEED;
function rand() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}
function poisson(mean) {
  const limit = Math.exp(-mean);
  let k = 0;
  for (let p = rand(); p > limit; p *= rand()) k++;
  return k;
}

// Positions are defined in km east (x) and north (y) of the centre.
function toLatLon(x, y) {
  const latitude = CENTRE.latitude + y / KM_PER_DEGREE;
  const longitude =
    CENTRE.longitude + x / (KM_PER_DEGREE * Math.cos((CENTRE.latitude * Math.PI) / 180));
  return { latitude: +latitude.toFixed(5), longitude: +longitude.toFixed(5) };
}
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

const lodges = [
  { name: 'Olkeri Ridge Camp', x: -3, y: 2.5, baseRate: 650, floor: 550, ceiling: 900 },
  { name: 'Enkare Bend Lodge', x: 2.5, y: 2, baseRate: 480, floor: 400, ceiling: 560 },
  { name: 'Osero Tented Camp', x: -2, y: -2.5, baseRate: 320, floor: 280, ceiling: 450 },
  { name: 'Ilkeek Plains Lodge', x: 3, y: -2.5, baseRate: 540, floor: 450, ceiling: 750 },
  { name: 'Twiga Hill Camp', x: -3, y: 4, baseRate: 510, floor: 430, ceiling: 680 },
].map(({ x, y, ...lodge }) => ({ ...lodge, ...toLatLon(x, y) }));

// rate = mean number of detection events per day.
const traps = [
  { x: -3.5, y: 3.2, rate: 1.5 },
  { x: -2.2, y: 1.6, rate: 1 },
  { x: -1.0, y: 3.0, rate: 2 },
  { x: 2.0, y: 2.8, rate: 2.5 },
  { x: 3.3, y: 1.4, rate: 2 },
  { x: 1.6, y: 0.8, rate: 2 },
  { x: 0.0, y: 0.0, rate: 3 },
  { x: -2.8, y: -1.6, rate: 0.5 },
  { x: -0.5, y: -3.2, rate: 0.5 },
  { x: 3.6, y: -1.8, rate: 1 },
  { x: 2.0, y: -3.6, rate: 1 },
  { x: 0.5, y: -1.5, rate: 3 },
].map((trap, i) => ({ ...trap, deploymentID: `CT${String(i + 1).padStart(2, '0')}` }));

// share = relative chance per detection event, maxCount = largest group.
const cameraSpecies = [
  { scientificName: 'Connochaetes taurinus', vernacularName: 'Blue wildebeest', share: 20, maxCount: 30 },
  { scientificName: 'Equus quagga', vernacularName: 'Plains zebra', share: 15, maxCount: 10 },
  { scientificName: 'Aepyceros melampus', vernacularName: 'Impala', share: 14, maxCount: 12 },
  { scientificName: 'Eudorcas thomsonii', vernacularName: "Thomson's gazelle", share: 12, maxCount: 10 },
  { scientificName: 'Damaliscus lunatus', vernacularName: 'Topi', share: 7, maxCount: 5 },
  { scientificName: 'Phacochoerus africanus', vernacularName: 'Common warthog', share: 7, maxCount: 4 },
  { scientificName: 'Syncerus caffer', vernacularName: 'African buffalo', share: 6, maxCount: 15 },
  { scientificName: 'Crocuta crocuta', vernacularName: 'Spotted hyena', share: 6, maxCount: 3 },
  { scientificName: 'Giraffa tippelskirchi', vernacularName: 'Masai giraffe', share: 5, maxCount: 4 },
  { scientificName: 'Loxodonta africana', vernacularName: 'African elephant', share: 4, maxCount: 8 },
  { scientificName: 'Panthera leo', vernacularName: 'Lion', share: 2, maxCount: 4 },
  { scientificName: 'Panthera pardus', vernacularName: 'Leopard', share: 0.8, maxCount: 1 },
  { scientificName: 'Acinonyx jubatus', vernacularName: 'Cheetah', share: 0.8, maxCount: 2 },
];
const totalShare = cameraSpecies.reduce((sum, s) => sum + s.share, 0);
function pickSpecies() {
  let r = rand() * totalShare;
  return cameraSpecies.find((s) => (r -= s.share) < 0) ?? cameraSpecies[0];
}

// Black rhino is generated on purpose, some of it close to a lodge and inside
// the pricing window, and then dropped below before anything is written.
const rhino = { scientificName: 'Diceros bicornis', vernacularName: 'Black rhinoceros' };
const rhinoEvents = [
  { deploymentID: 'CT05', daysAgo: 2 },
  { deploymentID: 'CT09', daysAgo: 4 },
  { deploymentID: 'CT05', daysAgo: 9 },
  { deploymentID: 'CT03', daysAgo: 20 },
];

// step = hourly movement in km, pull = how strongly the animal returns home.
const animals = [
  { id: 'EL01', tag: 'T-1001', taxon: 'Loxodonta africana', x: 2.8, y: 2.4, step: 0.35 },
  { id: 'EL02', tag: 'T-1002', taxon: 'Loxodonta africana', x: -0.5, y: 1.0, step: 0.35 },
  { id: 'LI01', tag: 'T-1003', taxon: 'Panthera leo', x: 2.6, y: -2.2, step: 0.25 },
  { id: 'LI02', tag: 'T-1004', taxon: 'Panthera leo', x: -1.0, y: -0.5, step: 0.25 },
  { id: 'CH01', tag: 'T-1005', taxon: 'Acinonyx jubatus', x: 0.5, y: -1.0, step: 0.4 },
];
const PULL = 0.1;

const deployments = traps.map((trap) => ({
  deploymentID: trap.deploymentID,
  locationName: `Olkeri ${trap.deploymentID}`,
  ...toLatLon(trap.x, trap.y),
}));

const rawObservations = [];
for (const trap of traps) {
  for (let day = 0; day < CAMERA_DAYS; day++) {
    for (let n = poisson(trap.rate); n > 0; n--) {
      const species = pickSpecies();
      rawObservations.push({
        deploymentID: trap.deploymentID,
        time: now - (day + rand()) * DAY_MS,
        scientificName: species.scientificName,
        // Squared so that small groups are more common than large ones.
        count: 1 + Math.floor(rand() ** 2 * species.maxCount),
      });
    }
  }
}
for (const event of rhinoEvents) {
  rawObservations.push({
    deploymentID: event.deploymentID,
    time: now - (event.daysAgo + rand()) * DAY_MS,
    scientificName: rhino.scientificName,
    count: 1,
  });
}

// Drop sensitive species first, then number the records, so the IDs have no
// gaps that show where a record was removed.
const publicObservations = withoutSensitive(rawObservations);
const observations = publicObservations
  .sort((a, b) => a.time - b.time)
  .map(({ time, deploymentID, scientificName, count }, i) => ({
    observationID: `obs_${String(i + 1).padStart(4, '0')}`,
    deploymentID,
    eventStart: iso(Math.floor(time / 1000) * 1000),
    scientificName,
    count,
  }));

const fixes = [];
for (const animal of animals) {
  let { x, y } = animal;
  for (let hoursAgo = COLLAR_HOURS - 1; hoursAgo >= 0; hoursAgo--) {
    x += PULL * (animal.x - x) + animal.step * gaussian();
    y += PULL * (animal.y - y) + animal.step * gaussian();
    const position = toLatLon(x, y);
    fixes.push({
      timestamp: iso(now - hoursAgo * HOUR_MS),
      'location-lat': position.latitude,
      'location-long': position.longitude,
      'individual-local-identifier': animal.id,
      'tag-local-identifier': animal.tag,
      'individual-taxon-canonical-name': animal.taxon,
    });
  }
}

const taxonomic = [...cameraSpecies, rhino]
  .filter((s) => !isSensitive(s.scientificName))
  .map(({ scientificName, vernacularName }) => ({ scientificName, vernacularName }));

// One record per line keeps the file readable and the git diff small.
const lines = (records) => `[\n${records.map((r) => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]`;
const json = `{
  "referenceTime": ${JSON.stringify(iso(now))},
  "seed": ${SEED},
  "taxonomic": ${lines(taxonomic)},
  "lodges": ${lines(lodges)},
  "deployments": ${lines(deployments)},
  "observations": ${lines(observations)},
  "fixes": ${lines(fixes)}
}
`;
const outFile = new URL('../data/data.json', import.meta.url);
writeFileSync(outFile, json);

console.log(`Reference time: ${iso(now)}`);
console.log(`Observations written: ${observations.length}`);
console.log(`Sensitive records dropped: ${rawObservations.length - publicObservations.length}`);
console.log(`Collar fixes written: ${fixes.length}`);
