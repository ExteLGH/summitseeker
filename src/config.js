// Ustawienia aplikacji. Każde można zmienić zmienną środowiskową (np. PORT=4000 npm start).

const h = 36e5;
const DEFAULT_SECRET = 'zmien-mnie-w-produkcji';

// Na produkcji domyślny sekret JWT jest niebezpieczny, więc aplikacja się nie uruchomi
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('Ustaw zmienną środowiskową JWT_SECRET (długi, losowy tekst).');
}

module.exports = {
  port: +process.env.PORT || 3000,
  jwtSecret: process.env.JWT_SECRET || DEFAULT_SECRET,
  dbPath: process.env.DB_PATH || 'data.db',
  wmdb: process.env.WMDB_URL || 'https://workers.akyatbundok.com/api/public',
  meteoUrl: process.env.METEO_URL || 'https://api.open-meteo.com/v1/forecast',
  timeoutMs: +process.env.API_TIMEOUT_MS || 8000,
  trustProxy: +process.env.TRUST_PROXY || 0, // 1 gdy aplikacja stoi za serwerem pośredniczącym (np. Render)
  authRateMax: +process.env.AUTH_RATE_MAX || 20, // maks. prób logowania/rejestracji z jednego adresu IP
  authRateWindowMs: 15 * 60 * 1000, // w oknie 15 minut
  ttl: { search: 24 * h, detail: 24 * h, wiki: 168 * h, weather: h },
};
