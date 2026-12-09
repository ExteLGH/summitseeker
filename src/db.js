// Połączenie z bazą SQLite i uruchamianie migracji (pliki z folderu migrations/).

const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const db = new Database(cfg.dbPath);
db.pragma('journal_mode = DELETE'); // zwykły plik data.db (bez -wal/-shm), łatwy do otwarcia w przeglądarkach bazdb.pragma('foreign_keys = ON');
// każde zapytanie SQL jest przygotowane tylko raz (mniej pracy dla natywnego modułu), a baza jest zamykana przy wyjściu
const rawPrepare = db.prepare.bind(db),
  stmts = new Map();
db.prepare = (sql) => {
  let s = stmts.get(sql);
  if (!s) {
    s = rawPrepare(sql);
    stmts.set(sql, s);
  }
  return s;
};
process.on('exit', () => {
  try {
    db.close();
  } catch {}
});
// migracje: pliki migrations/*.sql wykonywane po kolei, każdy raz
function migrate() {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations(name TEXT PRIMARY KEY, applied_at TEXT DEFAULT CURRENT_TIMESTAMP)',
  );
  const dir = path.join(__dirname, '..', 'migrations'),
    done = new Set(
      db
        .prepare('SELECT name FROM schema_migrations')
        .all()
        .map((r) => r.name),
    );
  for (const f of fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    if (done.has(f)) continue;
    db.transaction(() => {
      db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
      db.prepare('INSERT INTO schema_migrations(name) VALUES(?)').run(f);
    })();
    console.log('Migracja wykonana:', f);
  }
}
module.exports = { db, migrate };
