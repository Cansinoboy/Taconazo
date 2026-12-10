// Recargar la página en mitad de la partida no te elimina si vuelves a tiempo.
process.env.PORT = 3997;
process.env.TURN_MS = 4000;
process.env.COUNTDOWN_MS = 300;
process.env.RECONNECT_MS = 4000;
const assert = require('assert');
const { io } = require('socket.io-client');
const { server } = require('../server');
const URL = 'http://localhost:3997';
const emit = (s, ev, d) => new Promise(r => s.emit(ev, d, r));
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) return false; await wait(50); } return true; };
const connect = () => new Promise(r => { const s = io(URL, { forceNew: true }); s.on('connect', () => r(s)); });

(async () => {
  let last;
  const A = await connect(); A.on('room', d => { last = d.room; });
  const B = await connect();
  const a = await emit(A, 'create', { name: 'Ana' });
  const b = await emit(B, 'join', { name: 'Bea', code: a.code });
  assert.ok(b.token, 'devuelve token');
  assert.ok((await emit(A, 'start')).error === null);
  await wait(100);
  assert.strictEqual(last.game.turnId, null, 'cuenta atrás: aún no hay turno');
  assert.ok(last.game.countdownMs > 0);
  await wait(400);
  assert.ok(last.game.turnId, 'tras la cuenta atrás empieza el turno');

  // Bea "recarga": se desconecta y vuelve con su token
  B.close();
  assert.ok(await until(() => last.players.find(p => p.id === b.you).connected === false), 'marcada como desconectada');
  assert.ok(last.players.find(p => p.id === b.you).alive, 'sigue viva mientras vuelve');
  const B2 = await connect();
  const res = await emit(B2, 'resume', { code: a.code, token: b.token });
  assert.strictEqual(res.you, b.you, 'recupera su sitio');
  assert.ok(await until(() => last.players.find(p => p.id === b.you).connected === true), 'vuelve a estar conectada');

  // Token falso no entra
  assert.ok((await emit(await connect(), 'resume', { code: a.code, token: 'x' })).error);

  // Si no vuelve a tiempo, queda fuera
  B2.close();
  assert.ok(await until(() => last.state === 'ended', 8000), 'Bea eliminada por no volver; gana Ana');
  assert.strictEqual(last.winnerId, a.you);
  console.log('OK reconexión: cuenta atrás, volver tras recargar y expulsión por no volver');
  A.close(); server.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
