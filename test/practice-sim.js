// Partida de práctica: un humano que no responde contra 3 bots en difícil.
process.env.PORT = 3998;
process.env.TURN_MS = 3000;
process.env.COUNTDOWN_MS = 0;
const assert = require('assert');
const { io } = require('socket.io-client');
const { server } = require('../server');
let last;
const s = io('http://localhost:3998');
s.on('room', d => { last = d.room; });
s.on('connect', () => s.emit('practice', { name: 'Jordi', bots: 3, level: 'dificil' }, res => {
  assert.ok(!res.error, res.error);
  const t0 = Date.now();
  const iv = setInterval(() => {
    if (last && last.state === 'ended') {
      clearInterval(iv);
      const ok = last.game.chain.filter(c => c.ok);
      const winner = last.players.find(p => p.id === last.winnerId);
      assert.ok(last.players.filter(p => p.bot).length === 3);
      assert.ok(ok.length > 0, 'los bots deberían haber respondido algo');
      console.log(`OK práctica: ganó ${winner && winner.name}, ${ok.length} respuestas válidas:`, ok.slice(0, 8).map(c => c.name).join(' > '));
      s.close(); server.close(); process.exit(0);
    }
    if (Date.now() - t0 > 120000) { console.error('No terminó'); process.exit(1); }
  }, 200);
}));
