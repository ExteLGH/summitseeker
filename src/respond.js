// Jednolity format: {ok:true,data} lub {ok:false,error:{code,message}}
class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const ok = (res, data, status = 200) => res.status(status).json({ ok: true, data });
const wrap = (fn) => (req, res, next) =>
  Promise.resolve()
    .then(() => fn(req, res, next))
    .catch(next);
const notFound = (req, res, next) =>
  next(new HttpError(404, 'NOT_FOUND', 'Nie znaleziono: ' + req.originalUrl));
const errorHandler = (err, req, res, next) => {
  const known = !!err.status;
  if (!known) console.error(err);
  res.status(err.status || 500).json({
    ok: false,
    error: {
      code: err.code || (known ? 'BAD_REQUEST' : 'INTERNAL'),
      message: known ? err.message : 'Błąd serwera.',
    },
  });
};
module.exports = { HttpError, ok, wrap, notFound, errorHandler };
