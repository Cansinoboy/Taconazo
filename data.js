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

// Decodifica línea a línea: si se lee el archivo entero como un solo texto, cada nombre guardado
// mantiene vivo en memoria el archivo completo (15 MB de Wikidata)
function readLines(file) {
  const buf = fs.readFileSync(path.join(__dirname, 'data', file));
  const lines = [];
  for (let start = 0; start < buf.length;) {
    let end = buf.indexOf(10, start);
    if (end < 0) end = buf.length;
    const l = buf.toString('utf8', start, end).trim();
    if (l && !l.startsWith('#')) lines.push(l);
    start = end + 1;
  }
  return lines;
}

function buildIndex(entries, isClub) {
  const index = new Map(); // clave normalizada -> [ids] (arrays: ocupan mucha menos memoria que Set)
  const add = (key, id) => {
    const k = normalize(key, isClub);
    if (!k) return;
    const ids = index.get(k);
    if (!ids) index.set(k, [id]);
    else if (!ids.includes(id)) ids.push(id);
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
  // Nombres coreanos, chinos... se escriben en los dos órdenes: "Heung-min Son" = "Son Heung-min"
  const w = q.split(' ');
  if (!isClub && w.length >= 2 && w.length <= 3) {
    for (const k of [[w[w.length - 1], ...w.slice(0, -1)].join(' '), [...w.slice(1), w[0]].join(' ')]) if (index.has(k)) return [...index.get(k)];
  }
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

// Lista de ids con la interfaz de Set que usa game.js (has, add, size) pero mucho más ligera:
// con más de 100.000 futbolistas, un Set por futbolista no cabe en la memoria del servidor.
class IdList extends Array {
  has(id) { return this.includes(id); }
  add(id) { if (!this.includes(id)) this.push(id); return this; }
  get size() { return this.length; }
}
const idList = ids => IdList.from(new Set(ids));

function readOptional(file) {
  return fs.existsSync(path.join(__dirname, 'data', file)) ? readLines(file) : [];
}

function load() {
  const clubs = new Map();
  const wdToClub = new Map(); // id de Wikidata (Q...) -> id del juego
  for (const line of readLines('clubs.txt')) {
    const [id, name, aliases = '', wdId] = line.split('|');
    clubs.set(id, { id, name, aliases: aliases.split(';').filter(Boolean) });
    if (wdId) wdId.split(',').map(s => s.trim()).filter(Boolean).forEach(q => wdToClub.set(q, id));
  }
  // Clubes de Wikidata que no están en la lista curada (si lo están, se suman sus alias)
  for (const line of readOptional('wd_clubs.txt')) {
    const [wdId, name, aliases = ''] = line.split('|');
    const extra = aliases.split(';').filter(Boolean);
    if (wdToClub.has(wdId)) {
      const c = clubs.get(wdToClub.get(wdId));
      [name, ...extra].forEach(a => { if (a !== c.name && !c.aliases.includes(a)) c.aliases.push(a); });
      continue;
    }
    clubs.set(wdId, { id: wdId, name, aliases: extra });
    wdToClub.set(wdId, wdId);
  }

  const players = new Map();
  const errors = [];
  const byName = new Map(); // nombre normalizado -> jugadores de Wikidata con ese nombre
  for (const line of readOptional('wd_players.txt')) {
    const [id, name, fame, clubList = '', aliases = ''] = line.split('|');
    const clubIds = clubList.split(',').map(c => wdToClub.get(c)).filter(Boolean);
    const p = { id, name, aliases: aliases.split(';').filter(Boolean), clubs: idList(clubIds), fame: Number(fame) || 0, source: 'wikidata' };
    players.set(id, p);
    [name, ...p.aliases].forEach((n, i) => {
      const key = normalize(n);
      if (!byName.has(key)) byName.set(key, []);
      if (!byName.get(key).some(x => x.p === p)) byName.get(key).push({ p, byLabel: i === 0 });
    });
  }
  // Lista curada: corrige o completa a los de Wikidata (apodos, clubes que faltan) o los añade
  for (const line of readLines('players.txt')) {
    const [name, aliases = '', clubList = ''] = line.split('|');
    const clubIds = clubList.split(',').map(s => s.trim()).filter(Boolean);
    clubIds.filter(c => !clubs.has(c)).forEach(c => errors.push(`Club desconocido "${c}" en ${name}`));
    // Solo se fusiona si comparten algún club: evita mezclar a dos futbolistas que se llaman igual
    // Primero quien se llama así; un alias solo si nadie se llama así ("Ronaldinho" no es Ronaldo Nazário)
    const existing = (byName.get(normalize(name)) || [])
      .filter(({ p }) => clubIds.some(c => p.clubs.has(c)))
      .sort((a, b) => b.byLabel - a.byLabel || b.p.fame - a.p.fame)[0]?.p;
    if (existing) {
      existing.name = name;
      existing.aliases.push(...aliases.split(';').filter(Boolean));
      clubIds.forEach(c => existing.clubs.add(c));
      existing.fame += 1e9;
      existing.source = 'ambas';
    } else {
      const id = normalize(name).replace(/ /g, '_');
      if (players.has(id)) errors.push(`Futbolista duplicado: ${name}`);
      players.set(id, { id, name, aliases: aliases.split(';').filter(Boolean), clubs: idList(clubIds), fame: 1e9, source: 'curada' });
    }
  }

  const clubPlayers = new Map([...clubs.keys()].map(id => [id, new IdList()]));
  for (const p of players.values()) p.clubs.forEach(c => clubPlayers.get(c)?.push(p.id)); // ids únicos: push directo
  // Los clubes de la lista curada van delante cuando un nombre es ambiguo ("Juventus", "Athletic")
  for (const c of clubs.values()) c.fame = clubPlayers.get(c.id).size + (/^Q\d+$/.test(c.id) ? 0 : 1e6);

  // Alias automáticos para clubes: cada palabra del nombre que solo aparece en un club ("Brighton", "Sassuolo")
  const tokenCount = new Map();
  const tokensOf = c => new Set([c.name, ...c.aliases].flatMap(n => normalize(n, true).split(' ')).filter(t => t.length >= 4 && !/^\d+$/.test(t)));
  for (const c of clubs.values()) for (const t of tokensOf(c)) tokenCount.set(t, (tokenCount.get(t) || 0) + 1);
  for (const c of clubs.values()) for (const t of tokensOf(c)) if (tokenCount.get(t) === 1 && !c.aliases.includes(t)) c.aliases.push(t);

  const playerIndex = buildIndex([...players.values()], false);
  const clubIndex = buildIndex([...clubs.values()], true);
  // Los alias de futbolistas ya están en el índice: no hace falta guardarlos dos veces (memoria del servidor)
  for (const p of players.values()) p.aliases = null;
  const byFame = (a, b) => b.fame - a.fame;

  // Futbolistas conocidos con los que un bot puede empezar una cadena
  const famous = [...players.values()].filter(p => p.fame >= 1e9);

  // Sugerencias mientras se escribe: no filtra por la cadena (no da pistas), solo por lo que se ha tecleado.
  // Recorre las claves del índice (nombres, alias y apellidos ya normalizados).
  function suggest(type, text, limit = 5) {
    const isClub = type === 'club';
    const q = normalize(text, isClub);
    if (q.length < 2) return [];
    const [index, entries] = isClub ? [clubIndex, clubs] : [playerIndex, players];
    const score = new Map(); // id -> 2 exacto, 1 alguna palabra empieza igual ("ibra" → Ibrahimović)
    for (const [k, ids] of index) {
      const sc = k === q ? 2 : (k.startsWith(q) || k.includes(' ' + q)) ? 1 : -1;
      if (sc < 0) continue;
      for (const id of ids) if ((score.get(id) ?? -1) < sc) score.set(id, sc);
    }
    const hits = [...score].map(([id, sc]) => ({ name: entries.get(id).name, score: sc, fame: entries.get(id).fame || 0 }));
    // Manda el nombre que se ve, no los alias (nombres completos, apodos tipo "el Messi turco"):
    // si coincide el nombre, sube; si además es un famoso de la lista curada, va delante aunque
    // solo coincida el principio ("beck" → Beckham antes que un tal Beck)
    const rank = h => {
      const nm = normalize(h.name, isClub);
      const nameHit = nm === q || nm.startsWith(q) || nm.includes(' ' + q);
      // y si el nombre empieza por lo escrito, un poco más ("ath" → Athletic Club antes que Charlton Athletic)
      return h.score + (nameHit ? 0.5 : -0.5) + (nm.startsWith(q) ? 0.25 : 0) + (nameHit && h.fame >= (isClub ? 1e6 : 1e9) ? 1.5 : 0);
    };
    hits.sort((a, b) => rank(b) - rank(a) || b.fame - a.fame);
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
