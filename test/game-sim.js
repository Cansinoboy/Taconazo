// Simula una partida de 4 jugadores contra el servidor real.
process.env.PORT = 3999;
process.env.TURN_MS = 2500;
process.env.COUNTDOWN_MS = 0;
const assert = require('assert');
const { io } = require('socket.io-client');
const { server } = require('../server');

const URL = 'http://localhost:3999';
const emit = (s, ev, data) => new Promise(r => s.emit(ev, data, r));
const wait = ms => new Promise(r => setTimeout(r, ms));
const last = {};

(async () => {
  const names = ['Ana', 'Bea', 'Carlos', 'Dani', 'Eva'];
  const socks = names.map(n => { const s = io(URL); s.on('room', d => { last[n] = d; }); return s; });
  await Promise.all(socks.map(s => new Promise(r => s.on('connect', r))));
  const [A, B, C, D, E] = socks;

  const byId = {};
  const created = await emit(A, 'create', { name: 'Ana', isPublic: true, maxPlayers: 5 });
  assert.ok(created.code && created.code.length === 5);
  byId[created.you] = A;
  for (const [s, n] of [[B, 'Bea'], [C, 'Carlos'], [D, 'Dani'], [E, 'Eva']]) {
    const r = await emit(s, 'join', { name: n, code: created.code.toLowerCase() });
    assert.ok(!r.error, r.error);
    byId[r.you] = s;
  }
  const full = await emit(io(URL), 'join', { name: 'Fede', code: created.code });
  assert.strictEqual(full.error, 'La sala está llena');
  assert.ok((await emit(B, 'start')).error, 'solo el creador empieza');
  assert.ok(!(await emit(A, 'start')).error);
  await wait(50);

  const current = () => byId[last.Ana.room.game.turnId];
  const say = async text => { const r = await emit(current(), 'answer', { text }); await wait(30); return r; };

  // Cadena válida: Messi -> PSG -> Neymar
  assert.ok((await say('Leo Messi')).ok);
  assert.ok((await say('psg')).ok);
  assert.ok((await say('Neymar')).ok);
  const unknown = await say('Club Inventado');
  assert.ok(unknown.retry, 'nombre no reconocido permite reintentar');

  // Mismo club del que viene el futbolista -> eliminado; la cadena sigue igual para el siguiente
  const same = await say('PSG');
  assert.ok(!same.ok && /otro club/.test(same.message), same.message);
  assert.strictEqual(last.Ana.room.players.filter(p => p.alive).length, 4);
  assert.strictEqual(last.Ana.room.game.anchor.name, 'Neymar', 'la cadena sigue desde la última respuesta');
  assert.ok((await say('Santos')).ok);

  // Respuesta incorrecta: futbolista que no jugó en Santos -> eliminado, sigue pidiendo jugador del Santos
  const bad = await say('Zidane');
  assert.ok(!bad.ok && /no ha jugado/.test(bad.message));
  assert.strictEqual(last.Ana.room.players.filter(p => p.alive).length, 3);
  assert.strictEqual(last.Ana.room.game.anchor.name, 'Santos FC');

  // Repetida: Neymar ya se dijo (y sí jugó en el Santos)
  const rep = await say('Neymar');
  assert.ok(!rep.ok && /ya se ha dicho/.test(rep.message));
  assert.strictEqual(last.Ana.room.players.filter(p => p.alive).length, 2);

  // Los clubes sí se pueden repetir en la partida: Santos > Robinho > Real Madrid > Mbappé > PSG (ya dicho antes)
  assert.ok((await say('Robinho')).ok, 'Robinho jugó en el Santos');
  assert.ok((await say('Real Madrid')).ok);
  assert.ok((await say('Mbappe')).ok);
  const back = await say('PSG');
  assert.ok(back.ok, 'club repetido en la partida permitido: ' + back.message);

  // Tiempo agotado: nadie responde
  await wait(3500);
  assert.strictEqual(last.Ana.room.state, 'ended');
  const winner = last.Ana.room.players.find(p => p.id === last.Ana.room.winnerId);
  assert.ok(winner && winner.alive);
  console.log('OK simulación: ganó', winner.name, '| cadena:', last.Ana.room.game.chain.map(c => c.reset ? '—' : (c.ok ? c.name : 'X ' + c.name)).join(' > '));

  assert.ok(!(await emit(A, 'again')).error || last.Ana.room.hostId !== A.id);
  socks.forEach(s => s.close());
  server.close();
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
