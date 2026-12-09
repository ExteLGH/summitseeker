// Rejestracja, logowanie (token JWT) i sprawdzanie, czy użytkownik jest zalogowany.

const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cfg = require('../config');
const { db } = require('../db');
const { HttpError, ok, wrap } = require('../respond');
const token = (u) => ({
  token: jwt.sign({ id: u.id }, cfg.jwtSecret, { expiresIn: '7d' }),
  username: u.username,
});
router.post(
  '/register',
  wrap((req, res) => {
    const { email, username, password } = req.body || {};
    if (
      !/^\S+@\S+\.\S+$/.test(email || '') ||
      !String(username || '').trim() ||
      String(password || '').length < 6
    )
      throw new HttpError(
        400,
        'VALIDATION',
        'Podaj email, nazwę i hasło (min. 6 znaków).',
      );
    try {
      const i = db
        .prepare('INSERT INTO users(email,username,password_hash) VALUES(?,?,?)')
        .run(email.toLowerCase(), username.trim(), bcrypt.hashSync(password, 10));
      ok(res, token({ id: i.lastInsertRowid, username: username.trim() }), 201);
    } catch (e) {
      if (e.code === 'SQLITE_CONSTRAINT_UNIQUE')
        throw new HttpError(409, 'EMAIL_TAKEN', 'Ten email jest już zajęty.');
      throw e;
    }
  }),
);
router.post(
  '/login',
  wrap((req, res) => {
    const { email = '', password = '' } = req.body || {};
    const u = db
      .prepare('SELECT * FROM users WHERE email=?')
      .get(String(email).toLowerCase());
    if (!u || !bcrypt.compareSync(String(password), u.password_hash))
      throw new HttpError(401, 'BAD_CREDENTIALS', 'Zły email lub hasło.');
    ok(res, token(u));
  }),
);
router.requireAuth = (req, res, next) => {
  try {
    req.user = jwt.verify((req.headers.authorization || '').slice(7), cfg.jwtSecret);
    next();
  } catch {
    next(new HttpError(401, 'UNAUTHORIZED', 'Zaloguj się.'));
  }
};
module.exports = router;
