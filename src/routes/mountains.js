// Endpointy publiczne: wyszukiwanie szczytów, szczegóły, opis z Wikipedii, prognoza pogody.

const router = require('express').Router();
const { HttpError, ok, wrap } = require('../respond');
const clean = require('../clean');
const clients = require('../clients');
router.get(
  '/mountains',
  wrap(async (req, res) => {
    const s = clean.parseSearch(req.query);
    const list = await clients.searchMountains(s.q, s.country),
      p = list.map(clean.present);
    ok(
      res,
      p.filter(
        (m) =>
          (m.elevation_m || 0) >= s.min &&
          (m.elevation_m || 0) <= s.max &&
          (!s.difficulty || m.difficulty === s.difficulty),
      ),
    );
  }),
);
router.get(
  '/mountains/:canonical',
  wrap(async (req, res) =>
    ok(res, clean.present(await clients.getMountain(req.params.canonical))),
  ),
);
router.get(
  '/wiki',
  wrap(async (req, res) => {
    const n = clean.str(req.query.name);
    if (!n) throw new HttpError(400, 'VALIDATION', 'Podaj nazwę szczytu.');
    ok(res, await clients.getWiki(n));
  }),
);
router.get(
  '/weather',
  wrap(async (req, res) => {
    const lat = clean.num(req.query.lat),
      lon = clean.num(req.query.lon),
      el = clean.num(req.query.elevation);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180)
      throw new HttpError(400, 'VALIDATION', 'Niepoprawne współrzędne.');
    ok(res, await clients.getForecast(lat, lon, el));
  }),
);
module.exports = router;
