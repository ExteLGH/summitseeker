// Test ograniczenia prób logowania. Osobny plik, bo limit ustawiany jest przy starcie aplikacji.

process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.AUTH_RATE_MAX = '3'; // po 3 próbach kolejne są blokowane

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');

describe('Ograniczenie prób logowania', () => {
  let server;
  let baseUrl;
  before(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = 'http://127.0.0.1:' + server.address().port;
  });
  after(() => server.close());

  it('po przekroczeniu limitu zwraca 429 z nagłówkiem Retry-After', async () => {
    const attempt = () =>
      fetch(baseUrl + '/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'x@example.com', password: 'zle-haslo' }),
      });
    for (let i = 0; i < 3; i++) assert.equal((await attempt()).status, 401); // zwykłe błędne hasło
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    assert.equal((await blocked.json()).error.code, 'RATE_LIMITED');
  });
});
