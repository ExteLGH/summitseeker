# Testy funkcjonalne SummitSeeker (Etap 3)

## 1. Testy automatyczne (backend)
Uruchomienie: `npm test` (29 testów, ok. 12 s). Pliki: `tests/api.test.js` i `tests/security.test.js`.
Zewnętrzne API są w testach udawane, dzięki czemu można wywołać sytuacje awaryjne. Test używa osobnej bazy w pamięci, więc nie rusza `data.db`.

| Obszar | Co sprawdza |
|---|---|
| Wyszukiwanie | poprawne dane z WMDB, odrzucanie rekordów bez współrzędnych, filtry wysokości i trudności |
| Awaria API | WMDB nie działa (brak połączenia lub błąd 500), więc dane z OpenStreetMap; oba API nie działają (502); brak odpowiedzi w czasie (504); stare dane z cache po awarii; brak ponownego pobierania tych samych danych |
| Walidacja | zbyt krótka nazwa, zły kod kraju, zły zakres wysokości, zła trudność (400) |
| Szczegóły, opis, pogoda | szczegóły szczytu; brak lub awaria Wikipedii nie psuje aplikacji; Open-Meteo nie działa (502) albo zwraca śmieci (502); złe współrzędne (400); nieznany adres (404) |
| Konta | rejestracja (201), duplikat email (409), złe dane (400), logowanie, złe hasło (401) |
| Ulubione i zdobyte | wymagane logowanie (401), dodanie, odczyt, edycja notatki, usunięcie, punkty = wysokość / 100, duplikat (409), nieznany szczyt (404), brak dostępu do cudzych wpisów |
| Panel konta | dane i statystyki, zmiana nazwy, zmiana hasła (zły obecny: 401, za krótkie nowe: 400), usunięcie konta razem z wpisami |
| Zabezpieczenia | `/api/health`, nagłówki bezpieczeństwa, limit prób logowania (429 z `Retry-After`) |

## 2. Testy ręczne (interfejs)
| # | Scenariusz | Kroki | Oczekiwany wynik |
|---|---|---|---|
| 1 | Wyszukiwanie | wpisz „Rysy”, kliknij Szukaj | karty z wynikami, licznik „Znaleziono: N”, lista sortowana |
| 2 | Brak wyników | wpisz „zzzzqq” | komunikat „Brak wyników” |
| 3 | Filtry | ustaw kraj, wysokość od 2000 do 3000 m, trudność | tylko pasujące szczyty |
| 4 | Szczegóły | kliknij kartę | okno z danymi, opisem, zdjęciem, mapą, wykresem i tabelą pogody |
| 5 | Wykres i tabela pogody | otwórz szczyt | wykres temperatury i opadów, tabela 7 dni |
| 6 | Rejestracja i logowanie | załóż konto, wyloguj, zaloguj | powitanie, po zamknięciu okna formularz jest pusty |
| 7 | Ulubione | zalogowany: „Do ulubionych” na szczycie | powiadomienie, szczyt na podstronie Ulubione |
| 8 | Zdobyte | „Zdobyłem” | punkty na podstronie Zdobyte, wykres wysokości |
| 9 | Usuwanie | „Usuń” na karcie | wpis znika |
| 10 | Dostęp bez logowania | kliknij Ulubione jako gość | otwiera się okno logowania |
| 11 | Responsywność | zwęź okno do ok. 400 px | karty w jednej kolumnie, menu się zawija, tabela przewija się poziomo |
| 12 | Przełącznik ulubionych | w oknie szczytu kliknij „Dodaj do ulubionych”, potem ten sam przycisk | tekst zmienia się na „W ulubionych (usuń)”, drugi klik usuwa wpis |
| 13 | Notatka | na karcie zdobytego szczytu kliknij „Notatka”, wpisz tekst, zapisz | notatka widoczna na karcie |
| 14 | Panel konta | zakładka „Konto” | email, nazwa, data założenia, statystyki; zmiana nazwy i hasła działa |
| 15 | Usunięcie konta | „Usuń konto”, podaj hasło | konto znika, następuje wylogowanie |
| 16 | Blokada prób logowania | 21 razy wpisz złe hasło | komunikat o zbyt wielu próbach |
| 17 | Szybkie wyszukiwanie | kliknij „Rysy” pod formularzem | wyniki bez wpisywania |

## 3. Test „zewnętrzne API nie odpowiada”
Symulacja awarii przez podanie błędnych adresów (PowerShell):
```
$env:WMDB_URL='http://localhost:9'; $env:METEO_URL='http://localhost:9'; npm start
```
Oczekiwane zachowanie:
- wyszukiwanie: zapasowo działa OpenStreetMap (przy braku internetu pojawia się komunikat z przyciskiem „Spróbuj ponownie”),
- szczyt otwarty z listy ulubionych lub wcześniej wyszukany otwiera się z zapisanych danych,
- w oknie szczegółów brak prognozy pokazuje komunikat „Prognoza pogody jest chwilowo niedostępna” i przycisk ponowienia, a reszta okna działa normalnie,
- serwer nie wyłącza się, a w terminalu widać powód awarii.

Po teście zamknij terminal albo wyczyść zmienne: `Remove-Item Env:WMDB_URL, Env:METEO_URL`.
