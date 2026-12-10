// Si el futbolista solo ha jugado en el club del que viene, el club se repite solo
// y el siguiente tiene que decir otro futbolista de ese club (Jordi, 10-dic)
const assert = require('assert');
const { load } = require('../data.js');
const { Room } = require('../game.js');
const db = load();
const room = new Room({ code: 'TEST', isPublic: false, maxPlayers: 6, db, onChange: () => {} });
room.addPlayer('a', 'Ana', 't1'); room.addPlayer('b', 'Beto', 't2'); room.addPlayer('c', 'Caro', 't3');
room.start('a'); clearTimeout(room.timer);
const g = room.game; g.startsAt = 0;
room.beginTurn = id => { g.turnId = id; g.deadline = Date.now() + 10000; }; // sin temporizadores
// Club con un futbolista de un solo club y otro de varios clubes
let club, one;
for (const c of db.clubs.values()) {
  const ps = [...(db.clubPlayers.get(c.id) || [])].map(id => db.players.get(id));
  const o = ps.find(p => p.clubs.size === 1 && db.findPlayers(p.name)[0]?.id === p.id && db.findPlayers(p.name).length === 1);
  if (o && ps.length > 3 && db.findClubs(c.name)[0]?.id === c.id) { club = c; one = o; break; }
}
const turn = () => room.player(g.turnId);
// Llegamos al club con un futbolista de varios clubes
const many = [...db.clubPlayers.get(club.id)].map(id => db.players.get(id)).find(p => p.clubs.size >= 2 && p.id !== one.id && db.findPlayers(p.name).length === 1);
g.anchor = null; g.expect = 'player'; g.turnId = room.players[0].id; g.deadline = Date.now() + 10000;
assert.ok(room.answer(g.turnId, many.name).ok);
assert.ok(room.answer(g.turnId, club.name).ok);
const who = turn().id;
assert.ok(room.answer(who, one.name).ok, 'el futbolista de un solo club vale');
assert.strictEqual(g.expect, 'player', 'el club se ha puesto solo: ahora toca futbolista');
assert.strictEqual(g.anchor.id, club.id);
const last = g.chain[g.chain.length - 1];
assert.ok(last.auto && last.id === club.id, 'la cadena muestra el club automático');
assert.notStrictEqual(turn().id, who, 'el turno pasa al siguiente');
assert.ok(room.hasAnswers());
clearTimeout(room.timer);
console.log(`OK club único: ${many.name} > ${club.name} > ${one.name} > ${club.name} (automático) > toca otro futbolista.`);
process.exit(0);
