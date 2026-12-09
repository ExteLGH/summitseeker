// Aplikacja Express (bez uruchamiania serwera), dzięki temu można ją testować automatycznie.

const express = require('express');
const path = require('path');
const cfg = require('./config');
const { db, migrate } = require('./db');
const { securityHeaders, rateLimit } = require('./security');
const { notFound, errorHandler } = require('./respond');

migrate(); // baza tworzona od zera z plików migrations/*.sql

const app = express();
app.disable('x-powered-by');
if (cfg.trustProxy) app.set('trust proxy', cfg.trustProxy);
app.use(securityHeaders);
app.use(express.json({ limit: '50kb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Log każdego zapytania do API (metoda, adres, kod odpowiedzi, czas)
app.use('/api', (req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    if (process.env.NODE_ENV !== 'test') {
      console.log(req.method, req.originalUrl, res.statusCode, Date.now() - start + ' ms');
    }
  });
  next();
});

// Sprawdzenie, czy aplikacja i baza działają (używane przez hosting do kontroli stanu)
app.get('/api/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ ok: true, data: { status: 'ok', uptime_s: Math.round(process.uptime()) } });
});

// Ograniczenie prób logowania i rejestracji (ochrona przed zgadywaniem haseł)
app.use(['/api/login', '/api/register'], rateLimit({ windowMs: cfg.authRateWindowMs, max: cfg.authRateMax }));

app.use('/api', require('./routes/auth'));
app.use('/api/me', require('./routes/account'));
app.use('/api', require('./routes/mountains'));
app.use('/api/marks', require('./routes/marks'));
app.use('/api', notFound);
app.use(errorHandler);

module.exports = app;
