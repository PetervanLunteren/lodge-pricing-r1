import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLLAR_BONUS,
  DEFAULT_WEIGHT,
  MAX_UPLIFT,
  S0,
  SPECIES_WEIGHTS,
  haversineKm,
  inWindow,
  nightlyPrice,
  priceLodges,
  wildlifeScore,
  withoutSensitive,
} from '../src/pricing.js';

const NOW = '2026-12-02T12:00:00Z';
const KM_PER_DEGREE = 111.195;
const LODGE = { name: 'Test', latitude: -1.3, longitude: 35.2, baseRate: 500, floor: 400, ceiling: 700 };

const hoursAgo = (h) => new Date(new Date(NOW).getTime() - h * 3600e3).toISOString();
const trapAt = (deploymentID, kmNorth) => ({
  deploymentID,
  latitude: LODGE.latitude + kmNorth / KM_PER_DEGREE,
  longitude: LODGE.longitude,
});
const obs = (deploymentID, scientificName, count, ageHours = 1) => ({
  deploymentID,
  eventStart: hoursAgo(ageHours),
  scientificName,
  count,
});
const fix = (id, kmNorth, ageHours, taxon = 'Panthera leo') => ({
  timestamp: hoursAgo(ageHours),
  'location-lat': LODGE.latitude + kmNorth / KM_PER_DEGREE,
  'location-long': LODGE.longitude,
  'individual-local-identifier': id,
  'individual-taxon-canonical-name': taxon,
});
const score = ({ deployments = [trapAt('near', 1)], observations = [], fixes = [] }) =>
  wildlifeScore(LODGE, { deployments, observations, fixes }, NOW);

test('haversineKm: one degree of latitude is about 111.2 km', () => {
  assert.ok(Math.abs(haversineKm([0, 35], [1, 35]) - 111.195) < 0.01);
  assert.equal(haversineKm([-1.3, 35.2], [-1.3, 35.2]), 0);
});

test('inWindow: includes now, excludes the far edge and the future', () => {
  assert.equal(inWindow(NOW, NOW, 1), true);
  assert.equal(inWindow(hoursAgo(23.9), NOW, 1), true);
  assert.equal(inWindow(hoursAgo(24), NOW, 1), false);
  assert.equal(inWindow(hoursAgo(-1), NOW, 1), false);
});

test('score: nothing nearby gives 0', () => {
  assert.equal(score({}), 0);
});

test('score: weight times count, summed over species', () => {
  const observations = [obs('near', 'Panthera leo', 2), obs('near', 'Connochaetes taurinus', 10)];
  const expected = 2 * SPECIES_WEIGHTS['Panthera leo'] + 10 * SPECIES_WEIGHTS['Connochaetes taurinus'];
  assert.equal(score({ observations }), expected);
});

test('score: unknown species gets the default weight', () => {
  assert.equal(score({ observations: [obs('near', 'Orycteropus afer', 3)] }), 3 * DEFAULT_WEIGHT);
});

test('score: only traps within 2 km count', () => {
  const deployments = [trapAt('inside', 1.99), trapAt('outside', 2.01)];
  const lion = SPECIES_WEIGHTS['Panthera leo'];
  assert.equal(score({ deployments, observations: [obs('inside', 'Panthera leo', 1)] }), lion);
  assert.equal(score({ deployments, observations: [obs('outside', 'Panthera leo', 1)] }), 0);
});

test('score: only detections of the last 7 days count', () => {
  const lion = SPECIES_WEIGHTS['Panthera leo'];
  assert.equal(score({ observations: [obs('near', 'Panthera leo', 1, 7 * 24 - 1)] }), lion);
  assert.equal(score({ observations: [obs('near', 'Panthera leo', 1, 7 * 24 + 1)] }), 0);
  assert.equal(score({ observations: [obs('near', 'Panthera leo', 1, -1)] }), 0);
});

test('score: the look-back window can be set', () => {
  const lion = SPECIES_WEIGHTS['Panthera leo'];
  const data = {
    deployments: [trapAt('near', 1)],
    observations: [obs('near', 'Panthera leo', 1, 12), obs('near', 'Panthera leo', 1, 20 * 24)],
    fixes: [],
  };
  assert.equal(wildlifeScore(LODGE, data, NOW, 1), lion);
  assert.equal(wildlifeScore(LODGE, data, NOW, 7), lion);
  assert.equal(wildlifeScore(LODGE, data, NOW, 30), 2 * lion);
  assert.equal(priceLodges({ ...data, lodges: [LODGE] }, NOW, 30)[0].score, 2 * lion);
});

test('score: the look-back window does not change the collar window', () => {
  assert.equal(wildlifeScore(LODGE, { deployments: [], observations: [], fixes: [fix('LI01', 0.5, 25)] }, NOW, 30), 0);
});

test('rhino: detections never change the score or the price', () => {
  const others = [obs('near', 'Loxodonta africana', 4), obs('near', 'Equus quagga', 6)];
  const withRhino = [...others, obs('near', 'Diceros bicornis', 3), obs('near', 'Diceros bicornis', 1, 30)];
  assert.equal(score({ observations: withRhino }), score({ observations: others }));
  assert.equal(
    nightlyPrice(LODGE, score({ observations: withRhino })),
    nightlyPrice(LODGE, score({ observations: others })),
  );
  assert.equal(score({ observations: [obs('near', 'Diceros bicornis', 5)] }), 0);
});

test('rhino: a collared rhino gives no bonus', () => {
  assert.equal(score({ fixes: [fix('RH01', 0.1, 1, 'Diceros bicornis')] }), 0);
});

test('rhino: withoutSensitive removes the records and keeps the rest', () => {
  const records = [obs('near', 'Diceros bicornis', 1), obs('near', 'Panthera leo', 1)];
  assert.deepEqual(withoutSensitive(records).map((r) => r.scientificName), ['Panthera leo']);
});

test('collar bonus: only within 1 km', () => {
  assert.equal(score({ fixes: [fix('LI01', 0.99, 1)] }), COLLAR_BONUS);
  assert.equal(score({ fixes: [fix('LI01', 1.01, 1)] }), 0);
});

test('collar bonus: only in the last 24 hours', () => {
  assert.equal(score({ fixes: [fix('LI01', 0.5, 23)] }), COLLAR_BONUS);
  assert.equal(score({ fixes: [fix('LI01', 0.5, 25)] }), 0);
});

test('collar bonus: an animal counts once, each animal counts', () => {
  const fixes = [fix('LI01', 0.2, 1), fix('LI01', 0.3, 2), fix('LI01', 0.4, 3), fix('EL01', 0.5, 4)];
  assert.equal(score({ fixes }), 2 * COLLAR_BONUS);
});

test('score: detections and collar bonus add up', () => {
  const total = score({ observations: [obs('near', 'Panthera leo', 1)], fixes: [fix('EL01', 0.5, 1)] });
  assert.equal(total, SPECIES_WEIGHTS['Panthera leo'] + COLLAR_BONUS);
});

test('price: score 0 gives the base rate', () => {
  assert.equal(nightlyPrice(LODGE, 0), 500);
});

test('price: follows the tanh curve and is rounded to whole dollars', () => {
  assert.equal(nightlyPrice(LODGE, S0), Math.round(500 * (1 + MAX_UPLIFT * Math.tanh(1))));
  assert.equal(nightlyPrice(LODGE, 1e6), 650);
});

test('price: rises with the score', () => {
  assert.ok(nightlyPrice(LODGE, 20) < nightlyPrice(LODGE, 40));
});

test('price: clamped to ceiling and floor', () => {
  assert.equal(nightlyPrice({ ...LODGE, ceiling: 600 }, 1e6), 600);
  assert.equal(nightlyPrice({ ...LODGE, floor: 520 }, 0), 520);
});

test('priceLodges: one row per lodge with score and price', () => {
  const data = {
    lodges: [LODGE, { ...LODGE, name: 'Far', latitude: -2 }],
    deployments: [trapAt('near', 1)],
    observations: [obs('near', 'Panthera leo', 5)],
    fixes: [],
  };
  const rows = priceLodges(data, NOW);
  assert.deepEqual(rows.map((r) => r.lodge.name), ['Test', 'Far']);
  assert.equal(rows[0].score, 20);
  assert.equal(rows[0].price, nightlyPrice(LODGE, 20));
  assert.equal(rows[1].score, 0);
  assert.equal(rows[1].price, 500);
});
