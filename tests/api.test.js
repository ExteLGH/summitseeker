// Testy funkcjonalne backendu. Uruchomienie: npm test
// Zewnętrzne API (WMDB, OpenStreetMap, Wikipedia, Open-Meteo) są udawane, dzięki czemu można
// sprawdzić również sytuacje awaryjne: API nie odpowiada, zwraca błąd albo śmieciowe dane.

process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:'; // osobna, tymczasowa baza tylko na czas testów
process.env.API_TIMEOUT_MS = '150'; // krótki timeout, żeby test "API nie odpowiada" trwał krótko
process.env.JWT_SECRET = 'test-secret';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

// ---------- Udawane zewnętrzne API ----------
const realFetch = global.fetch;
let upstream = {}; // zachowanie każdego API w danym teście

const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const down = () => {
  throw new TypeError('fetch failed'); // tak wygląda brak połączenia
};
const hang = (url, options) =>
  new Promise((resolve, reject) =>
    options.signal.addEventListener('abort', () =>
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
    ),
  );

global.fetch = async (url, options) => {
  url = String(url);
  if (url.startsWith('http://127.0.0.1')) return realFetch(url, options); // zapytania do naszej aplikacji
  const host = ['akyatbundok', 'nominatim', 'wikipedia', 'open-meteo'].find((h) => url.includes(h));
  return upstream[host](url, options);
};

const RYSY = {
  id: 'a1', name: 'Rysy', latitude: 49.18, longitude: 20.09, elevation_m: 2501,
  country_name: 'Slovakia', region_name: 'Prešov', canonical_url: 'rysy-sk', difficulty_level: null,
};
const OSM_RYSY = {
  osm_type: 'node', osm_id: 7, lat: '49.1795', lon: '20.0881', name: 'Rysy',
  class: 'natural', type: 'peak', extratags: { ele: '2499' }, address: { country: 'Poland' },
};
const FORECAST = {
  daily: {
    time: ['2026-11-05', '2026-11-06'], weather_code: [0, 61],
    temperature_2m_max: [4, 2], temperature_2m_min: [-3, -5],
    wind_speed_10m_max: [20, 30], wind_gusts_10m_max: [45, 60], precipitation_sum: [0, 8.5],
  },
};

// Domyślnie wszystkie API działają poprawnie
const healthy = () => ({
  akyatbundok: (url) => json(url.includes('/search') ? { results: [RYSY] } : { mountain: RYSY }),
  nominatim: () => json([OSM_RYSY]),
  wikipedia: () => json({ type: 'standard', extract: 'Opis szczytu.', content_urls: { desktop: { page: 'http://w' } } }),
  'open-meteo': () => json(FORECAST),
});

// ---------- Uruchomienie aplikacji ----------
const { db } = require('../src/db');
const app = require('../src/app');
let server;
let baseUrl;

before(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = 'http://127.0.0.1:' + server.address().port;
});
after(() => server.close());
beforeEach(() => {
  upstream = healthy();
  db.prepare('DELETE FROM api_cache').run();
});

// Wywołanie naszego API w teście
async function call(path, { method = 'GET', body, token } = {}) {
  const response = await realFetch(baseUrl + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
}

// ---------- Testy ----------
describe('Wyszukiwanie szczytów', () => {
  it('zwraca oczyszczone dane z WMDB w jednolitym formacie', async () => {
    const { status, body } = await call('/api/mountains?q=rysy');
    assert.equal(status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.data[0].name, 'Rysy');
    assert.equal(body.data[0].difficulty, 'trudna'); // 2501 m, szacunek z wysokości
    assert.equal(body.data[0].official_difficulty, false);
  });

  it('odrzuca rekordy bez współrzędnych', async () => {
    upstream.akyatbundok = () => json({ results: [RYSY, { id: 'x', name: 'Bez lokalizacji' }] });
    const { body } = await call('/api/mountains?q=rysy');
    assert.equal(body.data.length, 1);
  });

  it('filtruje po wysokości i trudności', async () => {
    assert.equal((await call('/api/mountains?q=rysy&min=3000')).body.data.length, 0);
    assert.equal((await call('/api/mountains?q=rysy&difficulty=łatwa')).body.data.length, 0);
    assert.equal((await call('/api/mountains?q=rysy&difficulty=trudna')).body.data.length, 1);
  });

  it('używa OpenStreetMap, gdy WMDB nie działa (brak połączenia)', async () => {
    upstream.akyatbundok = down;
    const { status, body } = await call('/api/mountains?q=rysy');
    assert.equal(status, 200);
    assert.equal(body.data[0].canonical, 'osm-node7');
    assert.equal(body.data[0].elevation_m, 2499);
  });

  it('używa OpenStreetMap, gdy WMDB zwraca błąd 500', async () => {
    upstream.akyatbundok = () => json({}, 500);
    const { status } = await call('/api/mountains?q=rysy');
    assert.equal(status, 200);
  });

  it('zwraca czytelny błąd 502, gdy żadne API nie działa', async () => {
    upstream.akyatbundok = down;
    upstream.nominatim = down;
    const { status, body } = await call('/api/mountains?q=rysy');
    assert.equal(status, 502);
    assert.equal(body.ok, false);
    assert.equal(body.error.code, 'UPSTREAM_UNREACHABLE');
  });

  it('zwraca błąd 504, gdy API nie odpowiada w czasie (timeout)', async () => {
    upstream.akyatbundok = hang;
    upstream.nominatim = hang;
    const { status, body } = await call('/api/mountains?q=rysy');
    assert.equal(status, 504);
    assert.equal(body.error.code, 'UPSTREAM_TIMEOUT');
  });

  it('po awarii API zwraca ostatnio zapisane dane z cache', async () => {
    await call('/api/mountains?q=rysy'); // zapisuje odpowiedź w cache
    db.prepare('UPDATE api_cache SET fetched_at = 0').run(); // cache jest już "przeterminowany"
    upstream.akyatbundok = down;
    upstream.nominatim = down;
    const { status, body } = await call('/api/mountains?q=rysy');
    assert.equal(status, 200);
    assert.equal(body.data[0].name, 'Rysy');
  });

  it('nie pobiera drugi raz tych samych danych (cache)', async () => {
    let calls = 0;
    upstream.akyatbundok = (url) => (calls++, json({ results: [RYSY] }));
    await call('/api/mountains?q=rysy');
    await call('/api/mountains?q=rysy');
    assert.equal(calls, 1);
  });

  it('waliduje parametry (400)', async () => {
    for (const query of ['q=a', 'q=rysy&country=polska', 'q=rysy&min=5&max=1', 'q=rysy&difficulty=pies']) {
      const { status, body } = await call('/api/mountains?' + query);
      assert.equal(status, 400, query);
      assert.equal(body.error.code, 'VALIDATION');
    }
  });
});

describe('Szczegóły, opis i pogoda', () => {
  it('zwraca szczegóły szczytu', async () => {
    const { status, body } = await call('/api/mountains/rysy-sk');
    assert.equal(status, 200);
    assert.equal(body.data.country, 'Slovakia');
  });

  it('opis z Wikipedii: brak artykułu lub awaria nie psuje aplikacji (null)', async () => {
    assert.equal((await call('/api/wiki?name=Rysy')).body.data.extract, 'Opis szczytu.');
    upstream.wikipedia = down;
    const { status, body } = await call('/api/wiki?name=Giewont');
    assert.equal(status, 200);
    assert.equal(body.data, null);
  });

  it('pogoda: zwraca 2 dni w jednolitym formacie', async () => {
    const { body } = await call('/api/weather?lat=49.18&lon=20.09&elevation=2501');
    assert.equal(body.data.length, 2);
    assert.equal(body.data[1].precip, 8.5);
  });

  it('pogoda: błąd 502, gdy Open-Meteo nie działa', async () => {
    upstream['open-meteo'] = down;
    const { status, body } = await call('/api/weather?lat=49&lon=20');
    assert.equal(status, 502);
    assert.equal(body.ok, false);
  });

  it('pogoda: błąd 502, gdy Open-Meteo zwraca niepoprawne dane', async () => {
    upstream['open-meteo'] = () => json({ coś: 'innego' });
    assert.equal((await call('/api/weather?lat=49&lon=20')).status, 502);
  });

  it('pogoda: niepoprawne współrzędne to 400', async () => {
    assert.equal((await call('/api/weather?lat=abc&lon=20')).status, 400);
    assert.equal((await call('/api/weather?lat=200&lon=20')).status, 400);
  });

  it('nieznany adres API zwraca 404 w formacie JSON', async () => {
    const { status, body } = await call('/api/nie-ma-takiego');
    assert.equal(status, 404);
    assert.equal(body.error.code, 'NOT_FOUND');
  });
});

describe('Konta użytkowników', () => {
  const user = { email: 'test@example.com', username: 'tester', password: 'sekret123' };

  it('rejestracja, duplikat, logowanie i błędne dane', async () => {
    assert.equal((await call('/api/register', { method: 'POST', body: user })).status, 201);
    assert.equal((await call('/api/register', { method: 'POST', body: user })).status, 409);
    assert.equal((await call('/api/register', { method: 'POST', body: { ...user, email: 'zly', password: '1' } })).status, 400);
    const login = await call('/api/login', { method: 'POST', body: user });
    assert.equal(login.status, 200);
    assert.ok(login.body.data.token);
    assert.equal((await call('/api/login', { method: 'POST', body: { ...user, password: 'zle-haslo' } })).status, 401);
  });
});

describe('Ulubione i zdobyte szczyty (CRUD)', () => {
  let token;
  let otherToken;

  before(async () => {
    const register = async (email) =>
      (await call('/api/register', { method: 'POST', body: { email, username: 'u', password: 'sekret123' } })).body.data.token;
    token = await register('a@example.com');
    otherToken = await register('b@example.com');
    upstream = healthy();
    await call('/api/mountains?q=rysy'); // szczyt musi być w bazie, zanim można go dodać
  });

  it('wymaga zalogowania (401)', async () => {
    assert.equal((await call('/api/marks')).status, 401);
  });

  it('dodaje, odczytuje, edytuje notatkę i usuwa wpis', async () => {
    const created = await call('/api/marks', { method: 'POST', token, body: { kind: 'climbed', mountain_id: 'a1' } });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.points, 25); // 2501 m / 100
    const id = created.body.data.id;

    const list = await call('/api/marks', { token });
    assert.equal(list.body.data.points, 25);

    const updated = await call('/api/marks/' + id, { method: 'PUT', token, body: { note: 'Piękna pogoda' } });
    assert.equal(updated.body.data.note, 'Piękna pogoda');

    assert.equal((await call('/api/marks/' + id, { method: 'DELETE', token })).status, 200);
    assert.equal((await call('/api/marks/' + id, { token })).status, 404);
  });

  it('blokuje duplikaty (409), nieznany szczyt (404) i złe dane (400)', async () => {
    await call('/api/marks', { method: 'POST', token, body: { kind: 'fav', mountain_id: 'a1' } });
    assert.equal((await call('/api/marks', { method: 'POST', token, body: { kind: 'fav', mountain_id: 'a1' } })).status, 409);
    assert.equal((await call('/api/marks', { method: 'POST', token, body: { kind: 'fav', mountain_id: 'nie-ma' } })).status, 404);
    assert.equal((await call('/api/marks', { method: 'POST', token, body: { kind: 'xyz', mountain_id: 'a1' } })).status, 400);
  });

  it('użytkownik nie widzi ani nie usuwa cudzych wpisów', async () => {
    const mine = (await call('/api/marks', { token })).body.data.marks[0];
    assert.equal((await call('/api/marks/' + mine.id, { token: otherToken })).status, 404);
    assert.equal((await call('/api/marks/' + mine.id, { method: 'DELETE', token: otherToken })).status, 404);
  });
});

describe('Konto użytkownika (panel)', () => {
  const credentials = { email: 'konto@example.com', username: 'konto', password: 'sekret123' };
  let token;

  before(async () => {
    token = (await call('/api/register', { method: 'POST', body: credentials })).body.data.token;
    await call('/api/mountains?q=rysy'); // szczyt musi być w bazie
    await call('/api/marks', { method: 'POST', token, body: { kind: 'climbed', mountain_id: 'a1' } });
    await call('/api/marks', { method: 'POST', token, body: { kind: 'fav', mountain_id: 'a1' } });
  });

  it('wymaga zalogowania i zwraca dane konta ze statystykami', async () => {
    assert.equal((await call('/api/me')).status, 401);
    const { status, body } = await call('/api/me', { token });
    assert.equal(status, 200);
    assert.equal(body.data.email, 'konto@example.com');
    assert.deepEqual(body.data.stats, { favorites: 1, climbed: 1, points: 25 });
    assert.equal(body.data.password_hash, undefined); // hash nigdy nie wychodzi z serwera
  });

  it('zmienia nazwę użytkownika i waliduje ją', async () => {
    assert.equal((await call('/api/me', { method: 'PUT', token, body: { username: '  ' } })).status, 400);
    const { body } = await call('/api/me', { method: 'PUT', token, body: { username: 'Nowa Nazwa' } });
    assert.equal(body.data.username, 'Nowa Nazwa');
  });

  it('zmienia hasło tylko po podaniu poprawnego obecnego hasła', async () => {
    const change = (current_password, new_password) =>
      call('/api/me/password', { method: 'PUT', token, body: { current_password, new_password } });
    assert.equal((await change('zle', 'noweHaslo1')).status, 401);
    assert.equal((await change('sekret123', '123')).status, 400);
    assert.equal((await change('sekret123', 'noweHaslo1')).status, 200);
    const login = (password) => call('/api/login', { method: 'POST', body: { email: credentials.email, password } });
    assert.equal((await login('sekret123')).status, 401);
    assert.equal((await login('noweHaslo1')).status, 200);
  });

  it('usuwa konto razem z wpisami po podaniu hasła', async () => {
    assert.equal((await call('/api/me', { method: 'DELETE', token, body: { password: 'zle' } })).status, 401);
    assert.equal((await call('/api/me', { method: 'DELETE', token, body: { password: 'noweHaslo1' } })).status, 200);
    assert.equal((await call('/api/me', { token })).status, 401); // konto już nie istnieje
    const left = db.prepare('SELECT COUNT(*) AS n FROM marks WHERE user_id NOT IN (SELECT id FROM users)').get();
    assert.equal(left.n, 0);
  });
});

describe('Zabezpieczenia i stan aplikacji', () => {
  it('endpoint /api/health potwierdza działanie aplikacji i bazy', async () => {
    const { status, body } = await call('/api/health');
    assert.equal(status, 200);
    assert.equal(body.data.status, 'ok');
  });

  it('odpowiedzi mają nagłówki bezpieczeństwa i nie zdradzają Expressa', async () => {
    const response = await realFetch(baseUrl + '/api/health');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('x-powered-by'), null);
  });
});
