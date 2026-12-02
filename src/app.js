// Loads the data, prices the lodges with pricing.js and draws the map and table.
// Leaflet is loaded with a script tag in index.html and is available as `L`.

import {
  COLLAR_BONUS,
  COLLAR_RADIUS_KM,
  DETECTION_RADIUS_KM,
  DETECTION_WINDOW_DAYS,
  MAX_UPLIFT,
  S0,
  inWindow,
  priceLodges,
  withoutSensitive,
} from './pricing.js';

const COLLAR_COLOURS = {
  'Loxodonta africana': '#29b6f6',
  'Panthera leo': '#ffb300',
  'Acinonyx jubatus': '#ec407a',
};

const usd = (amount) => `$${amount.toLocaleString('en-US')}`;
const daysText = (days) => (days === 1 ? '1 day' : `${days} days`);
const localTime = (time) =>
  new Date(time).toLocaleString('en-GB', {
    timeZone: 'Africa/Nairobi',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function drawTable(rows) {
  document.getElementById('lodge-rows').innerHTML = rows
    .map(({ lodge, score, price }) => {
      const limit = price === lodge.ceiling ? ' <small>(ceiling)</small>' : '';
      return `<tr>
        <td>${escapeHtml(lodge.name)}</td>
        <td>${usd(lodge.baseRate)}</td>
        <td>${score.toFixed(1)}</td>
        <td><b>${usd(price)}</b>${limit}</td>
      </tr>`;
    })
    .join('');
}

function trapPopup(deployment, observations, commonName, now, windowDays) {
  const counts = new Map();
  for (const obs of observations) {
    if (obs.deploymentID !== deployment.deploymentID) continue;
    if (!inWindow(obs.eventStart, now, windowDays)) continue;
    counts.set(obs.scientificName, (counts.get(obs.scientificName) ?? 0) + obs.count);
  }
  const items = [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([species, count]) => `<li>${escapeHtml(commonName(species))}: ${count}</li>`)
    .join('');
  const period = windowDays === 1 ? 'last day' : `last ${windowDays} days`;
  const body = items
    ? `Animals in the ${period}:<ul class="popup-list">${items}</ul>`
    : `No detections in the ${period}.`;
  return `<b>Camera trap ${escapeHtml(deployment.deploymentID)}</b><br>${body}`;
}

// The most recent fix of each collared animal.
function lastFixes(fixes) {
  const last = new Map();
  for (const fix of fixes) {
    const id = fix['individual-local-identifier'];
    if (!last.has(id) || fix.timestamp > last.get(id).timestamp) last.set(id, fix);
  }
  return [...last.values()];
}

function lodgeMarkers({ lodge, score, price }) {
  const position = [lodge.latitude, lodge.longitude];
  return [
    L.circle(position, {
      radius: DETECTION_RADIUS_KM * 1000,
      color: '#fff',
      weight: 1,
      dashArray: '4',
      fill: false,
      interactive: false,
    }),
    L.marker(position, {
      icon: L.divIcon({
        className: '',
        iconSize: [0, 0],
        html: `<div class="lodge-label">${escapeHtml(lodge.name)}<b>${usd(price)}</b></div>`,
      }),
    }).bindPopup(
      `<b>${escapeHtml(lodge.name)}</b><br>
       Base rate: ${usd(lodge.baseRate)}<br>
       Wildlife score: ${score.toFixed(1)}<br>
       Today's price: ${usd(price)}<br>
       Floor ${usd(lodge.floor)}, ceiling ${usd(lodge.ceiling)}`,
    ),
  ];
}

// Draws everything that does not depend on the look-back window. Returns the
// parts that do, so that they can be updated when the slider moves.
function createMap(data, commonName) {
  const satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    { maxZoom: 17, attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics' },
  );
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  });

  const trapMarkers = data.deployments.map((deployment) => ({
    deployment,
    marker: L.circleMarker([deployment.latitude, deployment.longitude], {
      radius: 5,
      color: '#333',
      weight: 1,
      fillColor: '#fff',
      fillOpacity: 1,
    }).bindPopup(''),
  }));
  const traps = L.layerGroup(trapMarkers.map((t) => t.marker));

  const animals = L.layerGroup(
    lastFixes(data.fixes).map((fix) => {
      const taxon = fix['individual-taxon-canonical-name'];
      return L.circleMarker([fix['location-lat'], fix['location-long']], {
        radius: 8,
        color: '#fff',
        weight: 2,
        fillColor: COLLAR_COLOURS[taxon] ?? '#9e9e9e',
        fillOpacity: 1,
      }).bindPopup(
        `<b>${escapeHtml(fix['individual-local-identifier'])}</b>, ${escapeHtml(commonName(taxon))}<br>
         Last position: ${localTime(fix.timestamp)}`,
      );
    }),
  );

  const lodges = L.layerGroup();

  const map = L.map('map', { layers: [satellite, traps, animals, lodges] });
  L.control
    .layers(
      { Satellite: satellite, OpenStreetMap: osm },
      { Lodges: lodges, 'Camera traps': traps, 'Collared animals': animals },
      { collapsed: false },
    )
    .addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  map.fitBounds(
    [...data.deployments, ...data.lodges].map((p) => [p.latitude, p.longitude]),
    { padding: [30, 30] },
  );
  return { lodges, trapMarkers };
}

async function main() {
  const response = await fetch('data/data.json');
  if (!response.ok) throw new Error(`data/data.json gave status ${response.status}`);
  const data = await response.json();

  // The data file should hold no sensitive species. Filter once more here, so
  // nothing below can show them if a file with such records is ever loaded.
  data.observations = withoutSensitive(data.observations);

  const now = data.referenceTime;
  const names = new Map(data.taxonomic.map((t) => [t.scientificName, t.vernacularName]));
  const commonName = (scientificName) => names.get(scientificName) ?? scientificName;

  const { lodges, trapMarkers } = createMap(data, commonName);
  const slider = document.getElementById('window-days');
  const sliderValue = document.getElementById('window-days-value');

  // Everything that depends on the look-back window is drawn here.
  function render() {
    const windowDays = Number(slider.value);
    const rows = priceLodges(data, now, windowDays);

    sliderValue.textContent = daysText(windowDays);
    drawTable(rows);
    lodges.clearLayers();
    for (const marker of rows.flatMap(lodgeMarkers)) lodges.addLayer(marker);
    for (const { deployment, marker } of trapMarkers) {
      marker.setPopupContent(trapPopup(deployment, data.observations, commonName, now, windowDays));
    }
    document.getElementById('formula').textContent =
      `price = clamp(base × (1 + ${MAX_UPLIFT} × tanh(S / ${S0})), floor, ceiling). ` +
      `S is the sum of species weight × animals detected by camera traps within ` +
      `${DETECTION_RADIUS_KM} km in the last ${daysText(windowDays)}, plus ${COLLAR_BONUS} ` +
      `for each collared animal within ${COLLAR_RADIUS_KM} km in the last 24 hours. ` +
      `S is a sum, so a longer window gives higher prices.`;
  }

  slider.value = DETECTION_WINDOW_DAYS;
  slider.disabled = false;
  slider.addEventListener('input', render);
  render();

  document.getElementById('status').textContent = `Data as of ${localTime(now)} (East Africa Time).`;
}

main().catch((error) => {
  document.getElementById('status').textContent =
    `Could not load the data: ${error.message}. Start the page with "npm run serve".`;
});
