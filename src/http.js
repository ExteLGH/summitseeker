// Pobieranie danych JSON z zewnętrznych API: timeout, ponowienia przy błędach, czytelne błędy.

const cfg = require('./config');
const { HttpError } = require('./respond');
// pobieranie JSON z timeoutem i ponowieniem (tylko przy błędach 5xx/429/sieci)
async function fetchJson(url, { retries = 2, timeout = cfg.timeoutMs } = {}) {
  let last;
  for (let a = 0; a <= retries; a++) {
    const ac = new AbortController(),
      t = setTimeout(() => ac.abort(), timeout);
    let retry = true;
    try {
      const r = await fetch(url, {
        signal: ac.signal,
        headers: {
          'User-Agent': 'SummitSeeker/2.0 (projekt studencki)',
          Accept: 'application/json',
        },
      });
      if (r.ok) return await r.json();
      if (r.status === 404) {
        retry = false;
        throw new HttpError(
          404,
          'UPSTREAM_NOT_FOUND',
          'Nie znaleziono danych w zewnętrznym API.',
        );
      }
      if (r.status < 500 && r.status !== 429) retry = false;
      throw new HttpError(
        502,
        'UPSTREAM_ERROR',
        'Zewnętrzne API zwróciło błąd ' + r.status + '.',
      );
    } catch (e) {
      last =
        e.name === 'AbortError'
          ? new HttpError(
              504,
              'UPSTREAM_TIMEOUT',
              'Zewnętrzne API nie odpowiedziało w czasie.',
            )
          : e instanceof HttpError
            ? e
            : new HttpError(
                502,
                'UPSTREAM_UNREACHABLE',
                'Nie można połączyć się z zewnętrznym API.',
              );
      if (!retry) break;
    } finally {
      clearTimeout(t);
    }
    if (a < retries) await new Promise((r) => setTimeout(r, 300 * (a + 1)));
  }
  throw last;
}
module.exports = { fetchJson };
