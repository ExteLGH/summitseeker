// Konto zalogowanego użytkownika: dane i statystyki, zmiana nazwy i hasła, usunięcie konta.

const router = require('express').Router();
const bcrypt = require('bcryptjs');
const { db } = require('../db');
const { requireAuth } = require('./auth');
const { HttpError, ok, wrap } = require('../respond');

router.use(requireAuth);

// Statystyki liczone w bazie (punkty jak w marks.js: wysokość / 100, minimum 1 za zdobyty szczyt)
function loadAccount(userId) {
  const user = db.prepare('SELECT id, email, username, created_at FROM users WHERE id = ?').get(userId);
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Konto nie istnieje. Zaloguj się ponownie.');
  const stats = db
    .prepare(
      `SELECT COALESCE(SUM(k.kind = 'fav'), 0) AS favorites,
              COALESCE(SUM(k.kind = 'climbed'), 0) AS climbed,
              COALESCE(SUM(CASE WHEN k.kind = 'climbed'
                   THEN MAX(1, CAST(ROUND(COALESCE(m.elevation_m, 0) / 100.0) AS INTEGER)) END), 0) AS points
       FROM marks k JOIN mountains m ON m.id = k.mountain_id
       WHERE k.user_id = ?`,
    )
    .get(userId);
  return { ...user, stats };
}

// Sprawdza hasło użytkownika przed operacjami wrażliwymi
function requirePassword(userId, password) {
  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
  if (!user || !bcrypt.compareSync(String(password || ''), user.password_hash)) {
    throw new HttpError(401, 'BAD_CREDENTIALS', 'Niepoprawne hasło.');
  }
}

router.get('/', wrap((req, res) => ok(res, loadAccount(req.user.id))));

router.put(
  '/',
  wrap((req, res) => {
    const username = String(req.body?.username || '').trim();
    if (!username || username.length > 40) {
      throw new HttpError(400, 'VALIDATION', 'Nazwa użytkownika musi mieć od 1 do 40 znaków.');
    }
    db.prepare('UPDATE users SET username = ? WHERE id = ?').run(username, req.user.id);
    ok(res, loadAccount(req.user.id));
  }),
);

router.put(
  '/password',
  wrap((req, res) => {
    const { current_password, new_password } = req.body || {};
    if (String(new_password || '').length < 6) {
      throw new HttpError(400, 'VALIDATION', 'Nowe hasło musi mieć co najmniej 6 znaków.');
    }
    requirePassword(req.user.id, current_password);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      bcrypt.hashSync(new_password, 10),
      req.user.id,
    );
    ok(res, { changed: true });
  }),
);

// Usunięcie konta kasuje też wszystkie wpisy użytkownika (ON DELETE CASCADE w bazie)
router.delete(
  '/',
  wrap((req, res) => {
    requirePassword(req.user.id, req.body?.password);
    db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
    ok(res, { deleted: true });
  }),
);

module.exports = router;
