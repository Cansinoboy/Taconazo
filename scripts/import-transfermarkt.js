// Genera data/tm_players.txt y data/tm_clubs.txt a partir del dataset público
// transfermarkt-datasets (CC0): https://github.com/dcaribou/transfermarkt-datasets
// Uso: node scripts/import-transfermarkt.js <carpeta con players/appearances/games .csv.gz>
// Solo usa appearances: cada fila es un partido oficial jugado con ese club (criterio del juego).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');

const SRC = process.argv[2];
if (!SRC) { console.error('Indica la carpeta con los .csv.gz'); process.exit(1); }
const OUT = path.join(__dirname, '..', 'data');

function parseLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

async function eachRow(file, fn) {
  const rl = readline.createInterface({ input: fs.createReadStream(path.join(SRC, file)).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  let header = null;
  for await (const line of rl) {
    if (!line) continue;
    const cols = parseLine(line);
    if (!header) { header = cols; continue; }
    const row = {}; header.forEach((h, i) => { row[h] = cols[i]; });
    fn(row);
  }
}

const clean = s => String(s || '').replace(/[|\n\r]/g, ' ').replace(/\s+/g, ' ').trim();

// Quita fórmulas legales largas para tener un nombre corto y un alias.
const LONG = /\b(club atl[eé]tico|club de regatas do|clube de regatas|associazione sportiva|societ[aà] sportiva|sport club|sociedade esportiva|esporte clube|futebol clube|football club|fu[sß]+ballclub|s\.? ?p\.? ?a\.?|s\. a\. f\.|saudi|jimnastik|syndesmos filathlon peiraios)\b/gi;
const shortName = n => clean(n.replace(LONG, ' ')) || n;

(async () => {
  const clubNames = new Map(); // id -> Map(nombre -> veces)
  await eachRow('games.csv.gz', r => {
    for (const [id, name] of [[r.home_club_id, r.home_club_name], [r.away_club_id, r.away_club_name]]) {
      if (!id || !name) continue;
      if (!clubNames.has(id)) clubNames.set(id, new Map());
      const m = clubNames.get(id); m.set(name, (m.get(name) || 0) + 1);
    }
  });

  // Excluye selecciones nacionales: solo cuentan clubes.
  const nationalComps = new Set();
  await eachRow('competitions.csv.gz', r => { if (r.type === 'national_team_competition') nationalComps.add(r.competition_id); });

  const playerClubs = new Map(); // player_id -> Set(club_id)
  const playerApps = new Map();
  const appName = new Map();
  await eachRow('appearances.csv.gz', r => {
    if (!r.player_id || !r.player_club_id || nationalComps.has(r.competition_id)) return;
    if (!playerClubs.has(r.player_id)) playerClubs.set(r.player_id, new Set());
    playerClubs.get(r.player_id).add(r.player_club_id);
    playerApps.set(r.player_id, (playerApps.get(r.player_id) || 0) + 1);
    if (!appName.has(r.player_id)) appName.set(r.player_id, r.player_name);
  });

  const info = new Map();
  await eachRow('players.csv.gz', r => info.set(r.player_id, r));

  const usedClubs = new Set();
  const lines = ['# Generado por scripts/import-transfermarkt.js. No editar a mano.', '# tm_id|Nombre|fama|club_tm_id,club_tm_id'];
  for (const [pid, clubs] of playerClubs) {
    const p = info.get(pid);
    const name = clean(p?.name || appName.get(pid));
    if (!name) continue;
    // Fama = número de partidos oficiales en el dataset (no se usan las valoraciones de mercado de Transfermarkt)
    const fame = playerApps.get(pid) || 0;
    clubs.forEach(c => usedClubs.add(c));
    lines.push(`${pid}|${name}|${fame}|${[...clubs].join(',')}`);
  }
  fs.writeFileSync(path.join(OUT, 'tm_players.txt'), lines.join('\n') + '\n');

  const clines = ['# Generado por scripts/import-transfermarkt.js. No editar a mano.', '# tm_id|Nombre|alias'];
  for (const id of usedClubs) {
    const names = clubNames.get(id);
    if (!names) continue;
    const full = clean([...names].sort((a, b) => b[1] - a[1])[0][0]);
    const short = shortName(full);
    clines.push(`${id}|${short}|${short !== full ? full : ''}`);
  }
  fs.writeFileSync(path.join(OUT, 'tm_clubs.txt'), clines.join('\n') + '\n');
  console.log(`Futbolistas: ${lines.length - 2}, clubes: ${clines.length - 2}`);
})();
