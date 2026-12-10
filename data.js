// Carga la base de datos curada y resuelve texto libre a futbolistas o clubes.
const fs = require('fs');
const path = require('path');

const CLUB_STOPWORDS = new Set(['fc', 'cf', 'ac', 'as', 'sc', 'cd', 'rcd', 'afc', 'ud', 'sd', 'ssc', 'club', 'de', 'del', 'la', 'el', 'the']);

function normalize(text, isClub = false) {
  let s = String(text || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/ø/gi, 'o').replace(/ı/g, 'i').replace(/ß/g, 'ss')
    .toLowerCase()
    .replace(/['’`´.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (isClub) s = s.split(' ').filter(w => !CLUB_STOPWORDS.has(w)).join(' ');
  return s;
}

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

function readLines(file) {
  return fs.readFileSync(path.join(__dirname, 'data', file), 'utf8')
    .split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
}

function buildIndex(entries, isClub) {
  const index = new Map(); // clave normalizada -> Set(ids)
  const add = (key, id) => {
    const k = normalize(key, isClub);
    if (!k) return;
    if (!index.has(k)) index.set(k, new Set());
    index.get(k).add(id);
  };
  for (const e of entries) {
    add(e.name, e.id);
    e.aliases.forEach(a => add(a, e.id));
    if (!isClub) {
      const parts = normalize(e.name).split(' ');
      const last = parts[parts.length - 1];
      if (parts.length > 1 && last.length >= 4) add(last, e.id); // apellido
    }
  }
  return index;
}

function lookup(index, text, isClub) {
  const q = normalize(text, isClub);
  if (!q) return [];
  if (index.has(q)) return [...index.get(q)];
  const tolerance = q.length >= 9 ? 2 : q.length >= 4 ? 1 : 0;
  if (!tolerance) return [];
  let best = tolerance + 1;
  let found = new Set();
  for (const [k, ids] of index) {
    const d = levenshtein(q, k);
    if (d < best) { best = d; found = new Set(ids); }
    else if (d === best) ids.forEach(id => found.add(id));
  }
  return best <= tolerance ? [...found] : [];
}

function readOptional(file) {
  return fs.existsSync(path.join(__dirname, 'data', file)) ? readLines(file) : [];
}

function load() {
  const clubs = new Map();
  const tmToClub = new Map(); // id de Transfermarkt -> id del juego
  for (const line of readLines('clubs.txt')) {
    const [id, name, aliases = '', tmId] = line.split('|');
    clubs.set(id, { id, name, aliases: aliases.split(';').filter(Boolean) });
    if (tmId) tmToClub.set(tmId.trim(), id);
  }
  // Clubes extra de Transfermarkt que no están en la lista curada
  for (const line of readOptional('tm_clubs.txt')) {
    const [tmId, name, full = ''] = line.split('|');
    if (tmToClub.has(tmId)) continue;
    const id = 'tm' + tmId;
    clubs.set(id, { id, name, aliases: full ? [full] : [] });
    tmToClub.set(tmId, id);
  }

  const players = new Map();
  const errors = [];
  const byName = new Map(); // nombre normalizado -> jugadores de Transfermarkt con ese nombre
  for (const line of readOptional('tm_players.txt')) {
    const [tmId, name, fame, clubList = ''] = line.split('|');
    const id = 'tm' + tmId;
    const clubIds = clubList.split(',').map(c => tmToClub.get(c)).filter(Boolean);
    const p = { id, name, aliases: [], clubs: new Set(clubIds), fame: Number(fame) || 0, source: 'transfermarkt' };
    players.set(id, p);
    const key = normalize(name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(p);
  }
  // Lista curada: completa a los de Transfermarkt (temporadas anteriores a 2012, ligas no cubiertas) o los añade
  for (const line of readLines('players.txt')) {
    const [name, aliases = '', clubList = ''] = line.split('|');
    const clubIds = clubList.split(',').map(s => s.trim()).filter(Boolean);
    clubIds.filter(c => !clubs.has(c)).forEach(c => errors.push(`Club desconocido "${c}" en ${name}`));
    // Solo se fusiona si comparten algún club: evita mezclar a dos futbolistas que se llaman igual
    const existing = (byName.get(normalize(name)) || [])
      .filter(p => clubIds.some(c => p.clubs.has(c)))
      .sort((a, b) => b.fame - a.fame)[0];
    if (existing) {
      existing.name = name;
      existing.aliases.push(...aliases.split(';').filter(Boolean));
      clubIds.forEach(c => existing.clubs.add(c));
      existing.fame += 1e9;
      existing.source = 'ambas';
    } else {
      const id = normalize(name).replace(/ /g, '_');
      if (players.has(id)) errors.push(`Futbolista duplicado: ${name}`);
      players.set(id, { id, name, aliases: aliases.split(';').filter(Boolean), clubs: new Set(clubIds), fame: 1e9, source: 'curada' });
    }
  }

  const clubPlayers = new Map([...clubs.keys()].map(id => [id, new Set()]));
  for (const p of players.values()) p.clubs.forEach(c => clubPlayers.get(c)?.add(p.id));
  for (const c of clubs.values()) c.fame = clubPlayers.get(c.id).size;

  // Alias automáticos para clubes: cada palabra del nombre que solo aparece en un club ("Brighton", "Sassuolo")
  const tokenCount = new Map();
  const tokensOf = c => new Set([c.name, ...c.aliases].flatMap(n => normalize(n, true).split(' ')).filter(t => t.length >= 4 && !/^\d+$/.test(t)));
  for (const c of clubs.values()) for (const t of tokensOf(c)) tokenCount.set(t, (tokenCount.get(t) || 0) + 1);
  for (const c of clubs.values()) for (const t of tokensOf(c)) if (tokenCount.get(t) === 1 && !c.aliases.includes(t)) c.aliases.push(t);

  const playerIndex = buildIndex([...players.values()], false);
  const clubIndex = buildIndex([...clubs.values()], true);
  const byFame = (a, b) => b.fame - a.fame;

  // Futbolistas conocidos con los que un bot puede empezar una cadena
  const famous = [...players.values()].filter(p => p.fame >= 1e9);

  // Sugerencias mientras se escribe: no filtra por la cadena (no da pistas), solo por lo que se ha tecleado
  const suggestList = (entries, isClub) => entries.map(e => ({ e, keys: [e.name, ...e.aliases].map(n => normalize(n, isClub)).filter(Boolean) }));
  const lists = { player: suggestList([...players.values()], false), club: suggestList([...clubs.values()], true) };
  function suggest(type, text, limit = 5) {
    const isClub = type === 'club';
    const q = normalize(text, isClub);
    if (q.length < 2) return [];
    const hits = [];
    for (const { e, keys } of lists[isClub ? 'club' : 'player']) {
      let score = -1;
      keys.forEach(k => {
        // Exacto primero; después cualquier palabra que empiece igual, ordenado por fama ("ibra" → Ibrahimović)
        const sc = k === q ? 2 : (k.startsWith(q) || k.includes(' ' + q)) ? 1 : -1;
        if (sc > score) score = sc;
      });
      if (score >= 0) hits.push({ name: e.name, score, fame: e.fame || 0 });
    }
    hits.sort((a, b) => b.score - a.score || b.fame - a.fame);
    const out = [];
    for (const h of hits) { if (!out.includes(h.name)) out.push(h.name); if (out.length >= limit) break; }
    return out;
  }

  return {
    clubs, players, clubPlayers, errors, famous, suggest,
    findPlayers: text => lookup(playerIndex, text, false).map(id => players.get(id)).sort(byFame),
    findClubs: text => lookup(clubIndex, text, true).map(id => clubs.get(id)).sort(byFame),
    playedFor: (playerId, clubId) => players.get(playerId)?.clubs.has(clubId) || false,
  };
}

module.exports = { load, normalize };
