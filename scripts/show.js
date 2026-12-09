// Podgląd bazy w terminalu: npm run show   (albo: node scripts/show.js)
const D = require('better-sqlite3');
const cfg = require('../src/config');
const d = new D(cfg.dbPath, { fileMustExist: true });
for (const { name } of d
  .prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
  )
  .all()) {
  const n = d.prepare(`SELECT COUNT(*) n FROM ${name}`).get().n;
  console.log(`\n== ${name} (${n} wierszy)`);
  if (name === 'api_cache') {
    console.table(
      d
        .prepare('SELECT key,length(value) AS znaki,fetched_at FROM api_cache LIMIT 20')
        .all(),
    );
    continue;
  }
  console.table(
    d
      .prepare(
        `SELECT ${name === 'users' ? 'id,email,username,created_at' : '*'} FROM ${name} LIMIT 20`,
      )
      .all(),
  );
}
