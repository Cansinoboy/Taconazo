// Genera data/wd_players.txt y data/wd_clubs.txt a partir de Wikidata (licencia CC0).
// Uso: node scripts/import-wikidata.js [carpeta de caché]
// La descarga es lenta (unas 900 consultas a query.wikidata.org, ~40 min) y se guarda en la caché:
// si se corta, al volver a lanzarlo continúa donde lo dejó. Borra la caché para bajar datos nuevos.
//
// Criterio: un futbolista vale para un club si Wikidata lo tiene como miembro del equipo (P54) y no
// consta que jugara 0 partidos (calificador P1350). Los filiales, canteras, equipos femeninos y
// selecciones son elementos distintos en Wikidata y se excluyen.
// Fama = número de Wikipedias con artículo del futbolista (sitelinks).
const fs = require('fs');
const path = require('path');

const CACHE = process.argv[2] || path.join(__dirname, '..', 'wikidata-cache');
const OUT = path.join(__dirname, '..', 'data');
const UA = 'TaconazoDataBot/1.0 (juego de preguntas de futbol; importacion de datos)';

// Tipos de club que se descargan y tipos que se descartan
const CLUB_TYPES = ['Q476028', 'Q103229495', 'Q15944511']; // club de fútbol, equipo masculino, equipo de fútbol
const BAD_TYPES = new Set(['Q28140340', 'Q51481377', 'Q2412834', 'Q134468886', 'Q16632355']); // femenino, filial, academia, fútbol sala
const MIN_CLUB_SITELINKS = 3;
// Clubes polideportivos o mal clasificados (Boca Juniors es "club deportivo"): se aceptan si tienen futbolistas
const EXTRA_TYPES = ['Q847017', 'Q13580678', 'Q20639856', 'Q14752149'];
const MIN_EXTRA_PLAYERS = 5;
// Futbolistas con artículo en menos Wikipedias se descartan: casi nadie los conoce y no caben en la memoria del servidor
const MIN_PLAYER_FAME = 3;
const MAX_ALIASES = 8;
// Filiales, canteras y selecciones que Wikidata clasifica como club
const NOT_FIRST_TEAM = /(\s(B|C|D|II|III|2)$)|"[BCD]"|\b(U-?\d{2}|Sub-?\d{2}|Under-?\d{2})\b|\b(juvenil|reserves?|primavera|cantera|youth sector)\b|\b(FC|SC|CF|United|Roar|Glory)\s+Youth\b|^selecci[oó]n\b|\bnational\b.*\bteam\b|f[uú]tbol base|femenil|femenino|feminino|women|ladies/i;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const qid = u => u.slice(u.lastIndexOf('/') + 1);

function parseCsv(text) {
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const [header, ...body] = rows;
  return body.map(r => Object.fromEntries(header.map((h, i) => [h, r[i] || ''])));
}

async function sparql(query) {
  for (let i = 0; i < 8; i++) {
    try {
      const res = await fetch('https://query.wikidata.org/sparql', {
        method: 'POST',
        headers: { 'User-Agent': UA, Accept: 'text/csv', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'query=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(90000),
      });
      const text = await res.text();
      // Una respuesta cortada a medias (tiempo agotado en el servidor) no termina en salto de línea
      if (res.ok && !text.startsWith('<') && text.endsWith('\n') && !text.includes('java.util')) return parseCsv(text);
      if (res.status === 429) { await sleep(1000 * Number(res.headers.get('retry-after') || 30)); continue; }
      console.warn(`  reintento ${i + 1}: HTTP ${res.status}${res.ok ? ' (respuesta incompleta)' : ''}`);
    } catch (e) { console.warn(`  reintento ${i + 1}: ${e.message}`); }
    await sleep(3000 * (i + 1));
  }
  throw new Error('Wikidata no responde');
}

async function cached(file, fn) {
  const f = path.join(CACHE, file);
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  const data = await fn();
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(data));
  fs.renameSync(f + '.tmp', f);
  return data;
}

// Descarga por lotes y guarda cada lote en la caché con la lista de ids que cubre.
// Al relanzar solo se piden los ids que faltan, aunque la lista haya cambiado.
async function fetchMissing(dir, ids, size, parallel, fn) {
  const d = path.join(CACHE, dir);
  fs.mkdirSync(d, { recursive: true });
  const want = new Set(ids);
  const done = new Set();
  const rows = [];
  for (const f of fs.readdirSync(d).filter(f => f.endsWith('.json'))) {
    const b = JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'));
    b.ids.forEach(i => done.add(i));
    rows.push(...b.rows);
  }
  const missing = ids.filter(i => !done.has(i));
  const batches = [];
  for (let i = 0; i < missing.length; i += size) batches.push(missing.slice(i, i + size));
  let next = 0;
  const stamp = Date.now();
  async function worker() {
    while (next < batches.length) {
      const n = next++;
      const b = { ids: batches[n], rows: await fn(batches[n]) };
      const f = path.join(d, `${stamp}-${n}.json`);
      fs.writeFileSync(f + '.tmp', JSON.stringify(b));
      fs.renameSync(f + '.tmp', f);
      rows.push(...b.rows);
      if (n % 25 === 0) console.log(`  ${dir}: ${n}/${batches.length} lotes nuevos`);
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));
  return rows.filter(r => want.has(r[0]));
}

const values = ids => ids.map(i => 'wd:' + i).join(' ');

async function main() {
  console.log('1/4 Clubes');
  // Por tramos de nº de Wikipedias: una consulta grande se corta en el servidor
  const RANGES = [[3, 4], [5, 9], [10, 19], [20, 100000]];
  const clubsRaw = await cached('clubs.json', async () => {
    const clubs = {};
    for (const t of [...CLUB_TYPES, ...EXTRA_TYPES]) for (const [lo, hi] of RANGES) {
      const rows = await sparql(`SELECT ?c ?t2 WHERE { ?c wdt:P31 wd:${t} ; wikibase:sitelinks ?s .
        FILTER(?s >= ${lo} && ?s <= ${hi}) OPTIONAL { ?c wdt:P31 ?t2 } }`);
      for (const r of rows) {
        const types = clubs[qid(r.c)] ||= [];
        if (r.t2 && !types.includes(qid(r.t2))) types.push(qid(r.t2));
      }
    }
    return clubs;
  });
  const okIds = Object.keys(clubsRaw).filter(k => !clubsRaw[k].some(t => BAD_TYPES.has(t))).sort();
  const footballIds = okIds.filter(k => clubsRaw[k].some(t => CLUB_TYPES.includes(t)));
  const extraIds = okIds.filter(k => !clubsRaw[k].some(t => CLUB_TYPES.includes(t)));
  console.log(`  ${footballIds.length} clubes de fútbol y ${extraIds.length} polideportivos por revisar`);

  const memberQuery = (ids, onlyFootballers) => `
    SELECT ?team ?p ?s ?apps ?y1 ?y2 WHERE { VALUES ?team { ${values(ids)} }
      ?p p:P54 ?st . ?st ps:P54 ?team .
      FILTER NOT EXISTS { ?st wikibase:rank wikibase:DeprecatedRank }
      FILTER NOT EXISTS { ?p wdt:P21 wd:Q6581072 }
      ${onlyFootballers ? '?p wdt:P106 wd:Q937857 .' : ''}
      ?p wikibase:sitelinks ?s .
      OPTIONAL { ?st pq:P1350 ?apps }
      OPTIONAL { ?st pq:P580 ?d1 BIND(YEAR(?d1) AS ?y1) }
      OPTIONAL { ?st pq:P582 ?d2 BIND(YEAR(?d2) AS ?y2) } }`;
  const memberRow = r => [qid(r.team), qid(r.p), Number(r.s), r.apps, r.y1, r.y2];

  console.log('2/4 Futbolistas de cada club');
  const memberRows = await fetchMissing('members', footballIds, 30, 3, async ids => (await sparql(memberQuery(ids, false))).map(memberRow));
  // En los polideportivos solo cuentan los futbolistas, y el club solo entra si tiene unos cuantos
  const extraRows = await fetchMissing('members_extra', extraIds, 40, 3, async ids => (await sparql(memberQuery(ids, true))).map(memberRow));
  const extraCount = new Map();
  for (const [team, p] of extraRows) extraCount.set(team, (extraCount.get(team) || new Set()).add(p));
  const extraKept = new Set(extraIds.filter(c => (extraCount.get(c)?.size || 0) >= MIN_EXTRA_PLAYERS));
  memberRows.push(...extraRows.filter(r => extraKept.has(r[0])));
  const clubIds = [...footballIds, ...extraKept];
  console.log(`  + ${extraKept.size} clubes polideportivos con futbolistas`);

  console.log('3/4 Nombres de clubes');
  const clubLabelRows = await fetchMissing('club_labels', clubIds, 300, 1, async ids => (await sparql(`
    SELECT ?c ?kind ?v ?lang WHERE { VALUES ?c { ${values(ids)} }
      { ?c rdfs:label ?v BIND("label" AS ?kind) FILTER(lang(?v) IN ("es","en","mul")) } UNION
      { ?c skos:altLabel ?v BIND("alias" AS ?kind) FILTER(lang(?v) IN ("es","en")) } UNION
      { ?c wdt:P1813 ?v BIND("short" AS ?kind) FILTER(lang(?v) IN ("es","en","mul")) } UNION
      { ?c wdt:P7223 ?v BIND("tm" AS ?kind) }
      BIND(lang(?v) AS ?lang) }`)).map(r => [qid(r.c), r.kind, r.lang, r.v]));

  const players = new Map(); // qid -> { s, clubs:Set }
  for (const [team, p, s, apps] of memberRows) {
    if (/^\d+$/.test(apps || '') && Number(apps) === 0) continue; // consta que no jugó
    const pl = players.get(p) || { s, clubs: new Set() };
    pl.clubs.add(team);
    players.set(p, pl);
  }
  const playerIds = [...players.keys()].sort();
  console.log(`  ${playerIds.length} futbolistas`);

  // País de cada club: para fundir duplicados solo dentro del mismo país
  const countryRows = await fetchMissing('club_country', clubIds, 300, 1, async ids => (await sparql(`
    SELECT ?c ?v WHERE { VALUES ?c { ${values(ids)} } ?c wdt:P17 ?v }`)).map(r => [qid(r.c), qid(r.v)]));
  const clubCountry = new Map();
  for (const [c, v] of countryRows) clubCountry.set(c, (clubCountry.get(c) || new Set()).add(v));

  console.log('4/4 Nombres de futbolistas');
  const playerLabelRows = await fetchMissing('player_labels', playerIds, 400, 2, async ids => (await sparql(`
    SELECT ?p ?kind ?v ?lang WHERE { VALUES ?p { ${values(ids)} }
      { ?p rdfs:label ?v BIND("label" AS ?kind) FILTER(lang(?v) IN ("es","en","mul")) } UNION
      { ?p skos:altLabel ?v BIND("alias" AS ?kind) FILTER(lang(?v) IN ("es","en","mul")) }
      BIND(lang(?v) AS ?lang) }`)).map(r => [qid(r.p), r.kind, r.lang, r.v]));

  const names = rows => {
    const m = new Map();
    for (const [id, kind, lang, v] of rows) {
      const e = m.get(id) || { label: {}, alias: [], tm: '' };
      if (kind === 'label') e.label[lang] = v;
      else if (kind === 'tm') e.tm = v;
      else e.alias.push(v);
      m.set(id, e);
    }
    return m;
  };
  const clean = s => String(s).replace(/[|;,\n]/g, ' ').replace(/\s+/g, ' ').trim();
  // El nombre más corto entre español, multilingüe e inglés: suele ser el de uso común
  // ("Sergio Canales" mejor que "Sergio Canales Madrazo") y esquiva añadidos raros en una sola lengua
  const pickClub = e => clean(e?.label.es || e?.label.mul || e?.label.en || '');
  const pick = e => {
    const opts = ['es', 'mul', 'en'].map(l => clean(e?.label[l] || '')).filter(Boolean);
    return opts.sort((a, b) => a.length - b.length)[0] || '';
  };
  // Sin repetidos ni el mismo nombre con las palabras cambiadas de orden ("Messi Lionel")
  const words = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ');
  const ordered = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(' ');
  const aliasList = (e, name, isPlayer = false) => {
    const seen = new Set([words(name), ordered(name)]);
    // Nombre y primer apellido de los nombres largos: "Sergio Canales Madrazo" → "Sergio Canales"
    const short = !isPlayer ? [] : Object.values(e.label).map(clean).map(n => n.split(' '))
      .filter(w => (w.length === 3 || w.length === 4) && w.every(x => /^\p{Lu}/u.test(x)))
      .map(w => `${w[0]} ${w[w.length - 2]}`);
    return [...Object.values(e.label), ...short, ...e.alias].map(clean)
      .filter(a => a.length >= 3 && a.length <= 40 && !/[()]/.test(a))
      // Con 2 palabras se respeta el orden ("Heung-min Son" y "Son Heung-min" valen las dos)
      .filter(a => { const w = a.split(' ').length <= 2 ? ordered(a) : words(a); if (!w || seen.has(w)) return false; seen.add(w); return true; })
      .slice(0, MAX_ALIASES);
  };

  const clubNames = names(clubLabelRows);
  const usedClubs = new Set();
  const pnames = names(playerLabelRows);
  const plines = ['# Generado por scripts/import-wikidata.js desde Wikidata (CC0). No editar a mano.',
    '# qid|Nombre|fama (nº de Wikipedias)|club,club|alias;alias'];
  // Un filial puede tener nombre propio ("Bilbao Athletic") pero alias "Athletic Bilbao B"
  const RESERVE_ALIAS = /(\s(B|C|II)$)|"[BC]"/;
  const firstTeam = new Set(clubIds.filter(c => {
    const e = clubNames.get(c);
    const name = pickClub(e);
    return name && !NOT_FIRST_TEAM.test(name) && !e.alias.some(a => RESERVE_ALIAS.test(a));
  }));
  const playerByName = new Map(); // nombre -> fama máxima con ese nombre
  const surnameFame = new Map(); // apellido (última palabra del nombre) -> fama máxima
  for (const id of playerIds) {
    const name = pick(pnames.get(id));
    const n = words(name);
    if (!n) continue;
    const fame = players.get(id).s;
    playerByName.set(n, Math.max(playerByName.get(n) || 0, fame));
    const last = ordered(name).split(' ').pop();
    if (last && last.length >= 4) surnameFame.set(last, Math.max(surnameFame.get(last) || 0, fame));
  }
  // Alias que en realidad apuntan a otro futbolista mucho más famoso: "messi" en Carlos Ruiz,
  // "Turkish Messi", o el nombre de otro: se descartan
  const borrowsFame = (alias, ownName, fame) => {
    if ((playerByName.get(words(alias)) || 0) > fame) return true;
    const own = new Set(ordered(ownName).split(' '));
    return ordered(alias).split(' ').some(w => !own.has(w) && (surnameFame.get(w) || 0) >= Math.max(40, 2 * fame));
  };
  const records = [];
  for (const id of playerIds) {
    if (players.get(id).s < MIN_PLAYER_FAME) continue;
    const e = pnames.get(id);
    const name = pick(e);
    if (!name || /^Q\d+$/.test(name)) continue;
    const p = players.get(id);
    const clubs = [...p.clubs].filter(c => firstTeam.has(c));
    if (!clubs.length) continue;
    const aliases = aliasList(e, name, true).filter(a => !borrowsFame(a, name, p.s));
    records.push({ id, name, s: p.s, clubs, aliases });
  }

  // Clubes duplicados con el mismo nombre y casi sin futbolistas (otra ficha del mismo club): se funden en el grande
  const clubSize = new Map();
  for (const r of records) for (const c of r.clubs) clubSize.set(c, (clubSize.get(c) || 0) + 1);
  const CLUB_WORDS = new Set(['fc', 'cf', 'ac', 'sc', 'cd', 'afc', 'club', 'clube', 'futbol', 'football', 'futebol', 'de', 'del', 'da', 'do', 'the', 'sad', 'calcio']);
  const clubKey = n => ordered(n).split(' ').filter(w => !CLUB_WORDS.has(w)).join(' ');
  const bigByKey = new Map(); // país + nombre sin "FC", "Club"... -> club con más futbolistas
  const keysOf = c => {
    const names = Object.values(clubNames.get(c).label).map(clubKey).filter(Boolean);
    return [...(clubCountry.get(c) || [])].flatMap(country => names.map(n => country + ':' + n));
  };
  for (const c of clubSize.keys()) for (const k of keysOf(c)) {
    const cur = bigByKey.get(k);
    if (!cur || clubSize.get(c) > clubSize.get(cur)) bigByKey.set(k, c);
  }
  const mergeInto = new Map();
  for (const c of clubSize.keys()) {
    if (clubSize.get(c) > 20) continue;
    const big = keysOf(c).map(k => bigByKey.get(k)).find(b => b && b !== c && clubSize.get(c) * 10 <= clubSize.get(b));
    if (big) mergeInto.set(c, big);
  }
  for (const r of records) r.clubs = [...new Set(r.clubs.map(c => mergeInto.get(c) || c))];
  console.log(`  ${mergeInto.size} clubes duplicados fundidos`);
  if (process.env.SHOW_MERGES) for (const [a, b] of mergeInto) console.log(`    ${pickClub(clubNames.get(a))} (${clubSize.get(a)}) → ${pickClub(clubNames.get(b))} (${clubSize.get(b)})`);

  for (const r of records) {
    r.clubs.forEach(c => usedClubs.add(c));
    plines.push(`${r.id}|${r.name}|${r.s}|${r.clubs.join(',')}|${r.aliases.join(';')}`);
  }
  const clines = ['# Generado por scripts/import-wikidata.js desde Wikidata (CC0). No editar a mano.',
    '# qid|Nombre|alias;alias'];
  clubSize.clear();
  for (const r of records) for (const c of r.clubs) clubSize.set(c, (clubSize.get(c) || 0) + 1);
  // Para cada nombre o alias, el club con más futbolistas que lo usa
  const clubByName = new Map();
  for (const id of usedClubs) {
    const e = clubNames.get(id);
    for (const n of [...Object.values(e.label), ...e.alias]) {
      const w = words(n); const cur = clubByName.get(w);
      if (!cur || clubSize.get(id) > clubSize.get(cur)) clubByName.set(w, id);
    }
  }
  // Palabras que aparecen en muchos nombres de club ("Athletic", "United", "Real"): no valen solas como alias
  const tokenClubs = new Map();
  for (const id of usedClubs) for (const t of new Set(ordered(pickClub(clubNames.get(id))).split(' '))) tokenClubs.set(t, (tokenClubs.get(t) || 0) + 1);
  const generic = a => { const w = ordered(a).split(' '); return w.length === 1 && (tokenClubs.get(w[0]) || 0) >= 5; };
  // "Luton Town Football Club" → "Luton Town" (el nombre largo queda como alias)
  const LONG_SUFFIX = /\s+(Association Football Club|Football Club|A\.?F\.?C\.?|F\.?C\.?)$/;
  for (const id of clubIds) {
    if (!usedClubs.has(id)) continue;
    const e = clubNames.get(id);
    const name = pickClub(e);
    // Un alias que es el nombre de otro club se descarta (había "Real Madrid" como alias de Barracas Central)
    const aliases = aliasList(e, name).filter(a => clubByName.get(words(a)) === id && !generic(a));
    // Si su nombre es el de un club más grande (Manchester 62 se llamó "Manchester United F.C."), usa su alias
    let shown = name;
    if (clubByName.get(words(name)) !== id && aliases.length) shown = aliases.shift();
    const short = shown.replace(LONG_SUFFIX, '');
    if (short !== shown && short.length >= 4 && !generic(short)) { aliases.unshift(shown); shown = short; }
    const shownKey = ordered(shown);
    const finalAliases = aliases.filter(a => ordered(a) !== shownKey);
    clines.push(`${id}|${shown}|${finalAliases.join(';')}`);
    continue;
    clines.push(`${id}|${shown}|${aliases.join(';')}`);
  }
  // Correspondencia con los id antiguos de la lista curada (columna 4 de clubs.txt)
  const tmMap = {};
  for (const [id, e] of clubNames) if (e.tm && usedClubs.has(id)) (tmMap[e.tm] ||= []).push(id);
  fs.writeFileSync(path.join(CACHE, 'tm_to_qid.json'), JSON.stringify(tmMap));

  fs.writeFileSync(path.join(OUT, 'wd_players.txt'), plines.join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'wd_clubs.txt'), clines.join('\n') + '\n');
  console.log(`Hecho: ${plines.length - 2} futbolistas, ${clines.length - 2} clubes.`);
}

main().catch(e => { console.error(e); process.exit(1); });
