// Cache odpowiedzi API zapisany w bazie. Ogranicza liczbę zapytań i pozwala działać przy awarii API.

const { db } = require('./db'),
  inflight = new Map();
// cache w bazie z TTL; identyczne równoległe zapytania łączą się w jedno; przy awarii API zwracana jest stara wartość
async function cached(key, ttl, fn) {
  const row = db.prepare('SELECT value,fetched_at FROM api_cache WHERE key=?').get(key);
  if (row && Date.now() - row.fetched_at < ttl) return JSON.parse(row.value);
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    try {
      const v = await fn();
      db.prepare('INSERT OR REPLACE INTO api_cache VALUES(?,?,?)').run(
        key,
        JSON.stringify(v),
        Date.now(),
      );
      return v;
    } catch (e) {
      if (row) {
        console.warn('API niedostępne, używam starych danych:', key);
        return JSON.parse(row.value);
      }
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}
module.exports = { cached };
