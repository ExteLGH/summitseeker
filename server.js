// Punkt startowy: uruchamia serwer HTTP. Uruchomienie: npm start

const cfg = require('./src/config');
const app = require('./src/app');

// Nieoczekiwany błąd nie wyłącza serwera, tylko jest wypisany w terminalu
process.on('unhandledRejection', (e) => console.error('Nieobsłużony błąd (promise):', e));
process.on('uncaughtException', (e) => console.error('Nieobsłużony błąd:', e));

const server = app.listen(cfg.port, () => console.log('SummitSeeker: http://localhost:' + cfg.port));

// Spokojne zamknięcie (hosting wysyła SIGTERM przy restarcie)
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log('Zamykanie serwera…');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
