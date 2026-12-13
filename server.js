const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { Room } = require('./game');
const db = require('./data').load();

if (db.errors.length) console.warn('Avisos en los datos:\n' + db.errors.join('\n'));

const app = express();
const server = http.createServer(app);
const io = new Server(server);
// --- SEO ---
// SITE_URL: dirección definitiva (p. ej. https://taconazo.app). INDEXAR=1 deja que Google la indexe.
// Sin INDEXAR=1 (beta, local) se envía "noindex" para que Google no guarde la dirección provisional.
const fs = require('fs');
const INDEXAR = process.env.INDEXAR === '1';
const indexTpl = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
const siteUrl = req => (process.env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
app.set('trust proxy', 1); // Render va detrás de un proxy: así req.protocol es https
app.use((_req, res, next) => { if (!INDEXAR) res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });
app.get(['/', '/index.html'], (req, res) => {
  res.type('html').set('Cache-Control', 'no-cache').send(indexTpl.replaceAll('__SITE__', siteUrl(req)));
});
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(INDEXAR
    ? `User-agent: *\nAllow: /\nDisallow: /health\n\nSitemap: ${siteUrl(req)}/sitemap.xml\n`
    : 'User-agent: *\nAllow: /\n'); // en beta no bloqueamos: Google tiene que poder leer el noindex
});
app.get('/sitemap.xml', (req, res) => {
  const pages = ['/']; // aquí se añadirán las páginas de contenido (cómo se juega, etc.)
  res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + pages.map(p => `  <url><loc>${siteUrl(req)}${p}</loc></url>`).join('\n') + '\n</urlset>\n');
});
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

const rooms = new Map();
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I para que no se confundan

function newCode() {
  let code;
  do code = Array.from({ length: 5 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
  while (rooms.has(code));
  return code;
}

function broadcast(room, event) {
  io.to(room.code).emit('room', { room: room.view(), event });
  if (event.type === 'join' || event.type === 'leave' || event.type === 'start' || event.type === 'lobby') broadcastPublicList();
}

function publicList() {
  return [...rooms.values()]
    .filter(r => r.isPublic && r.state === 'lobby' && r.players.length < r.maxPlayers)
    .map(r => ({ code: r.code, players: r.players.length, maxPlayers: r.maxPlayers, host: r.player(r.hostId)?.name, hostAvatar: r.player(r.hostId)?.avatar || '' }));
}
function broadcastPublicList() { io.to('lobby-list').emit('publicRooms', publicList()); }

const crypto = require('crypto');
const RECONNECT_MS = Number(process.env.RECONNECT_MS || 30000); // margen para volver tras recargar o perder la conexión
const newId = () => 'p_' + crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(16).toString('hex');

io.on('connection', socket => {
  let room = null;
  let myId = null;

  socket.join('lobby-list');
  socket.emit('publicRooms', publicList());

  function bind(r, id) {
    room = r; myId = id;
    socket.join(r.code);
    const p = r.player(id);
    if (p) { p.connected = true; clearTimeout(p.dropTimer); }
  }

  function removeNow(r, id, reason) {
    r.removePlayer(id, reason);
    if (r.humans().length === 0) { r.destroy(); rooms.delete(r.code); broadcastPublicList(); }
    else broadcast(r, { type: 'update' });
  }

  // Salir a propósito: fuera de la sala al momento
  function leave() {
    if (!room) return;
    const r = room, id = myId;
    room = null; myId = null;
    socket.leave(r.code);
    removeNow(r, id, 'ha abandonado la partida');
  }

  // Desconexión (recarga, móvil bloqueado, red): se le guarda el sitio un rato
  function drop() {
    if (!room) return;
    const r = room, id = myId;
    room = null; myId = null;
    const p = r.player(id);
    if (!p) return;
    p.connected = false;
    broadcast(r, { type: 'update' });
    p.dropTimer = setTimeout(() => { if (!p.connected && r.player(id)) removeNow(r, id); }, RECONNECT_MS);
  }

  function enter(r, name, cb, extra = {}, avatar = '') {
    const id = newId(), token = newToken();
    socket.join(r.code); // antes de entrar, para recibir el primer estado de la sala
    const err = r.addPlayer(id, name, token, avatar);
    if (err) { socket.leave(r.code); return cb({ error: err }), false; }
    bind(r, id);
    cb({ code: r.code, you: id, token, ...extra });
    return true;
  }

  socket.on('create', ({ name, isPublic, maxPlayers, avatar } = {}, cb = () => {}) => {
    leave();
    const code = newCode();
    const r = new Room({ code, isPublic: !!isPublic, maxPlayers: Math.min(10, Math.max(2, Number(maxPlayers) || 6)), db, onChange: broadcast });
    rooms.set(code, r);
    if (!enter(r, name, cb, {}, avatar)) rooms.delete(code);
  });

  // Modo práctica: sala privada con bots que empieza al momento
  socket.on('practice', ({ name, bots, level, avatar } = {}, cb = () => {}) => {
    leave();
    const code = newCode();
    const count = Math.min(5, Math.max(1, Number(bots) || 3));
    const r = new Room({ code, isPublic: false, maxPlayers: count + 1, db, onChange: broadcast });
    r.practice = true;
    rooms.set(code, r);
    if (!enter(r, name, cb, { practice: true }, avatar)) return rooms.delete(code);
    for (let i = 0; i < count; i++) r.addBot(level);
    r.start(myId);
  });

  socket.on('join', ({ name, code, avatar } = {}, cb = () => {}) => {
    const r = rooms.get(String(code || '').trim().toUpperCase());
    if (!r) return cb({ error: 'No existe ninguna sala con ese código' });
    if (room === r) return cb({ code: r.code, you: myId });
    leave();
    enter(r, name, cb, {}, avatar);
  });

  // Volver a la misma sala tras recargar o reconectar
  socket.on('resume', ({ code, token } = {}, cb = () => {}) => {
    const r = rooms.get(String(code || '').toUpperCase());
    const p = r && token && r.players.find(x => x.token === token);
    if (!p) return cb({ error: 'La partida ya no existe' });
    if (room && room !== r) leave();
    bind(r, p.id);
    cb({ code: r.code, you: p.id, practice: !!r.practice });
    broadcast(r, { type: 'update' });
  });

  socket.on('start', (_d, cb = () => {}) => { cb({ error: room ? room.start(myId) : 'Sin sala' }); });
  socket.on('again', (_d, cb = () => {}) => { cb({ error: room ? room.backToLobby(myId) : 'Sin sala' }); });
  socket.on('answer', ({ text } = {}, cb = () => {}) => {
    if (!room) return cb({ ok: false, message: 'Sin sala' });
    cb(room.answer(myId, String(text || '').slice(0, 60)));
  });
  // Sugerencias de nombres mientras escribes (solo en tu turno)
  socket.on('suggest', ({ q } = {}, cb = () => {}) => {
    const g = room && room.game;
    if (!g || room.state !== 'playing' || g.turnId !== myId) return cb([]);
    // Sin sugerencias para el primer futbolista de la cadena: tiene que salir de tu cabeza (Jordi, 13-dic)
    if (!g.anchor) return cb([]);
    cb(db.suggest(g.expect, String(q || '').slice(0, 40), 4));
  });
  socket.on('leave', leave);
  socket.on('disconnect', drop);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Taconazo en http://localhost:${PORT}`));
module.exports = { server };
