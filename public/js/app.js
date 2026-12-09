// Logika interfejsu SummitSeeker: wyszukiwanie, szczegóły szczytu (mapa, opis, pogoda), wykresy,
// logowanie, ulubione i zdobyte szczyty (z notatkami) oraz panel konta.

// ===== Pomocnicze =====
const byId = (id) => document.getElementById(id);

// Zamienia znaki specjalne HTML, żeby tekst z API nie mógł wstrzyknąć kodu (ochrona przed XSS)
function escapeHtml(value) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value ?? '').replace(/[&<>"']/g, (char) => map[char]);
}

const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const formatNumber = (value, unit = '') => (value == null ? '–' : Math.round(value * 10) / 10 + unit);
const formatDate = (iso) => new Date(iso.replace(' ', 'T') + 'Z').toLocaleDateString('pl-PL');

let authToken = localStorage.getItem('token');
let registerMode = false;
let map = null; // mapa Leaflet w oknie szczegółów
let forecastChart = null; // wykres prognozy
let climbChart = null; // wykres zdobytych szczytów
let searchResults = []; // ostatnie wyniki wyszukiwania
let currentUsername = localStorage.getItem('user');
let editedMarkId = null; // wpis, którego notatkę edytujemy

// Krótkie powiadomienie w rogu ekranu
function toast(message, type = 'info') {
  const element = document.createElement('div');
  element.className = 'toast ' + type;
  element.textContent = message;
  byId('toasts').appendChild(element);
  setTimeout(() => element.remove(), 3500);
}

// Wywołanie naszego backendu. Zwraca dane albo rzuca błąd z czytelnym komunikatem po polsku.
async function api(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: 'Bearer ' + authToken } : {}),
      },
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || !body || body.ok === false) {
      if (authToken && body?.error?.code === 'UNAUTHORIZED') endSession('Sesja wygasła. Zaloguj się ponownie.');
      throw new Error(body?.error?.message || 'Nieoczekiwana odpowiedź serwera.');
    }
    return body.data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('Serwer nie odpowiedział w czasie.');
    if (error instanceof TypeError) throw new Error('Brak połączenia z serwerem.');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Komunikat o błędzie z przyciskiem ponowienia (np. gdy zewnętrzne API nie odpowiada)
function showError(container, message, retry) {
  container.innerHTML = `
    <div class="error-box" role="alert">
      <p>${escapeHtml(message)}</p>
      ${retry ? '<button class="btn btn-outline small retry">Spróbuj ponownie</button>' : ''}
    </div>`;
  if (retry) container.querySelector('.retry').addEventListener('click', retry);
}

// ===== Nawigacja między podstronami =====
const PAGES = { search: 'pageSearch', favorites: 'pageFavorites', climbed: 'pageClimbed', account: 'pageAccount' };
const NAV_BUTTONS = { search: 'navSearch', favorites: 'navFavorites', climbed: 'navClimbed', account: 'navAccount' };
const PAGE_LOADERS = { favorites: loadMarks, climbed: loadMarks, account: loadAccount };

function showPage(page) {
  if (page !== 'search' && !authToken) {
    openAuthDialog();
    return;
  }
  for (const name of Object.keys(PAGES)) {
    byId(PAGES[name]).hidden = name !== page;
    byId(NAV_BUTTONS[name]).classList.toggle('active', name === page);
  }
  PAGE_LOADERS[page]?.();
}

for (const page of Object.keys(NAV_BUTTONS)) {
  byId(NAV_BUTTONS[page]).addEventListener('click', () => showPage(page));
}

// ===== Karty szczytów =====
const DIFFICULTY_CLASS = { łatwa: 'easy', średnia: 'medium', trudna: 'hard', 'bardzo trudna': 'extreme' };

// Ta sama reguła co na serwerze (src/clean.js): trudność szacowana z wysokości
function estimateDifficulty(elevation) {
  if (elevation == null) return 'brak danych';
  if (elevation < 1500) return 'łatwa';
  if (elevation < 2500) return 'średnia';
  if (elevation < 4000) return 'trudna';
  return 'bardzo trudna';
}

function mountainCard(m) {
  const place = [m.country, m.region].filter(Boolean).join(', ');
  return `
    <article class="card ${DIFFICULTY_CLASS[m.difficulty] || ''}" tabindex="0" data-key="${escapeHtml(m.canonical || m.id)}">
      <h3>${escapeHtml(m.name)}</h3>
      <p class="elevation">${m.elevation_m ?? '?'} <small>m n.p.m.</small></p>
      <p class="meta">${escapeHtml(place || 'Brak danych o lokalizacji')}</p>
      <div class="card-footer">
        <span class="level">${escapeHtml(m.difficulty)}</span>
        ${m.official_difficulty ? '' : '<span class="estimate">szacunek wg wysokości</span>'}
      </div>
    </article>`;
}

// ===== Wyszukiwanie =====
byId('searchForm').addEventListener('submit', (event) => {
  event.preventDefault();
  runSearch();
});
byId('sortBy').addEventListener('change', renderResults);

// Przyciski "Na początek": wpisują nazwę i od razu szukają
byId('quickPicks').addEventListener('click', (event) => {
  const chip = event.target.closest('.chip');
  if (!chip) return;
  byId('query').value = chip.dataset.query;
  runSearch();
});

async function runSearch() {
  const params = new URLSearchParams({
    q: byId('query').value,
    country: byId('country').value,
    min: byId('minElevation').value || 0,
    max: byId('maxElevation').value || 99999,
    difficulty: byId('difficulty').value,
  });
  byId('status').textContent = 'Szukam…';
  byId('sortLabel').hidden = true;
  byId('results').innerHTML = '<div class="card skeleton"></div>'.repeat(6);
  try {
    searchResults = await api('/api/mountains?' + params);
    renderResults();
  } catch (error) {
    byId('status').textContent = '';
    showError(byId('results'), error.message, runSearch);
  }
}

function renderResults() {
  const sorters = {
    name: (a, b) => a.name.localeCompare(b.name, 'pl'),
    high: (a, b) => (b.elevation_m || 0) - (a.elevation_m || 0),
    low: (a, b) => (a.elevation_m || 0) - (b.elevation_m || 0),
  };
  const sorted = [...searchResults].sort(sorters[byId('sortBy').value]);
  byId('sortLabel').hidden = sorted.length < 2;
  byId('status').textContent = sorted.length ? `Znaleziono: ${sorted.length}` : '';
  byId('results').innerHTML = sorted.length
    ? sorted.map(mountainCard).join('')
    : '<p class="empty">Brak wyników. Zmień nazwę lub poluzuj filtry.</p>';
}

// Kliknięcie lub Enter na karcie otwiera szczegóły. Przyciski na kartach mają własne akcje.
document.addEventListener('click', (event) => {
  const deleteButton = event.target.closest('.delete-mark');
  if (deleteButton) return deleteMark(deleteButton.dataset.id);
  const noteButton = event.target.closest('.edit-note');
  if (noteButton) return openNoteDialog(noteButton.dataset.id);
  const card = event.target.closest('.card[data-key]');
  if (card) openMountain(card.dataset.key);
});
document.addEventListener('keydown', (event) => {
  const card = event.target.closest?.('.card[data-key]');
  if (card && event.target === card && event.key === 'Enter') openMountain(card.dataset.key);
});

// ===== Okno szczegółów szczytu: opis, mapa, pogoda =====
async function openMountain(key) {
  const dialog = byId('mountainDialog');
  const box = byId('mountainContent');
  box.innerHTML = '<p class="muted">Ładuję…</p>';
  if (!dialog.open) dialog.showModal();

  let mountain;
  try {
    mountain = await api('/api/mountains/' + encodeURIComponent(key));
  } catch (error) {
    showError(box, error.message, () => openMountain(key));
    return;
  }

  const source = (mountain.canonical || '').startsWith('osm-') ? 'OpenStreetMap' : 'World Mountain Database';
  box.innerHTML = `
    <h2 class="dialog-title">${escapeHtml(mountain.name)}</h2>
    <p class="meta">${escapeHtml([mountain.country, mountain.region].filter(Boolean).join(', '))}</p>
    <dl class="stats">
      <div><dt>Wysokość</dt><dd>${mountain.elevation_m ?? '?'} m</dd></div>
      <div><dt>Przewyższenie</dt><dd>${mountain.prominence_m != null ? mountain.prominence_m + ' m' : 'brak danych'}</dd></div>
      <div><dt>Trudność</dt><dd>${escapeHtml(mountain.difficulty)}${mountain.official_difficulty ? '' : ' (szac.)'}</dd></div>
      <div><dt>Współrzędne</dt><dd>${mountain.lat.toFixed(3)}, ${mountain.lon.toFixed(3)}</dd></div>
    </dl>
    <div class="dialog-actions" id="markActions"></div>
    <div id="wikiBox"><p class="muted">Pobieram opis…</p></div>
    <div id="map" role="img" aria-label="Mapa z lokalizacją szczytu"></div>
    <h3 class="section-title">Prognoza na 7 dni</h3>
    <div id="forecastBox"><p class="muted">Pobieram prognozę…</p></div>
    <p class="source">Źródło danych o szczycie: ${source}</p>`;

  renderMarkButtons(mountain);
  drawMap(mountain);
  loadWikipedia(mountain);
  loadForecast(mountain);
}

// Przyciski ulubionych i zdobytych. Pokazują aktualny stan (dodano lub nie) i działają jak przełącznik.
async function renderMarkButtons(mountain) {
  const actions = byId('markActions');
  const points = Math.max(1, Math.round((mountain.elevation_m || 0) / 100));
  let existing = [];
  if (authToken) {
    try {
      existing = (await api('/api/marks')).marks.filter((m) => m.mid === mountain.id);
    } catch {
      existing = []; // przy błędzie pokazujemy przyciski w stanie domyślnym
    }
  }
  const favorite = existing.find((m) => m.kind === 'fav');
  const climbed = existing.find((m) => m.kind === 'climbed');

  actions.innerHTML = `
    <button class="btn ${favorite ? 'btn-outline' : 'btn-solid'}" id="favoriteButton">
      ${favorite ? 'W ulubionych (usuń)' : 'Dodaj do ulubionych'}
    </button>
    <button class="btn btn-outline" id="climbedButton">
      ${climbed ? 'Zdobyty (cofnij)' : `Oznacz jako zdobyty (+${points} pkt)`}
    </button>`;

  byId('favoriteButton').addEventListener('click', async () => {
    await toggleMark('fav', mountain, favorite);
    renderMarkButtons(mountain);
  });
  byId('climbedButton').addEventListener('click', async () => {
    await toggleMark('climbed', mountain, climbed);
    renderMarkButtons(mountain);
  });
}

async function toggleMark(kind, mountain, existingMark) {
  if (!authToken) return openAuthDialog();
  try {
    if (existingMark) {
      await api('/api/marks/' + existingMark.id, { method: 'DELETE' });
      toast('Usunięto z listy.');
    } else {
      await api('/api/marks', { method: 'POST', body: JSON.stringify({ kind, mountain_id: mountain.id }) });
      toast(kind === 'fav' ? 'Dodano do ulubionych.' : 'Zaznaczono jako zdobyty!');
    }
  } catch (error) {
    toast(error.message, 'error');
  }
}

function drawMap(mountain) {
  if (map) map.remove();
  map = null;
  if (!window.L) {
    byId('map').textContent = 'Mapa jest niedostępna (nie udało się załadować biblioteki).';
    return;
  }
  map = L.map('map').setView([mountain.lat, mountain.lon], 9);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(map);
  L.marker([mountain.lat, mountain.lon]).addTo(map);
  setTimeout(() => map.invalidateSize(), 200); // mapa w oknie dialogowym musi przeliczyć rozmiar
}

async function loadWikipedia(mountain) {
  const box = byId('wikiBox');
  try {
    const wiki = await api('/api/wiki?name=' + encodeURIComponent(mountain.name));
    if (!wiki) {
      box.innerHTML = '<p class="muted">Brak opisu w Wikipedii dla tego szczytu.</p>';
      return;
    }
    const image = wiki.image || wiki.thumb;
    box.innerHTML = `
      ${image ? `<img class="hero-photo" src="${escapeHtml(image)}" alt="${escapeHtml(mountain.name)}" loading="lazy" />` : ''}
      <p>${escapeHtml(wiki.extract)}</p>
      <p class="source">Źródło: <a href="${escapeHtml(wiki.url)}" target="_blank" rel="noopener">Wikipedia</a> (CC BY-SA)</p>`;
  } catch (error) {
    showError(box, 'Nie udało się pobrać opisu: ' + error.message, () => loadWikipedia(mountain));
  }
}

async function loadForecast(mountain) {
  const box = byId('forecastBox');
  try {
    const days = await api(`/api/weather?lat=${mountain.lat}&lon=${mountain.lon}&elevation=${mountain.elevation_m ?? ''}`);
    renderForecast(box, days);
  } catch (error) {
    showError(box, 'Prognoza pogody jest chwilowo niedostępna: ' + error.message, () => loadForecast(mountain));
  }
}

// Opis pogody słowami (kody WMO z Open-Meteo)
function weatherLabel(code) {
  if (code == null) return '–';
  if (code === 0) return 'Pogodnie';
  if (code <= 3) return 'Zachmurzenie';
  if (code < 50) return 'Mgła';
  if (code < 60) return 'Mżawka';
  if (code < 70) return 'Deszcz';
  if (code < 80) return 'Śnieg';
  if (code < 90) return 'Przelotne opady';
  return 'Burza';
}

// Prognoza jako wykres (Chart.js) i tabela
function renderForecast(box, days) {
  const dayLabel = (date) =>
    new Date(date + 'T12:00:00').toLocaleDateString('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric' });

  const rows = days
    .map(
      (d) => `
      <tr>
        <td>${dayLabel(d.date)}</td>
        <td>${weatherLabel(d.code)}</td>
        <td>${formatNumber(d.tmax, '°')}</td>
        <td>${formatNumber(d.tmin, '°')}</td>
        <td>${formatNumber(d.gust, ' km/h')}</td>
        <td>${formatNumber(d.precip, ' mm')}</td>
      </tr>`,
    )
    .join('');

  box.innerHTML = `
    <div class="chart-wrap"><canvas id="forecastChart" role="img" aria-label="Wykres temperatury i opadów"></canvas></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Dzień</th><th>Pogoda</th><th>Maks.</th><th>Min.</th><th>Porywy</th><th>Opady</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <p class="source">Prognoza dla wysokości szczytu. Dane: Open-Meteo (CC BY 4.0)</p>`;

  if (forecastChart) forecastChart.destroy();
  forecastChart = null;
  if (!window.Chart) return; // bez biblioteki wykresów zostaje sama tabela

  forecastChart = new Chart(byId('forecastChart'), {
    type: 'bar',
    data: {
      labels: days.map((d) => dayLabel(d.date)),
      datasets: [
        { type: 'line', label: 'Maks. (°C)', data: days.map((d) => d.tmax), borderColor: cssVar('--hard'), yAxisID: 'temperature', tension: 0.3 },
        { type: 'line', label: 'Min. (°C)', data: days.map((d) => d.tmin), borderColor: cssVar('--ink'), yAxisID: 'temperature', tension: 0.3 },
        { type: 'bar', label: 'Opady (mm)', data: days.map((d) => d.precip), backgroundColor: cssVar('--unknown'), yAxisID: 'rain' },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        temperature: { title: { display: true, text: '°C' } },
        rain: { position: 'right', beginAtZero: true, grid: { drawOnChartArea: false }, title: { display: true, text: 'mm' } },
      },
    },
  });
}

byId('closeMountain').addEventListener('click', () => byId('mountainDialog').close());

// ===== Ulubione i zdobyte szczyty =====
function markCard(mark) {
  const label = mark.kind === 'fav' ? 'Ulubiony' : `Zdobyty, +${mark.points} pkt`;
  return `
    <article class="card ${DIFFICULTY_CLASS[estimateDifficulty(mark.elevation_m)] || ''}" tabindex="0" data-key="${escapeHtml(mark.canonical || mark.mid)}">
      <h3>${escapeHtml(mark.name)}</h3>
      <p class="elevation">${mark.elevation_m ?? '?'} <small>m n.p.m.</small></p>
      <p class="meta">${escapeHtml(mark.country || '')}</p>
      ${mark.note ? `<p class="note">${escapeHtml(mark.note)}</p>` : ''}
      <div class="card-footer">
        <span class="level">${label}</span>
        <span class="card-actions">
          <button class="btn btn-outline small edit-note" data-id="${mark.id}">Notatka</button>
          <button class="btn btn-outline small delete-mark" data-id="${mark.id}">Usuń</button>
        </span>
      </div>
    </article>`;
}

let loadedMarks = [];

async function loadMarks() {
  const favoriteBox = byId('favoriteList');
  const climbedBox = byId('climbedList');
  try {
    const data = await api('/api/marks');
    loadedMarks = data.marks;
    const favorites = data.marks.filter((m) => m.kind === 'fav');
    const climbed = data.marks.filter((m) => m.kind === 'climbed');

    favoriteBox.innerHTML = favorites.length
      ? favorites.map(markCard).join('')
      : '<p class="empty">Nie masz jeszcze ulubionych szczytów. Wyszukaj szczyt i dodaj go do ulubionych.</p>';
    byId('points').innerHTML = `<strong>${data.points}</strong> pkt · zdobyte szczyty: ${climbed.length}`;
    climbedBox.innerHTML = climbed.length
      ? climbed.map(markCard).join('')
      : '<p class="empty">Nie zaznaczyłeś jeszcze zdobytych szczytów. Wyszukaj szczyt i oznacz go jako zdobyty.</p>';
    drawClimbChart(climbed);
  } catch (error) {
    showError(favoriteBox, error.message, loadMarks);
    showError(climbedBox, error.message, loadMarks);
  }
}

// Wykres słupkowy: wysokości zdobytych szczytów
function drawClimbChart(climbed) {
  const box = byId('climbChartBox');
  if (climbChart) climbChart.destroy();
  climbChart = null;
  box.hidden = !climbed.length || !window.Chart;
  if (box.hidden) return;
  climbChart = new Chart(byId('climbChart'), {
    type: 'bar',
    data: {
      labels: climbed.map((m) => m.name),
      datasets: [{ label: 'Wysokość (m)', data: climbed.map((m) => m.elevation_m), backgroundColor: cssVar('--accent') }],
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } },
  });
}

async function deleteMark(id) {
  try {
    await api('/api/marks/' + id, { method: 'DELETE' });
    toast('Usunięto.');
    loadMarks();
  } catch (error) {
    toast(error.message, 'error');
  }
}

// ===== Notatka do wpisu (PUT /api/marks/:id) =====
function openNoteDialog(markId) {
  const mark = loadedMarks.find((m) => String(m.id) === String(markId));
  if (!mark) return;
  editedMarkId = mark.id;
  byId('noteTitle').textContent = 'Notatka: ' + mark.name;
  byId('noteText').value = mark.note || '';
  byId('noteDialog').showModal();
}

byId('noteCancel').addEventListener('click', () => byId('noteDialog').close());
byId('noteForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const note = byId('noteText').value.trim();
    await api('/api/marks/' + editedMarkId, { method: 'PUT', body: JSON.stringify({ note: note || null }) });
    byId('noteDialog').close();
    toast('Zapisano notatkę.');
    loadMarks();
  } catch (error) {
    toast(error.message, 'error');
  }
});

// ===== Panel konta =====
async function loadAccount() {
  const box = byId('accountBox');
  try {
    const account = await api('/api/me');
    box.innerHTML = `
      <dl class="account-info">
        <div><dt>Email</dt><dd>${escapeHtml(account.email)}</dd></div>
        <div><dt>Nazwa</dt><dd>${escapeHtml(account.username)}</dd></div>
        <div><dt>Konto od</dt><dd>${formatDate(account.created_at)}</dd></div>
        <div><dt>Punkty</dt><dd>${account.stats.points}</dd></div>
        <div><dt>Zdobyte</dt><dd>${account.stats.climbed}</dd></div>
        <div><dt>Ulubione</dt><dd>${account.stats.favorites}</dd></div>
      </dl>`;
    byId('renameInput').value = account.username;
  } catch (error) {
    showError(box, error.message, loadAccount);
  }
}

byId('renameForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const account = await api('/api/me', { method: 'PUT', body: JSON.stringify({ username: byId('renameInput').value }) });
    setSession(authToken, account.username);
    toast('Zmieniono nazwę użytkownika.');
    loadAccount();
  } catch (error) {
    toast(error.message, 'error');
  }
});

byId('passwordForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/me/password', {
      method: 'PUT',
      body: JSON.stringify({ current_password: byId('currentPassword').value, new_password: byId('newPassword').value }),
    });
    byId('passwordForm').reset();
    toast('Hasło zostało zmienione.');
  } catch (error) {
    toast(error.message, 'error');
  }
});

byId('deleteForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await api('/api/me', { method: 'DELETE', body: JSON.stringify({ password: byId('deletePassword').value }) });
    byId('deleteForm').reset();
    endSession('Konto zostało usunięte.');
  } catch (error) {
    toast(error.message, 'error');
  }
});

// ===== Sesja, logowanie i rejestracja =====
function setSession(token, username) {
  authToken = token;
  currentUsername = username;
  if (token) {
    localStorage.setItem('token', token);
    localStorage.setItem('user', username);
  } else {
    localStorage.clear();
  }
  updateAuthButton();
}

function endSession(message) {
  setSession(null, null);
  showPage('search');
  toast(message);
}

function updateAuthButton() {
  byId('navAuth').textContent = authToken ? `Wyloguj (${currentUsername})` : 'Zaloguj się';
  byId('navAccount').hidden = !authToken;
}

function openAuthDialog() {
  byId('authError').textContent = '';
  byId('authDialog').showModal();
}

// Po zamknięciu okna formularz jest czyszczony, żeby nie zostawały w nim dane
function resetAuthForm() {
  registerMode = false;
  byId('authForm').reset();
  byId('authError').textContent = '';
  byId('nameField').hidden = true;
  byId('authTitle').textContent = 'Logowanie';
  byId('authSwitch').textContent = 'Nie mam konta';
}

byId('navAuth').addEventListener('click', () => {
  if (!authToken) return openAuthDialog();
  endSession('Wylogowano.');
});

byId('authSwitch').addEventListener('click', () => {
  registerMode = !registerMode;
  byId('nameField').hidden = !registerMode;
  byId('authTitle').textContent = registerMode ? 'Rejestracja' : 'Logowanie';
  byId('authSwitch').textContent = registerMode ? 'Mam konto' : 'Nie mam konta';
});
byId('authCancel').addEventListener('click', () => byId('authDialog').close());
byId('authDialog').addEventListener('close', resetAuthForm);

byId('authForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    const result = await api(registerMode ? '/api/register' : '/api/login', {
      method: 'POST',
      body: JSON.stringify({
        email: byId('authEmail').value,
        username: byId('authName').value,
        password: byId('authPassword').value,
      }),
    });
    setSession(result.token, result.username);
    byId('authDialog').close();
    toast('Witaj, ' + result.username + '!');
  } catch (error) {
    byId('authError').textContent = error.message;
  }
});

updateAuthButton();
