const assert = require('assert');
const db = require('../data').load();
if (db.errors.length) { console.error(db.errors.join('\n')); process.exit(1); }
const p = t => db.findPlayers(t).map(x => x.id);
const c = t => db.findClubs(t).map(x => x.id);
const first = t => db.findPlayers(t)[0]?.name;
assert.strictEqual(first('messi'), 'Lionel Messi');
assert.strictEqual(first('Mesi'), 'Lionel Messi');            // errata tolerada
assert.strictEqual(first('cristiano ronaldo'), 'Cristiano Ronaldo');
assert.strictEqual(first('Mbappé'), 'Kylian Mbappé');
assert.strictEqual(first('Joselu'), 'Joselu');                 // solo en Transfermarkt
assert.strictEqual(first('maradona'), 'Diego Maradona');       // solo en la lista curada
assert.deepStrictEqual(c('Barça'), ['barcelona']);
assert.deepStrictEqual(c('Atlético de Madrid'), ['atletico']);
assert.deepStrictEqual(c('Manchester United'), ['manutd']);
assert.ok(c('madrid').includes('realmadrid') && c('madrid').includes('atletico'));
assert.ok(p('silva').length >= 3);                              // apellido ambiguo
assert.deepStrictEqual(p('xyzzy'), []);
const messi = db.findPlayers('messi')[0].id;
assert.ok(db.playedFor(messi, 'psg'));
assert.ok(!db.playedFor(messi, 'realmadrid'));
assert.ok(db.findPlayers('cristiano ronaldo')[0].clubs.has('alnassr')); // fusión curada + Transfermarkt
assert.strictEqual(db.suggest('player', 'ibra')[0], 'Zlatan Ibrahimović');
assert.strictEqual(db.suggest('club', 'man')[0], 'Manchester United');
assert.deepStrictEqual(db.suggest('player', 'i'), []);
console.log(`OK datos: ${db.players.size} futbolistas, ${db.clubs.size} clubes.`);
