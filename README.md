# SummitSeeker
Dane: World Mountain Database (szczyty; gdy WMDB nie działa lub nic nie znajdzie, zapasowo OpenStreetMap/Nominatim), Wikipedia (opis, zdjęcie), Open-Meteo (pogoda 7 dni). Node.js + Express + SQLite, frontend HTML/JS + Leaflet.

## Uruchomienie (Node 18+)
    npm install
    npm run reset     # baza od zera z migracji + dane testowe (konto demo@summitseeker.pl / demo1234)
    npm start         # http://localhost:3000

Skrypty: `npm run migrate` (tylko migracje), `npm run seed` (dodaj dane testowe), `npm run reset` (skasuj bazę i utwórz od nowa).
Zmienne środowiskowe: PORT, JWT_SECRET, DB_PATH, API_TIMEOUT_MS, WMDB_URL.

## Struktura
    server.js            start aplikacji, routing, obsługa błędów
    migrations/*.sql    struktura bazy (wykonywana po kolei, każda raz)
    scripts/seed.js     dane testowe
    src/config.js       konfiguracja, TTL cache
    src/db.js           połączenie z bazą + migracje
    src/http.js         pobieranie z API: timeout, ponowienia, mapowanie błędów
    src/cache.js        cache w bazie, łączenie równoległych zapytań, stare dane przy awarii API
    src/clients.js      moduły API: WMDB, Wikipedia, Open-Meteo
    src/clean.js        walidacja, czyszczenie, parsowanie, normalizacja
    src/respond.js      jednolity format odpowiedzi i błędów
    src/routes/*.js     endpointy

## API (format: {ok:true,data} / {ok:false,error:{code,message}})
| Metoda | Ścieżka | Opis |
|---|---|---|
| POST | /api/register, /api/login | konto, token JWT |
| GET | /api/mountains?q=&country=&min=&max=&difficulty= | wyszukiwanie (WMDB), zapis do bazy |
| GET | /api/mountains/:canonical | szczegóły szczytu |
| GET | /api/wiki?name= | opis i zdjęcie |
| GET | /api/weather?lat=&lon=&elevation= | prognoza 7 dni |
| GET, POST | /api/marks | lista / dodanie ulubionego lub zdobytego (wymaga tokenu) |
| GET, PUT, DELETE | /api/marks/:id | odczyt / zmiana notatki / usunięcie |

## Etap 3
- Interfejs: `public/index.html`, `public/css/style.css`, `public/js/app.js` (jasny i ciemny motyw, responsywny układ, powiadomienia, stany ładowania i błędów z przyciskiem „Spróbuj ponownie”).
- Prezentacja danych: karty szczytów z sortowaniem, mapa (Leaflet), wykres i tabela prognozy 7 dni (Chart.js), wykres wysokości zdobytych szczytów.
- Testy: `npm test` (automatyczne), plan testów ręcznych i test awarii API w `docs/TESTY.md`.
- Aplikacja Express jest w `src/app.js`, a `server.js` tylko ją uruchamia (dzięki temu można ją testować).

## Panel konta i zabezpieczenia
- Konto: `GET/PUT/DELETE /api/me`, `PUT /api/me/password` (dane, statystyki, zmiana nazwy i hasła, usunięcie konta).
- Zabezpieczenia: nagłówki HTTP, limit prób logowania i rejestracji (domyślnie 20 na 15 minut z jednego IP), hasła w bcrypt, na produkcji wymagany `JWT_SECRET`.
- Stan aplikacji: `GET /api/health`. Serwer zamyka się spokojnie po sygnale SIGTERM.

## Zmienne środowiskowe
| Zmienna | Opis | Domyślnie |
|---|---|---|
| `PORT` | port serwera | 3000 |
| `JWT_SECRET` | sekret do tokenów (wymagany na produkcji) | tylko do testów lokalnych |
| `DB_PATH` | plik bazy SQLite | `data.db` |
| `TRUST_PROXY` | `1`, gdy aplikacja stoi za serwerem pośredniczącym (np. Render) | 0 |
| `AUTH_RATE_MAX` | limit prób logowania w 15 minut | 20 |
| `WMDB_URL`, `METEO_URL`, `API_TIMEOUT_MS` | adresy API i timeout (przydatne do testów awarii) | adresy produkcyjne, 8000 |

## Wdrożenie
- **Render:** plik `render.yaml` (Blueprint). Dysk na bazę wymaga płatnego planu, na darmowym usuń sekcję `disk` i zmienną `DB_PATH` (baza jest wtedy zerowana przy każdym wdrożeniu). Po wdrożeniu wejdź w Shell i wpisz `npm run seed`, jeśli chcesz konto demo.
- **Docker:** `docker build -t summitseeker .` i `docker run -p 3000:3000 -e JWT_SECRET=sekret summitseeker`.
- Zmienne środowiskowe ustaw w panelu hostingu (wzór w `.env.example`).
