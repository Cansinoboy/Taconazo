// Si el futbolista solo ha jugado en el club del que viene, ese club se puede repetir (Jordi, 10-dic)
const assert = require('assert');
const { load } = require('../data.js');
const { Room } = require('../game.js');
const db = load();
const room = new Room({ code: 'TEST', isPublic: false, maxPlayers: 6, db, onChange: () => {} });
const me = { name: 'Prueba' };
const setup = (player, fromClub) => {
  room.game = { expect: 'club', anchor: { type: 'player', id: player.id, name: player.name }, usedPlayers: new Set([player.id]), prevClub: { type: 'club', id: fromClub.id, name: fromClub.name }, chain: [] };
};
room.fail = (m, t, msg) => ({ ok: false, message: msg });
room.succeed = (m, item) => ({ ok: true, item });
// 1) futbolista de un solo club: repetir el club vale
const one = [...db.players.values()].find(p => p.clubs.size === 1);
const onlyClub = db.clubs.get([...one.clubs][0]);
setup(one, onlyClub);
assert.ok(room.hasAnswers(), 'debe haber respuesta');
let r = room.answerClub(me, onlyClub.name);
assert.ok(r.ok, `${one.name} solo jugó en ${onlyClub.name}: debe valer repetirlo (${r.message})`);
assert.ok(room.botChoice(100), 'el bot también debe poder responder');
// 2) futbolista con varios clubes: repetir el club anterior sigue sin valer
const many = [...db.players.values()].find(p => p.clubs.size >= 2);
const from = db.clubs.get([...many.clubs][0]);
setup(many, from);
r = room.answerClub(me, from.name);
assert.ok(!r.ok, 'con varios clubes no se puede repetir el anterior');
const pick = room.botChoice(100);
assert.ok(pick && pick.id !== from.id, 'el bot elige otro club');
console.log(`OK club único: ${one.name} -> ${onlyClub.name} se puede repetir; ${many.name} sigue necesitando otro club.`);
