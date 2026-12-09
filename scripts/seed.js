// Dane testowe. `npm run seed` dodaje je do bazy, `npm run reset` kasuje bazę i tworzy ją od nowa.
const fs = require('fs');
const cfg = require('../src/config');
if (process.argv.includes('--reset'))
  for (const s of ['', '-wal', '-shm']) fs.rmSync(cfg.dbPath + s, { force: true });
const bcrypt = require('bcryptjs');
const { db, migrate } = require('../src/db');
migrate();
const M = [
  ['seed-rysy', 'rysy', 'Rysy', 2499, 49.1795, 20.088, 'Poland', 'Małopolska'],
  ['seed-sniezka', 'sniezka', 'Śnieżka', 1603, 50.7361, 15.74, 'Poland', 'Dolnośląskie'],
  ['seed-giewont', 'giewont', 'Giewont', 1895, 49.2514, 19.9339, 'Poland', 'Małopolska'],
  [
    'seed-montblanc',
    'mont-blanc',
    'Mont Blanc',
    4806,
    45.8326,
    6.8652,
    'France',
    'Auvergne-Rhône-Alpes',
  ],
  ['seed-everest', 'everest', 'Mount Everest', 8849, 27.9881, 86.925, 'Nepal', 'Koshi'],
];
db.transaction(() => {
  db.prepare(
    'INSERT OR IGNORE INTO users(email,username,password_hash) VALUES(?,?,?)',
  ).run('demo@summitseeker.pl', 'demo', bcrypt.hashSync('demo1234', 10));
  const ins = db.prepare(
    'INSERT OR IGNORE INTO mountains(external_id,canonical,name,elevation_m,lat,lon,country,region) VALUES(?,?,?,?,?,?,?,?)',
  );
  M.forEach((m) => ins.run(...m));
  const u = db
    .prepare("SELECT id FROM users WHERE email='demo@summitseeker.pl'")
    .get().id;
  const mk = db.prepare(
    'INSERT OR IGNORE INTO marks(user_id,mountain_id,kind,note) SELECT ?,id,?,? FROM mountains WHERE external_id=?',
  );
  mk.run(u, 'climbed', 'Pierwsze wejście latem', 'seed-rysy');
  mk.run(u, 'climbed', null, 'seed-sniezka');
  mk.run(u, 'fav', null, 'seed-montblanc');
})();
console.log('Dane testowe dodane. Konto: demo@summitseeker.pl / demo1234');
