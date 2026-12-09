// Diagnostyka: node scripts/check.js rysy  -> pokazuje, co zwracają WMDB i OpenStreetMap z Twojego komputera
const q = process.argv[2] || 'rysy',
  c = require('../src/clean'),
  e = encodeURIComponent;
const SRC = [
  ['WMDB', `https://workers.akyatbundok.com/api/public/mountains/search?query=${e(q)}`],
  [
    'OpenStreetMap',
    `https://nominatim.openstreetmap.org/search?q=${e(q)}&format=json&limit=40&extratags=1&addressdetails=1`,
  ],
];
(async () => {
  for (const [name, u] of SRC) {
    try {
      const r = await fetch(u, {
        headers: {
          'User-Agent': 'SummitSeeker/2.0 (projekt studencki)',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });
      const t = await r.text();
      console.log(
        `\n== ${name}: HTTP ${r.status}, ${t.length} znaków\n${t.slice(0, 500)}`,
      );
      try {
        const j = JSON.parse(t),
          x =
            name === 'WMDB' ? c.cleanList(j) : { items: c.cleanOsmList(j), dropped: '?' };
        console.log(
          'Po czyszczeniu poprawnych:',
          x.items.length,
          '| odrzuconych:',
          x.dropped,
        );
      } catch (err) {
        console.log('Nie da się odczytać JSON:', err.message);
      }
    } catch (err) {
      console.log(`\n== ${name}: BŁĄD`, err.name, err.message);
    }
  }
})();
