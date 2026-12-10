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
app.use(express.static(path.join(__dirname, 'public')));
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
    .map(r => ({ code: r.code, players: r.players.length, maxPlayers: r.maxPlayers, host: r.player(r.hostId)?.name }));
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

  function removeNow(r, id) {
    r.removePlayer(id);
    if (r.humans().length === 0) { r.destroy(); rooms.delete(r.code); broadcastPublicList(); }
    else broadcast(r, { type: 'update' });
  }

  // Salir a propósito: fuera de la sala al momento
  function leave() {
    if (!room) return;
    const r = room, id = myId;
    room = null; myId = null;
    socket.leave(r.code);
    removeNow(r, id);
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

  function enter(r, name, cb, extra = {}) {
    const id = newId(), token = newToken();
    socket.join(r.code); // antes de entrar, para recibir el primer estado de la sala
    const err = r.addPlayer(id, name, token);
    if (err) { socket.leave(r.code); return cb({ error: err }), false; }
    bind(r, id);
    cb({ code: r.code, you: id, token, ...extra });
    return true;
  }

  socket.on('create', ({ name, isPublic, maxPlayers } = {}, cb = () => {}) => {
    leave();
    const code = newCode();
    const r = new Room({ code, isPublic: !!isPublic, maxPlayers: Math.min(10, Math.max(2, Number(maxPlayers) || 6)), db, onChange: broadcast });
    rooms.set(code, r);
    if (!enter(r, name, cb)) rooms.delete(code);
  });

  // Modo práctica: sala privada con bots que empieza al momento
  socket.on('practice', ({ name, bots, level } = {}, cb = () => {}) => {
    leave();
    const code = newCode();
    const count = Math.min(5, Math.max(1, Number(bots) || 3));
    const r = new Room({ code, isPublic: false, maxPlayers: count + 1, db, onChange: broadcast });
    r.practice = true;
    rooms.set(code, r);
    if (!enter(r, name, cb, { practice: true })) return rooms.delete(code);
    for (let i = 0; i < count; i++) r.addBot(level);
    r.start(myId);
  });

  socket.on('join', ({ name, code } = {}, cb = () => {}) => {
    const r = rooms.get(String(code || '').trim().toUpperCase());
    if (!r) return cb({ error: 'No existe ninguna sala con ese código' });
    if (room === r) return cb({ code: r.code, you: myId });
    leave();
    enter(r, name, cb);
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
    cb(db.suggest(g.expect, String(q || '').slice(0, 40), 4));
  });
  socket.on('leave', leave);
  socket.on('disconnect', drop);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Taconazo en http://localhost:${PORT}`));
module.exports = { server };
