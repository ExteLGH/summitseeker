// Walidacja, czyszczenie i normalizacja danych z API oraz sprawdzanie parametrów od użytkownika.

const { HttpError } = require('./respond');
const LEVELS = ['łatwa', 'średnia', 'trudna', 'bardzo trudna'];
const num = (v) => {
  if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const str = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const level = (m) =>
  m == null
    ? 'brak danych'
    : m < 1500
      ? 'łatwa'
      : m < 2500
        ? 'średnia'
        : m < 4000
          ? 'trudna'
          : 'bardzo trudna';

// WMDB -> rekord zgodny z tabelą mountains; null = rekord niepoprawny (brak id/nazwy/współrzędnych)
function cleanMountain(r) {
  if (!r || typeof r !== 'object') return null;
  const id = str(String(r.id ?? r.canonical_url ?? '')),
    name = str(r.name),
    lat = num(r.latitude ?? r.lat),
    lon = num(r.longitude ?? r.lng ?? r.lon);
  if (
    !id ||
    !name ||
    lat === null ||
    lon === null ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180
  )
    return null;
  let el = num(r.elevation_m ?? r.elevation);
  if (el === null && num(r.elevation_ft) !== null) el = num(r.elevation_ft) * 0.3048;
  if (el !== null && (el < 0 || el > 9000)) el = null; // nierealna wysokość = brak danych
  const pr = num(r.prominence_m);
  return {
    external_id: id,
    canonical: str(r.canonical_url),
    name,
    elevation_m: el === null ? null : Math.round(el),
    prominence_m: pr === null || pr < 0 ? null : Math.round(pr),
    lat,
    lon,
    country: str(r.country_name),
    region: str(r.province_name) || str(r.region_name),
    official_difficulty: str(String(r.difficulty_level ?? '')),
  };
}
// Nominatim (OpenStreetMap) -> ten sam format co WMDB; tylko obiekty natural=peak/volcano
function cleanOsm(r) {
  if (!r || r.class !== 'natural' || !['peak', 'volcano'].includes(r.type)) return null;
  const ele = String(r.extratags?.ele ?? '')
      .replace(/\s/g, '')
      .replace(',', '.')
      .match(/\d+(\.\d+)?/),
    id = 'osm-' + r.osm_type + r.osm_id;
  return cleanMountain({
    id,
    canonical_url: id,
    name: r.name,
    latitude: r.lat,
    longitude: r.lon,
    elevation_m: ele ? ele[0] : null,
    country_name: r.address?.country,
    province_name: r.address?.state || r.address?.county,
  });
}
function cleanOsmList(raw) {
  const items = (Array.isArray(raw) ? raw : []).map(cleanOsm).filter(Boolean);
  return items.filter(
    (m, i) => items.findIndex((x) => x.external_id === m.external_id) === i,
  );
}
function cleanList(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : [raw?.results, raw?.mountains, raw?.data].find(Array.isArray) || [];
  const items = arr.map(cleanMountain).filter(Boolean);
  return {
    items,
    dropped: arr.length - items.length,
    sample: arr.find((x) => !cleanMountain(x)),
  };
}
// rekord z bazy -> format dla frontendu (trudność z WMDB albo szacowana z wysokości)
const present = (m) => ({
  id: m.external_id,
  name: m.name,
  elevation_m: m.elevation_m,
  prominence_m: m.prominence_m,
  lat: m.lat,
  lon: m.lon,
  country: m.country,
  region: m.region,
  canonical: m.canonical,
  difficulty: m.official_difficulty || level(m.elevation_m),
  official_difficulty: !!m.official_difficulty,
});
const cleanWiki = (d) =>
  d && d.type === 'standard' && str(d.extract)
    ? {
        extract: d.extract.trim(),
        thumb: d.thumbnail?.source || null,
        image: d.originalimage?.source || null,
        url: d.content_urls?.desktop?.page || null,
      }
    : null;
const cleanForecast = (r) => {
  const d = r?.daily;
  if (!d || !Array.isArray(d.time) || !d.time.length) return null;
  return d.time.map((date, i) => ({
    date,
    code: num(d.weather_code?.[i]),
    tmax: num(d.temperature_2m_max?.[i]),
    tmin: num(d.temperature_2m_min?.[i]),
    wind: num(d.wind_speed_10m_max?.[i]),
    gust: num(d.wind_gusts_10m_max?.[i]),
    precip: num(d.precipitation_sum?.[i]),
  }));
};
// walidacja parametrów wyszukiwania
function parseSearch(q) {
  const bad = (m) => {
    throw new HttpError(400, 'VALIDATION', m);
  };
  const text = str(q.q) || '';
  if (text.length < 2 || text.length > 80)
    bad('Nazwa szczytu musi mieć od 2 do 80 znaków.');
  const country = (str(q.country) || '').toLowerCase();
  if (country && !/^[a-z]{2}$/.test(country)) bad('Kraj to dwuliterowy kod, np. pl.');
  const min = q.min === undefined || q.min === '' ? 0 : num(q.min),
    max = q.max === undefined || q.max === '' ? 99999 : num(q.max);
  if (min === null || max === null || min < 0 || max < min)
    bad('Niepoprawny zakres wysokości.');
  const difficulty = str(q.difficulty) || '';
  if (difficulty && !LEVELS.includes(difficulty)) bad('Niepoprawna trudność.');
  return { q: text, country, min, max, difficulty };
}
module.exports = {
  num,
  str,
  cleanMountain,
  cleanList,
  cleanOsmList,
  present,
  cleanWiki,
  cleanForecast,
  parseSearch,
};
