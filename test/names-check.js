// Nombres que se confunden: el nombre exacto de un famoso manda sobre alias de otros
const assert = require('assert');
const { load } = require('../data.js');
const { Room } = require('../game.js');
const db = load();
const room = new Room({ code: 'TEST', isPublic: false, maxPlayers: 6, db, onChange: () => {} });
room.fail = (m, t, msg) => ({ ok: false, message: msg });
room.succeed = (m, item) => ({ ok: true, item });
const at = (clubName, text) => {
  const club = db.findClubs(clubName)[0];
  room.game = { expect: 'player', anchor: { type: 'club', id: club.id, name: club.name }, usedPlayers: new Set(), prevClub: null, chain: [] };
  return room.answerPlayer({ name: 'Prueba' }, text);
};
let r = at('Real Madrid', 'Ronaldinho');
assert.ok(!r.ok, 'Ronaldinho no jugó en el Real Madrid: no puede valer como Ronaldo Nazário');
r = at('FC Barcelona', 'Ronaldinho');
assert.ok(r.ok && r.item.name === 'Ronaldinho', 'Ronaldinho en el Barça');
r = at('Real Madrid', 'Ronaldo');
assert.ok(r.ok, '"Ronaldo" en el Real Madrid vale (Cristiano o Nazário)');
r = at('Juventus', 'Ronaldo');
assert.ok(r.ok && r.item.name === 'Cristiano Ronaldo', '"Ronaldo" en la Juve es Cristiano');
console.log('OK nombres: Ronaldinho ya no vale como Ronaldo Nazário; "Ronaldo" sigue valiendo.');
