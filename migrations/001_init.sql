-- Struktura bazy danych SummitSeeker (SQLite).
-- Relacje: users 1:N marks N:1 mountains.

-- Konta użytkowników. Hasło jest zapisane tylko jako hash (bcrypt).
CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  username      TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Szczyty pobrane z zewnętrznych API (po oczyszczeniu). Każdy szczyt zapisany jest raz.
CREATE TABLE mountains (
  id                  INTEGER PRIMARY KEY,
  external_id         TEXT NOT NULL UNIQUE,  -- id z WMDB albo 'osm-...' z OpenStreetMap
  canonical           TEXT,                  -- identyfikator do adresu szczegółów
  name                TEXT NOT NULL,
  elevation_m         INTEGER CHECK (elevation_m IS NULL OR elevation_m BETWEEN 0 AND 9000),
  prominence_m        INTEGER,
  lat                 REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon                 REAL NOT NULL CHECK (lon BETWEEN -180 AND 180),
  country             TEXT,
  region              TEXT,
  official_difficulty TEXT,                  -- trudność z WMDB (jeśli jest)
  updated_at          TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_mountains_name ON mountains (name);

-- Ulubione i zdobyte szczyty użytkownika. Punkty liczone są z wysokości, więc nie są tu zapisywane.
CREATE TABLE marks (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  mountain_id INTEGER NOT NULL REFERENCES mountains (id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('fav', 'climbed')),  -- fav = ulubiony, climbed = zdobyty
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, mountain_id, kind)
);
CREATE INDEX idx_marks_user ON marks (user_id);

-- Zapamiętane odpowiedzi zewnętrznych API (cache).
CREATE TABLE api_cache (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  fetched_at INTEGER NOT NULL
);
