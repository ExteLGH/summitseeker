// CRUD: ulubione i zdobyte szczyty zalogowanego użytkownika
const router = require('express').Router();
const { db } = require('../db');
const { requireAuth } = require('./auth');
const { HttpError, ok, wrap } = require('../respond');
// Zapytanie łączące wpis użytkownika ze szczytem. Punkty (tylko za zdobyte) = wysokość / 100.
const SELECT_MARKS = `
  SELECT k.id, k.kind, k.note, k.created_at,
         m.external_id AS mid, m.name, m.elevation_m, m.canonical, m.country,
         CASE WHEN k.kind = 'climbed'
              THEN MAX(1, CAST(ROUND(COALESCE(m.elevation_m, 0) / 100.0) AS INTEGER))
              ELSE 0 END AS points
  FROM marks k
  JOIN mountains m ON m.id = k.mountain_id`;

// Zwraca jeden wpis użytkownika albo błąd 404.
const findMark = (id, uid) => {
  const m = db.prepare(SELECT_MARKS + ' WHERE k.id=? AND k.user_id=?').get(id, uid);
  if (!m) throw new HttpError(404, 'NOT_FOUND', 'Nie znaleziono wpisu.');
  return m;
};
router.use(requireAuth);
router.get(
  '/',
  wrap((req, res) => {
    const marks = db
      .prepare(SELECT_MARKS + ' WHERE k.user_id=? ORDER BY k.created_at DESC,k.id DESC')
      .all(req.user.id);
    ok(res, { marks, points: marks.reduce((s, m) => s + m.points, 0) });
  }),
);
router.get(
  '/:id',
  wrap((req, res) => ok(res, findMark(+req.params.id, req.user.id))),
);
router.post(
  '/',
  wrap((req, res) => {
    const { kind, mountain_id, note } = req.body || {};
    if (
      !['fav', 'climbed'].includes(kind) ||
      typeof mountain_id !== 'string' ||
      (note != null && String(note).length > 500)
    )
      throw new HttpError(400, 'VALIDATION', 'Niepoprawne dane wpisu.');
    const m = db.prepare('SELECT id FROM mountains WHERE external_id=?').get(mountain_id);
    if (!m)
      throw new HttpError(
        404,
        'MOUNTAIN_NOT_FOUND',
        'Najpierw wyszukaj lub otwórz ten szczyt.',
      );
    try {
      const i = db
        .prepare('INSERT INTO marks(user_id,mountain_id,kind,note) VALUES(?,?,?,?)')
        .run(req.user.id, m.id, kind, note ?? null);
      ok(res, findMark(i.lastInsertRowid, req.user.id), 201);
    } catch (e) {
      if (e.code === 'SQLITE_CONSTRAINT_UNIQUE')
        throw new HttpError(409, 'DUPLICATE', 'Ten szczyt jest już dodany.');
      throw e;
    }
  }),
);
router.put(
  '/:id',
  wrap((req, res) => {
    const note = req.body?.note;
    if (note !== null && (typeof note !== 'string' || note.length > 500))
      throw new HttpError(400, 'VALIDATION', 'Notatka: tekst do 500 znaków lub null.');
    if (
      !db
        .prepare('UPDATE marks SET note=? WHERE id=? AND user_id=?')
        .run(note, +req.params.id, req.user.id).changes
    )
      throw new HttpError(404, 'NOT_FOUND', 'Nie znaleziono wpisu.');
    ok(res, findMark(+req.params.id, req.user.id));
  }),
);
router.delete(
  '/:id',
  wrap((req, res) => {
    if (
      !db
        .prepare('DELETE FROM marks WHERE id=? AND user_id=?')
        .run(+req.params.id, req.user.id).changes
    )
      throw new HttpError(404, 'NOT_FOUND', 'Nie znaleziono wpisu.');
    ok(res, { deleted: +req.params.id });
  }),
);
module.exports = router;
