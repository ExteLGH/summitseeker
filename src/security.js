// Zabezpieczenia: nagłówki HTTP i ograniczenie liczby prób logowania.

const { HttpError } = require('./respond');

// Podstawowe nagłówki bezpieczeństwa dodawane do każdej odpowiedzi
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff'); // przeglądarka nie zgaduje typu pliku
  res.setHeader('X-Frame-Options', 'DENY'); // strony nie da się osadzić w cudzej ramce
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

// Prosty limiter w pamięci: najwyżej `max` zapytań z jednego IP w oknie `windowMs`
function rateLimit({ windowMs, max }) {
  const hits = new Map(); // ip -> { count, resetAt }
  setInterval(() => {
    const now = Date.now();
    for (const [ip, record] of hits) if (now > record.resetAt) hits.delete(ip);
  }, windowMs).unref();

  return (req, res, next) => {
    const now = Date.now();
    let record = hits.get(req.ip);
    if (!record || now > record.resetAt) {
      record = { count: 0, resetAt: now + windowMs };
      hits.set(req.ip, record);
    }
    record.count++;
    if (record.count > max) {
      res.setHeader('Retry-After', Math.ceil((record.resetAt - now) / 1000));
      return next(new HttpError(429, 'RATE_LIMITED', 'Zbyt wiele prób. Spróbuj ponownie za kilka minut.'));
    }
    next();
  };
}

module.exports = { securityHeaders, rateLimit };
