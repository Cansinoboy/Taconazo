// Lógica de una sala de Taconazo. No sabe nada de sockets: recibe acciones y emite eventos.
const TURN_MS = Number(process.env.TURN_MS || 10000);
const GRACE_MS = 400; // margen por latencia de red
const COUNTDOWN_MS = Number(process.env.COUNTDOWN_MS ?? 3000); // cuenta atrás antes del primer turno

const { normalize } = require('./data');

class Room {
  constructor({ code, isPublic, maxPlayers, db, onChange }) {
    this.code = code;
    this.isPublic = isPublic;
    this.maxPlayers = maxPlayers;
    this.db = db;
    this.onChange = onChange; // (room, event) => void
    this.players = []; // {id, name, alive, connected}
    this.hostId = null;
    this.state = 'lobby'; // lobby | playing | ended
    this.game = null;
    this.timer = null;
    this.winnerId = null;
  }

  addPlayer(id, name, token, avatar) {
    if (this.state !== 'lobby') return 'La partida ya ha empezado';
    if (this.players.length >= this.maxPlayers) return 'La sala está llena';
    const clean = String(name || '').trim().slice(0, 16) || 'Jugador';
    if (this.players.some(p => p.name.toLowerCase() === clean.toLowerCase())) return 'Ese nombre ya está en la sala';
    const av = /^[a-z]{2,12}$/.test(String(avatar || '')) ? avatar : ''; // id de avatar dibujado (lo pinta el navegador)
    this.players.push({ id, name: clean, avatar: av, alive: true, bot: false, token, connected: true });
    if (!this.hostId) this.hostId = id;
    this.emit({ type: 'join', name: clean });
    return null;
  }

  // Bots para el modo práctica. level: 'facil' | 'normal' | 'dificil'
  addBot(level = 'normal') {
    const n = this.players.filter(p => p.bot).length + 1;
    this.players.push({ id: `bot-${n}`, name: `🤖 Bot ${n}`, alive: true, bot: true, level, connected: true });
  }

  humans() { return this.players.filter(p => !p.bot); }

  removePlayer(id, reason = 'se ha desconectado') {
    const p = this.player(id);
    if (!p) return;
    if (this.state === 'playing' && p.alive) {
      this.eliminate(id, reason);
    }
    this.players = this.players.filter(x => x.id !== id);
    if (this.hostId === id) this.hostId = this.players[0]?.id || null;
    if (this.state !== 'playing') this.emit({ type: 'leave', name: p.name });
  }

  player(id) { return this.players.find(p => p.id === id); }
  alive() { return this.players.filter(p => p.alive); }

  start(byId) {
    if (byId !== this.hostId) return 'Solo el creador puede empezar';
    if (this.state === 'playing') return 'Ya está en marcha';
    if (this.players.length < 2) return 'Hacen falta al menos 2 jugadores';
    this.players.forEach(p => { p.alive = true; });
    // Orden de turnos aleatorio (Fisher-Yates)
    for (let i = this.players.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.players[i], this.players[j]] = [this.players[j], this.players[i]];
    }
    this.state = 'playing';
    this.winnerId = null;
    this.game = {
      expect: 'player',   // qué toca decir: 'player' (futbolista) o 'club'
      anchor: null,       // última respuesta válida {type, id, name}
      usedPlayers: new Set(),
      prevClub: null,     // club que llevó al futbolista actual: el siguiente club tiene que ser otro
      chain: [],          // historial de la cadena actual y anteriores
      turnId: null,
      deadline: 0,
      startsAt: Date.now() + COUNTDOWN_MS,
    };
    clearTimeout(this.timer);
    this.emit({ type: 'start' });
    this.timer = setTimeout(() => {
      if (this.state !== 'playing') return;
      const first = this.alive()[0];
      if (first) this.beginTurn(first.id);
    }, COUNTDOWN_MS);
    return null;
  }

  beginTurn(id) {
    clearTimeout(this.timer);
    this.game.turnId = id;
    this.game.deadline = Date.now() + TURN_MS;
    this.timer = setTimeout(() => this.eliminate(id, 'se le ha acabado el tiempo'), TURN_MS + GRACE_MS);
    this.emit({ type: 'turn' });
    const p = this.player(id);
    if (p && p.bot) this.scheduleBot(p);
  }

  scheduleBot(bot) {
    const BOT = { facil: { fail: 0.3, pool: 15 }, normal: { fail: 0.15, pool: 40 }, dificil: { fail: 0.05, pool: 120 } }[bot.level] || { fail: 0.15, pool: 40 };
    const delay = Math.min(TURN_MS - 1000, 1500 + Math.random() * 4000);
    clearTimeout(this.botTimer);
    this.botTimer = setTimeout(() => {
      if (this.state !== 'playing' || this.game.turnId !== bot.id) return;
      if (Math.random() < BOT.fail) return; // se queda en blanco: le eliminará el tiempo
      const pick = this.botChoice(BOT.pool);
      if (pick) this.botAnswer(bot, pick);
    }, delay);
  }

  // Club que no se puede decir ahora: el que llevó al futbolista actual, salvo que sea su único club
  // (decisión de Jordi, 10-dic: si solo jugó en ese club, se puede repetir)
  blockedClub() {
    const g = this.game;
    if (!g.prevClub || g.expect !== 'club' || !g.anchor) return null;
    const own = this.db.players.get(g.anchor.id).clubs;
    return [...own].some(c => c !== g.prevClub.id) ? g.prevClub.id : null;
  }

  // Elige una respuesta válida entre las más conocidas, o null si no sabe ninguna
  botChoice(pool) {
    const g = this.game;
    const { players, clubs, clubPlayers } = this.db;
    let options;
    if (g.expect === 'club') {
      const blocked = this.blockedClub();
      options = [...players.get(g.anchor.id).clubs].filter(c => c !== blocked).map(c => clubs.get(c));
    } else if (g.anchor) {
      options = [...clubPlayers.get(g.anchor.id)].filter(id => !g.usedPlayers.has(id)).map(id => players.get(id));
    } else {
      options = (this.db.famous || []).filter(p => !g.usedPlayers.has(p.id));
    }
    if (!options.length) return null;
    options.sort((a, b) => b.fame - a.fame);
    // Con la base de datos de Wikidata hay miles de desconocidos: el bot solo dice futbolistas con
    // artículo en bastantes Wikipedias y clubes entre los más grandes del futbolista
    let top;
    if (g.expect === 'club') top = options.slice(0, Math.max(1, Math.round(pool / 15)));
    else {
      const minFame = pool >= 120 ? 10 : pool >= 40 ? 25 : 50;
      top = options.slice(0, pool).filter(p => p.fame >= minFame);
      if (!top.length) top = options.slice(0, 2);
    }
    return top[Math.floor(Math.random() * top.length)];
  }

  botAnswer(bot, pick) {
    const g = this.game;
    if (g.expect === 'club') this.succeed(bot, { type: 'club', id: pick.id, name: pick.name }, 'player');
    else { g.usedPlayers.add(pick.id); this.succeed(bot, { type: 'player', id: pick.id, name: pick.name }, 'club'); }
  }

  nextAliveAfter(id) {
    const n = this.players.length;
    const idx = this.players.findIndex(p => p.id === id);
    for (let k = 1; k <= n; k++) {
      const p = this.players[(idx + k) % n];
      if (p.alive) return p.id;
    }
    return null;
  }

  // Devuelve {ok, message} para el jugador que responde. Puede eliminarle.
  answer(id, text) {
    const g = this.game;
    if (this.state !== 'playing' || g.turnId !== id) return { ok: false, message: 'No es tu turno' };
    if (Date.now() > g.deadline + GRACE_MS) return { ok: false, message: 'Tiempo agotado' };
    const me = this.player(id);
    if (g.expect === 'player') return this.answerPlayer(me, text);
    return this.answerClub(me, text);
  }

  answerPlayer(me, text) {
    const g = this.game;
    let candidates = this.db.findPlayers(text);
    if (!candidates.length) return { ok: false, retry: true, message: `No reconozco a "${text}". Prueba con otro nombre o escríbelo completo.` };
    // Si el nombre escrito es exactamente el de un futbolista famoso, es ese y no otro con un alias parecido
    // (p. ej. "Ronaldinho" no puede valer como Ronaldo Nazário, al que de joven también llamaban así)
    const q = normalize(text);
    const exact = candidates.filter(c => c.fame >= 1e9 && normalize(c.name) === q);
    if (exact.length) candidates = exact;
    let pick = candidates.find(c => !g.usedPlayers.has(c.id) && (!g.anchor || c.clubs.has(g.anchor.id)))
      || candidates.find(c => !g.anchor || c.clubs.has(g.anchor.id))
      || candidates[0];
    if (g.anchor && !pick.clubs.has(g.anchor.id)) {
      return this.fail(me, text, `${pick.name} no ha jugado en ${g.anchor.name}`);
    }
    if (g.usedPlayers.has(pick.id)) return this.fail(me, text, `${pick.name} ya se ha dicho en esta partida`);
    g.usedPlayers.add(pick.id);
    return this.succeed(me, { type: 'player', id: pick.id, name: pick.name }, 'club');
  }

  answerClub(me, text) {
    const g = this.game;
    const candidates = this.db.findClubs(text);
    if (!candidates.length) return { ok: false, retry: true, message: `No reconozco el club "${text}". Prueba con otro nombre.` };
    // Los clubes se pueden repetir en la partida, pero no el club que acaba de llevar a este futbolista
    const fits = c => this.db.playedFor(g.anchor.id, c.id);
    const blocked = this.blockedClub();
    const isPrev = c => c.id === blocked;
    const pick = candidates.find(c => fits(c) && !isPrev(c)) || candidates.find(fits) || candidates[0];
    if (!fits(pick)) return this.fail(me, text, `${g.anchor.name} no ha jugado en ${pick.name}`);
    if (isPrev(pick)) return this.fail(me, text, `${pick.name} acaba de decirse: tenía que ser otro club de ${g.anchor.name}`);
    return this.succeed(me, { type: 'club', id: pick.id, name: pick.name }, 'player');
  }

  succeed(me, item, nextExpect) {
    const g = this.game;
    if (item.type === 'player') g.prevClub = g.anchor; // null si empieza cadena
    g.anchor = item;
    g.expect = nextExpect;
    g.chain.push({ by: me.name, ...item, ok: true });
    // Si el futbolista solo ha jugado en el club del que viene, no hay otro club posible:
    // el club se repite solo y el siguiente tiene que decir otro futbolista de ese club (Jordi, 10-dic)
    if (item.type === 'player' && g.prevClub) {
      const own = this.db.players.get(item.id).clubs;
      if (own.size === 1 && own.has(g.prevClub.id)) {
        const club = g.prevClub;
        g.chain.push({ by: 'Automático', type: 'club', id: club.id, name: club.name, ok: true, auto: true });
        g.anchor = club;
        g.expect = 'player';
        g.prevClub = null;
      }
    }
    this.beginTurn(this.nextAliveAfter(me.id));
    return { ok: true };
  }

  fail(me, text, reason) {
    this.game.chain.push({ by: me.name, type: this.game.expect, name: text, ok: false, reason });
    this.eliminate(me.id, reason);
    return { ok: false, message: reason };
  }

  eliminate(id, reason) {
    if (this.state !== 'playing') return;
    const p = this.player(id);
    if (!p || !p.alive) return;
    const wasTurn = this.game.turnId === id;
    const next = this.nextAliveAfter(id);
    p.alive = false;
    this.emit({ type: 'eliminated', name: p.name, reason });
    const alive = this.alive();
    if (alive.length <= 1) return this.finish(alive[0]);
    if (wasTurn) {
      // Regla de Jordi: tras una eliminación la cadena sigue y al siguiente le toca lo mismo.
      // Solo se reinicia si ya no queda ninguna respuesta posible.
      if (this.game.anchor && !this.hasAnswers()) {
        this.game.anchor = null;
        this.game.prevClub = null;
        this.game.expect = 'player';
        this.game.chain.push({ reset: true });
      }
      this.beginTurn(next);
    }
  }

  // ¿Queda alguna respuesta válida para lo que se pide ahora?
  hasAnswers() {
    const g = this.game;
    if (!g.anchor) return true;
    if (g.expect === 'club') { const blocked = this.blockedClub(); return [...this.db.players.get(g.anchor.id).clubs].some(c => c !== blocked); }
    return [...this.db.clubPlayers.get(g.anchor.id)].some(id => !g.usedPlayers.has(id));
  }

  finish(winner) {
    clearTimeout(this.timer);
    clearTimeout(this.botTimer);
    this.state = 'ended';
    this.winnerId = winner ? winner.id : null;
    if (this.game) this.game.turnId = null;
    this.emit({ type: 'end', name: winner?.name });
  }

  backToLobby(byId) {
    if (byId !== this.hostId || this.state !== 'ended') return 'Solo el creador puede reiniciar';
    this.state = 'lobby';
    this.game = null;
    this.players.forEach(p => { p.alive = true; });
    this.emit({ type: 'lobby' });
    return null;
  }

  destroy() { clearTimeout(this.timer); clearTimeout(this.botTimer); }

  emit(event) { this.onChange(this, event); }

  // Estado público que se envía a todos los clientes
  view() {
    const g = this.game;
    return {
      code: this.code,
      isPublic: this.isPublic,
      maxPlayers: this.maxPlayers,
      state: this.state,
      hostId: this.hostId,
      winnerId: this.winnerId,
      turnMs: TURN_MS,
      practice: !!this.practice,
      players: this.players.map(p => ({ id: p.id, name: p.name, avatar: p.avatar || '', alive: p.alive, bot: p.bot, connected: p.connected !== false })),
      game: g && {
        expect: g.expect,
        anchor: g.anchor,
        turnId: g.turnId,
        remainingMs: Math.max(0, g.deadline - Date.now()),
        countdownMs: Math.max(0, g.startsAt - Date.now()),
        chain: g.chain.slice(-40),
        usedCount: g.usedPlayers.size,
      },
    };
  }
}

module.exports = { Room, TURN_MS };
