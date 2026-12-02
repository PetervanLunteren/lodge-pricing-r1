// Pricing logic for the lodge demo. Pure functions: no DOM, no fetch, no clock.
//
//   price = clamp(base * (1 + MAX_UPLIFT * tanh(S / S0)), floor, ceiling)
//
// S is the wildlife score of a lodge: species-weighted camera trap detections
// near the lodge in the last week, plus a bonus for each collared animal that
// came close in the last day.

export const DETECTION_RADIUS_KM = 2;
export const DETECTION_WINDOW_DAYS = 7;
export const COLLAR_RADIUS_KM = 1;
export const COLLAR_WINDOW_DAYS = 1;
export const COLLAR_BONUS = 10;
export const MAX_UPLIFT = 0.3;
export const S0 = 60;

// Species that must never affect a price or appear anywhere in the output.
// A price jump near a lodge would tell a poacher where the animal is.
export const SENSITIVE_SPECIES = new Set(['Diceros bicornis']);

// Weight per individual detected. Rare species weigh more.
export const SPECIES_WEIGHTS = {
  'Panthera pardus': 5,
  'Acinonyx jubatus': 5,
  'Panthera leo': 4,
  'Loxodonta africana': 3,
  'Giraffa tippelskirchi': 2,
  'Syncerus caffer': 1.5,
  'Crocuta crocuta': 1.5,
  'Equus quagga': 0.5,
  'Damaliscus lunatus': 0.5,
  'Phacochoerus africanus': 0.5,
  'Aepyceros melampus': 0.3,
  'Eudorcas thomsonii': 0.3,
  'Connochaetes taurinus': 0.2,
};
export const DEFAULT_WEIGHT = 1;

const DAY_MS = 24 * 60 * 60 * 1000;
const EARTH_RADIUS_KM = 6371;

export function isSensitive(scientificName) {
  return SENSITIVE_SPECIES.has(scientificName);
}

// Works for any list of records with a scientificName.
export function withoutSensitive(records) {
  return records.filter((r) => !isSensitive(r.scientificName));
}

export function speciesWeight(scientificName) {
  if (isSensitive(scientificName)) return 0;
  return SPECIES_WEIGHTS[scientificName] ?? DEFAULT_WEIGHT;
}

// Great-circle distance between two points given as [latitude, longitude].
export function haversineKm([lat1, lon1], [lat2, lon2]) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

// True if `time` lies in the `days` before `now`, `now` included.
export function inWindow(time, now, days) {
  const age = new Date(now).getTime() - new Date(time).getTime();
  return age >= 0 && age < days * DAY_MS;
}

// windowDays is the look-back window for camera trap detections. The collar
// window is fixed.
export function wildlifeScore(
  lodge,
  { deployments, observations, fixes },
  now,
  windowDays = DETECTION_WINDOW_DAYS,
) {
  const lodgePos = [lodge.latitude, lodge.longitude];

  const nearbyTraps = new Set(
    deployments
      .filter((d) => haversineKm(lodgePos, [d.latitude, d.longitude]) <= DETECTION_RADIUS_KM)
      .map((d) => d.deploymentID),
  );
  let score = 0;
  for (const obs of observations) {
    if (!nearbyTraps.has(obs.deploymentID)) continue;
    if (!inWindow(obs.eventStart, now, windowDays)) continue;
    score += speciesWeight(obs.scientificName) * obs.count;
  }

  const nearbyAnimals = new Set();
  for (const fix of fixes) {
    if (isSensitive(fix['individual-taxon-canonical-name'])) continue;
    if (!inWindow(fix.timestamp, now, COLLAR_WINDOW_DAYS)) continue;
    const fixPos = [fix['location-lat'], fix['location-long']];
    if (haversineKm(lodgePos, fixPos) <= COLLAR_RADIUS_KM) {
      nearbyAnimals.add(fix['individual-local-identifier']);
    }
  }
  return score + COLLAR_BONUS * nearbyAnimals.size;
}

export function nightlyPrice(lodge, score) {
  const raw = lodge.baseRate * (1 + MAX_UPLIFT * Math.tanh(score / S0));
  return Math.round(Math.min(Math.max(raw, lodge.floor), lodge.ceiling));
}

// One row per lodge. The map and the table both read from this.
export function priceLodges(data, now, windowDays = DETECTION_WINDOW_DAYS) {
  return data.lodges.map((lodge) => {
    const score = wildlifeScore(lodge, data, now, windowDays);
    return { lodge, score, price: nightlyPrice(lodge, score) };
  });
}
