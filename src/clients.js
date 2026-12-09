// Moduły pobierające dane: WMDB i OpenStreetMap (szczyty), Wikipedia (opis), Open-Meteo (pogoda).

const cfg = require('./config');
const { fetchJson } = require('./http');
const { cached } = require('./cache');
const clean = require('./clean');
const { db } = require('./db');
const { HttpError } = require('./respond');
const encode = encodeURIComponent;
const upsert =
  db.prepare(`INSERT INTO mountains(external_id,canonical,name,elevation_m,prominence_m,lat,lon,country,region,official_difficulty)
 VALUES(@external_id,@canonical,@name,@elevation_m,@prominence_m,@lat,@lon,@country,@region,@official_difficulty)
 ON CONFLICT(external_id) DO UPDATE SET canonical=excluded.canonical,name=excluded.name,elevation_m=excluded.elevation_m,prominence_m=excluded.prominence_m,
 lat=excluded.lat,lon=excluded.lon,country=excluded.country,region=excluded.region,official_difficulty=excluded.official_difficulty,updated_at=CURRENT_TIMESTAMP`);
const byExt = db.prepare('SELECT * FROM mountains WHERE external_id=?');
const save = (items) =>
  db.transaction(() =>
    items.map((m) => {
      upsert.run(m);
      return byExt.get(m.external_id);
    }),
  )();

async function searchMountains(q, country = '') {
  // WMDB, a gdy błąd lub brak wyników: OpenStreetMap (Nominatim)
  const query = q + (country ? ' c:' + country : '');
  let items = [],
    err = null;
  try {
    const raw = await cached('wmdb:s:' + query, cfg.ttl.search, () =>
      fetchJson(`${cfg.wmdb}/mountains/search?query=${encode(query)}`),
    );
    const r = clean.cleanList(raw);
    if (r.dropped)
      console.warn(
        'Odrzucono rekordów:',
        r.dropped,
        JSON.stringify(r.sample).slice(0, 300),
      );
    items = r.items;
  } catch (e) {
    err = e;
    console.warn('WMDB niedostępne:', e.code, e.message);
  }
  if (!items.length) {
    const u = `https://nominatim.openstreetmap.org/search?q=${encode(q)}&format=json&limit=40&extratags=1&addressdetails=1&accept-language=en${country ? '&countrycodes=' + country : ''}`;
    try {
      items = clean.cleanOsmList(
        await cached('osm:s:' + q + '|' + country, cfg.ttl.search, () => fetchJson(u)),
      );
    } catch (e) {
      console.warn('OpenStreetMap niedostępne:', e.code, e.message);
      if (err) throw e;
    }
  }
  return save(items);
}
async function getMountain(key) {
  // szczegóły: WMDB; przy awarii lub dla szczytów z OSM bierzemy zapisany wcześniej rekord
  let err = null;
  if (!key.startsWith('osm-'))
    try {
      const raw = await cached('wmdb:d:' + key, cfg.ttl.detail, () =>
        fetchJson(`${cfg.wmdb}/mountains/${encode(key)}`),
      );
      const m = clean.cleanMountain(raw?.mountain || raw?.result || raw?.data || raw);
      if (!m)
        throw new HttpError(502, 'BAD_DATA', 'API zwróciło niepoprawne dane szczytu.');
      return save([m])[0];
    } catch (e) {
      err = e;
    }
  const local = db
    .prepare('SELECT * FROM mountains WHERE canonical=? OR external_id=?')
    .get(key, key);
  if (local) return local;
  throw err || new HttpError(404, 'NOT_FOUND', 'Nie znaleziono szczytu.');
}
async function getWiki(name) {
  // Wikipedia: opis i zdjęcie (pl, potem en)
  return cached('wiki:' + name, cfg.ttl.wiki, async () => {
    for (const l of ['pl', 'en'])
      for (const t of new Set([
        name,
        name.replace(/^(Mount|Mt\.?|Mont|Monte)\s+/i, ''),
      ])) {
        try {
          const w = clean.cleanWiki(
            await fetchJson(
              `https://${l}.wikipedia.org/api/rest_v1/page/summary/${encode(t.replace(/ /g, '_'))}`,
              { retries: 0 },
            ),
          );
          if (w) return { ...w, lang: l };
        } catch {}
      }
    return null;
  });
}
async function getForecast(lat, lon, el) {
  // Open-Meteo: prognoza 7 dni dla wysokości szczytu
  const u = `${cfg.meteoUrl}?latitude=${lat}&longitude=${lon}${el != null ? `&elevation=${el}` : ''}&daily=weather_code,temperature_2m_max,temperature_2m_min,wind_speed_10m_max,wind_gusts_10m_max,precipitation_sum&forecast_days=7&timezone=auto`;
  const f = clean.cleanForecast(
    await cached(`meteo:${lat},${lon},${el}`, cfg.ttl.weather, () => fetchJson(u)),
  );
  if (!f) throw new HttpError(502, 'BAD_DATA', 'API zwróciło niepoprawną prognozę.');
  return f;
}
module.exports = { searchMountains, getMountain, getWiki, getForecast };
