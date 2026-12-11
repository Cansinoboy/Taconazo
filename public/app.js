const socket = io();
const $ = id => document.getElementById(id);
let me = null;      // mi id de socket en la sala
let room = null;    // último estado recibido
let tick = null;

const nameInput = $('name');
nameInput.value = localStorage.getItem('fr-name') || '';

// Avatares dibujados (los símbolos #av-* están en index.html). El servidor solo guarda el id.
const AVATARS = [
  ['balon', 'Balón', '#D4FF3A'], ['bota', 'Bota', '#7FD6FF'], ['guantes', 'Guantes', '#FFB37A'], ['silbato', 'Silbato', '#C9A7FF'],
  ['trofeo', 'Trofeo', '#FFE07A'], ['corona', 'Corona', '#FF9EC7'], ['estrella', 'Estrella', '#9EF0D2'], ['rayo', 'Rayo', '#FFE07A'],
  ['fuego', 'Fuego', '#FFA3A3'], ['escudo', 'Escudo', '#A7C4FF'], ['camiseta', 'Camiseta', '#B8F5A0'], ['porteria', 'Portería', '#7FD6FF'],
  ['tarjetas', 'Tarjetas', '#FFB37A'], ['banderin', 'Banderín', '#D4FF3A'], ['medalla', 'Medalla', '#C9A7FF'], ['cohete', 'Cohete', '#9EF0D2'],
].map(([id, name, c]) => ({ id, name, c }));
const AV_BY_ID = Object.fromEntries(AVATARS.map(a => [a.id, a]));
let myAvatar = localStorage.getItem('fr-avatar');
if (!AV_BY_ID[myAvatar]) { myAvatar = AVATARS[Math.floor(Math.random() * AVATARS.length)].id; localStorage.setItem('fr-avatar', myAvatar); }
function avSvg(id) { return `<svg aria-hidden="true"><use href="#av-${id}"/></svg>`; }
function renderAvatarPicker() {
  const a = AV_BY_ID[myAvatar];
  $('avatarBtn').innerHTML = `<span class="av" style="--c:${a.c}">${avSvg(a.id)}</span>`;
  $('avatarBtn').title = 'Avatar: ' + a.name;
  $('avatarPick').innerHTML = AVATARS.map(x =>
    `<button type="button" role="radio" aria-checked="${x.id === myAvatar}" aria-label="${x.name}" title="${x.name}" data-av="${x.id}" class="${x.id === myAvatar ? 'on' : ''}"><span class="av" style="--c:${x.c}">${avSvg(x.id)}</span></button>`).join('');
}
function toggleAvatarPicker(open) {
  const box = $('avatarPick');
  const on = open ?? box.classList.contains('hidden');
  box.classList.toggle('hidden', !on);
  $('avatarBtn').setAttribute('aria-expanded', String(on));
}
$('avatarBtn').onclick = () => toggleAvatarPicker();
$('avatarPick').onclick = e => {
  const b = e.target.closest('[data-av]'); if (!b) return;
  myAvatar = b.dataset.av; localStorage.setItem('fr-avatar', myAvatar);
  renderAvatarPicker(); toggleAvatarPicker(false);
  const btn = $('avatarBtn'); btn.classList.remove('bump'); void btn.offsetWidth; btn.classList.add('bump');
};
renderAvatarPicker();
const params = new URLSearchParams(location.search);
if (params.get('sala')) $('code').value = params.get('sala').toUpperCase();

function show(screen) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== screen);
}
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 3500);
}
function getName() {
  const n = nameInput.value.trim();
  if (!n) { toast('Escribe tu nombre primero'); nameInput.focus(); return null; }
  localStorage.setItem('fr-name', n); return n;
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
// Sesión guardada en esta pestaña para volver a la partida si se recarga o se corta la conexión
const SESSION_KEY = 'fr-session';
function saveSession(code, token) { sessionStorage.setItem(SESSION_KEY, JSON.stringify({ code, token })); }
function loadSession() { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; } }
function clearSession() { sessionStorage.removeItem(SESSION_KEY); }

function onJoined(res) {
  if (res.error) return toast(res.error);
  me = res.you;
  seenPlayers = new Set();
  if (res.token) saveSession(res.code, res.token);
  if (!res.practice) history.replaceState(null, '', '?sala=' + res.code);
  render();
}

socket.on('connect', () => {
  const s = loadSession();
  if (!s) return;
  socket.emit('resume', s, res => {
    if (res.error) { clearSession(); room = null; me = null; show('home'); return; }
    me = res.you;
    render();
  });
});

$('createBtn').onclick = () => {
  const name = getName(); if (!name) return;
  const isPublic = document.querySelector('input[name=vis]:checked').value === 'public';
  socket.emit('create', { name, isPublic, maxPlayers: $('max').value, avatar: myAvatar }, onJoined);
};
$('practiceBtn').onclick = () => {
  const name = getName(); if (!name) return;
  socket.emit('practice', { name, bots: $('bots').value, level: $('level').value, avatar: myAvatar }, onJoined);
};
$('joinBtn').onclick = () => {
  const name = getName(); if (!name) return;
  socket.emit('join', { name, code: $('code').value, avatar: myAvatar }, onJoined);
};
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });
$('startBtn').onclick = () => socket.emit('start', null, r => r.error && toast(r.error));
$('againBtn').onclick = () => socket.emit('again', null, r => {
  if (r.error) return toast(r.error);
  if (room && room.practice) socket.emit('start', null, r2 => r2.error && toast(r2.error));
});
function exit() { socket.emit('leave'); clearSession(); room = null; me = null; history.replaceState(null, '', location.pathname); show('home'); }
$('leaveBtn').onclick = exit; $('exitBtn').onclick = exit;
// Salir de la partida: si sigues vivo, pide un segundo toque porque quedas eliminado
let quitArmed = null;
$('quitBtn').onclick = () => {
  const alive = room?.state === 'playing' && room.players.find(p => p.id === me)?.alive;
  if (!alive || quitArmed) { clearTimeout(quitArmed); quitArmed = null; resetQuit(); return exit(); }
  $('quitBtn').classList.add('armed');
  $('quitBtn').querySelector('span').textContent = '¿Seguro? Quedarás eliminado';
  quitArmed = setTimeout(() => { quitArmed = null; resetQuit(); }, 3000);
};
function resetQuit() { $('quitBtn').classList.remove('armed'); $('quitBtn').querySelector('span').textContent = 'Salir'; }
$('copyBtn').onclick = async () => {
  const url = location.origin + location.pathname + '?sala=' + room.code;
  try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch { toast(url); }
};

// Sugerencias mientras escribes: al tocar una, se envía al momento
let suggestTimer = null, suggestSeq = 0;
function clearSuggest() { clearTimeout(suggestTimer); suggestSeq++; $('suggest').innerHTML = ''; $('suggest').classList.add('hidden'); }
$('answer').addEventListener('input', () => {
  clearTimeout(suggestTimer);
  const q = $('answer').value.trim();
  if (q.length < 2) return clearSuggest();
  suggestTimer = setTimeout(() => {
    const seq = ++suggestSeq;
    socket.emit('suggest', { q }, names => {
      if (seq !== suggestSeq) return; // llegó tarde: ya se escribió otra cosa
      const box = $('suggest');
      box.innerHTML = '';
      for (const n of names || []) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = n; b.setAttribute('role', 'option');
        b.addEventListener('pointerdown', ev => ev.preventDefault()); // no cierra el teclado antes del clic
        b.onclick = () => { $('answer').value = n; clearSuggest(); $('answerForm').requestSubmit(); };
        box.appendChild(b);
      }
      box.classList.toggle('hidden', !box.children.length);
    });
  }, 120);
});

// Móvil con el teclado abierto: modo compacto para que se vean la pregunta, las sugerencias y la caja.
// Solo cuando el teclado de verdad ocupa pantalla (la parte visible encoge), no por tener el foco.
const narrow = matchMedia('(max-width: 899px)');
const vvH = () => (window.visualViewport ? visualViewport.height : window.innerHeight);
const fullH = {}; // alto máximo visto para cada ancho (girar el móvil cambia el ancho; el teclado no)
function updateKeyboard() {
  const h = vvH();
  const w = window.innerWidth;
  if (!(h <= fullH[w])) fullH[w] = h;
  const on = narrow.matches && document.activeElement === $('answer') && h < fullH[w] * 0.8;
  const was = document.body.classList.contains('kb');
  document.body.classList.toggle('kb', on);
  if (on) {
    const stage = document.querySelector('.stage');
    window.scrollTo(0, Math.max(0, stage.getBoundingClientRect().top + window.scrollY - 8));
  } else if (was) window.scrollTo(0, 0);
}
updateKeyboard();
$('answer').addEventListener('focus', () => setTimeout(updateKeyboard, 300));
$('answer').addEventListener('blur', () => setTimeout(updateKeyboard, 0));
if (window.visualViewport) visualViewport.addEventListener('resize', () => setTimeout(updateKeyboard, 50));
else window.addEventListener('resize', () => setTimeout(updateKeyboard, 50));

$('answerForm').onsubmit = e => {
  e.preventDefault();
  const text = $('answer').value.trim(); if (!text) return;
  clearSuggest();
  socket.emit('answer', { text }, res => {
    if (res.ok) { $('answer').value = ''; $('feedback').textContent = ''; }
    else { $('feedback').textContent = res.message; if (res.retry) $('answer').select(); }
  });
};

socket.on('publicRooms', list => {
  const ul = $('publicRooms');
  $('publicCount').textContent = list.length ? `${list.length} ${list.length === 1 ? 'abierta' : 'abiertas'}` : '';
  ul.innerHTML = list.length ? '' : '<li class="empty">No hay partidas públicas abiertas.</li>';
  for (const r of list) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'room';
    b.innerHTML = `${AV_BY_ID[r.hostAvatar] ? `<span class="av" style="--c:${AV_BY_ID[r.hostAvatar].c}">${avSvg(r.hostAvatar)}</span>` : `<span class="av sq">${esc(initial(r.host))}</span>`}<span class="who"><b>Sala de ${esc(r.host)}</b><small>${r.players}/${r.maxPlayers} jugadores</small></span><span class="go">Entrar</span>`;
    b.onclick = () => { const name = getName(); if (name) socket.emit('join', { name, code: r.code, avatar: myAvatar }, onJoined); };
    li.appendChild(b); ul.appendChild(li);
  }
});

// Orden de eliminación para la clasificación final (lo apunta cada navegador)
let outs = [];
socket.on('room', ({ room: r, event }) => {
  room = r;
  if (event.type === 'start') { outs = []; chainLen = 0; partyDone = false; }
  if (event.type === 'lobby') partyDone = false;
  if (event.type === 'eliminated') {
    outs.push({ name: event.name, reason: event.reason });
    justOut = event.name; setTimeout(() => { justOut = null; }, 900);
    pulse(document.querySelector('.stage'), 'flash-bad');
    toast(`${event.name} eliminado: ${event.reason}`);
  }
  if (event.type === 'turn' && r.game.turnId === me) { $('feedback').textContent = ''; }
  render();
});

socket.on('disconnect', () => { if (room) toast('Conexión perdida. Reconectando…'); });

// Colores de avatar fijos por jugador
const COLORS = ['#D4FF3A', '#7FD6FF', '#FFB37A', '#C9A7FF', '#FF9EC7', '#9EF0D2', '#FFE07A', '#A7C4FF', '#FFA3A3', '#B8F5A0'];
function colorFor(id) {
  // Color según el orden de llegada (ids ordenados), así no se repite dentro de la sala
  const ids = (room ? room.players.map(p => p.id) : []).sort();
  const i = ids.indexOf(id);
  return COLORS[(i < 0 ? 0 : i) % COLORS.length];
}
function cleanName(p) { return String(p.name || '').replace(/^🤖\s*/, ''); }
function initial(name) { const m = String(name || '').match(/[\p{L}\p{N}]/u); return m ? m[0] : '?'; }
function avatar(p, extra = '') {
  if (p.bot) return `<span class="av bot ${extra}">${avSvg('bot')}</span>`;
  const a = AV_BY_ID[p.avatar];
  if (a) return `<span class="av ${extra}" style="--c:${a.c}">${avSvg(a.id)}</span>`;
  return `<span class="av ${extra}" style="--c:${colorFor(p.id)}">${esc(initial(p.name))}</span>`;
}
// Repite una animación CSS aunque la clase ya estuviera puesta
function pulse(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
let seenPlayers = new Set(), chainLen = 0, justOut = null, lastPrompt = '', lastTimer = '', partyDone = false;
function off(p) { return p.connected ? '' : ' <span class="off">📵 (desconectado)</span>'; }

function render() {
  if (!room) return show('home');
  if (room.state === 'lobby') return renderLobby();
  if (room.state === 'playing') return renderGame();
  return renderEnd();
}

function renderLobby() {
  show('lobby');
  if ($('lobbyCode').dataset.code !== room.code) {
    $('lobbyCode').dataset.code = room.code;
    $('lobbyCode').innerHTML = [...room.code].map((ch, i) => `<span style="--i:${i}">${esc(ch)}</span>`).join('');
  }
  $('lobbyCode').setAttribute('aria-label', 'Código ' + room.code);
  $('lobbyVis').textContent = room.isPublic ? 'Sala pública' : 'Sala privada';
  $('lobbyHint').textContent = room.isPublic ? 'Aparece en la lista de salas públicas. También puedes compartir el código o el enlace.' : 'Comparte el código o el enlace con tus amigos. Solo quien lo tenga puede entrar.';
  $('lobbyCount').textContent = `${room.players.length} / ${room.maxPlayers}`;
  const cards = room.players.map(p => {
    const tag = p.id === room.hostId ? 'Creador' : (p.bot ? 'Bot' : '');
    const isNew = !seenPlayers.has(p.id); seenPlayers.add(p.id);
    return `<li class="${isNew ? 'pop' : ''}">${avatar(p)}<span class="pname">${esc(cleanName(p))}${p.id === me ? ' (tú)' : ''}${off(p)}</span><span class="ptag">${tag}</span></li>`;
  });
  for (let i = room.players.length; i < room.maxPlayers; i++) cards.push('<li class="free"><span class="av"></span><span class="pname">Esperando jugador…</span><span class="ptag">Libre</span></li>');
  $('lobbyPlayers').innerHTML = cards.join('');
  const isHost = room.hostId === me;
  $('startBtn').classList.toggle('hidden', !isHost);
  $('startHint').classList.toggle('hidden', !isHost);
  $('startBtn').disabled = room.players.length < 2;
  $('startBtn').textContent = room.players.length < 2 ? 'Esperando jugadores…' : 'Empezar partida';
  $('waitHost').classList.toggle('hidden', isHost);
}

function renderPlayers(g) {
  const alive = room.players.filter(p => p.alive).length;
  $('aliveCount').textContent = `Quedan ${alive} de ${room.players.length}`;
  $('gamePlayers').innerHTML = room.players.map(p => {
    const turn = p.id === g.turnId;
    const state = turn ? 'Turno' : (p.alive ? '' : 'Fuera');
    return `<li class="${p.alive ? '' : 'out'} ${turn ? 'turn' : ''} ${p.id === me ? 'me' : ''} ${p.name === justOut ? 'ko' : ''}" title="${p.connected ? '' : 'Desconectado'}">${avatar(p)}<span class="gname">${esc(cleanName(p))}${p.id === me ? ' (tú)' : ''}${p.connected ? '' : ' 📵'}</span><span class="gstate">${state}</span></li>`;
  }).join('');
}

function setRing(left, total, text) {
  const frac = total ? Math.max(0, Math.min(1, left / total)) : 1;
  $('ringFg').style.strokeDashoffset = String(314.16 * (1 - frac));
  $('ring').classList.toggle('low', total > 0 && left < 3000);
  if (text !== lastTimer) { lastTimer = text; $('timerText').textContent = text; pulse($('timerText'), 'tick'); }
}

function renderChain(chain) {
  const items = chain.slice().reverse().map(c => {
    if (c.reset) return '<li class="reset">Nueva cadena</li>';
    const isClub = c.type === 'club';
    const k = `<span class="k ${isClub ? '' : 'j'}" title="${isClub ? 'Club' : 'Futbolista'}">${isClub ? 'C' : 'J'}</span>`;
    if (!c.ok) return `<li class="bad">${k}<span class="cname">${esc(c.name)}<small>${esc(c.reason)}</small></span><span class="by">${esc(c.by.replace(/^🤖\s*/, ''))}</span></li>`;
    if (c.auto) return `<li class="auto">${k}<span class="cname">${esc(c.name)}<small>Único club del jugador: se repite solo</small></span><span class="by">Auto</span></li>`;
    return `<li>${k}<span class="cname">${esc(c.name)}</span><span class="by">${esc(c.by.replace(/^🤖\s*/, ''))}</span></li>`;
  });
  const grew = chain.length > chainLen;
  const lastC = chain[chain.length - 1];
  chainLen = chain.length;
  $('chain').innerHTML = items.length ? items.join('') : '<li class="none">Aún no se ha dicho nada.</li>';
  if (grew && items.length) {
    $('chain').firstElementChild.classList.add('pop');
    if (lastC && lastC.ok) pulse(document.querySelector('.stage'), 'flash-ok');
  }
}

function renderGame() {
  show('game');
  const g = room.game;
  const turnPlayer = room.players.find(p => p.id === g.turnId);
  renderPlayers(g);
  const myTurn = g.turnId === me;
  if (!g.turnId && g.countdownMs > 0) {
    // Cuenta atrás antes del primer turno
    const first = room.players.find(p => p.alive);
    $('whoTurn').textContent = 'La partida empieza en…';
    $('whoTurn').classList.remove('mine');
    clearInterval(tick);
    setRing(g.countdownMs, 3000, String(Math.ceil(g.countdownMs / 1000)));
    $('promptLabel').textContent = first ? (first.id === me ? 'Empiezas tú' : `Empieza ${cleanName(first)}`) : '';
    $('prompt').textContent = '¡Preparados!';
    $('answerForm').classList.add('hidden');
    renderChain([]);
    clearTimeout(renderGame._cd);
    renderGame._cd = setTimeout(() => { if (room && room.game && !room.game.turnId) { room.game.countdownMs -= 250; renderGame(); } }, 250);
    return;
  }
  $('whoTurn').textContent = myTurn ? '¡Te toca!' : `Turno de ${turnPlayer ? cleanName(turnPlayer) : '…'}`;
  $('whoTurn').classList.toggle('mine', myTurn);
  let label, big;
  if (!g.anchor) { label = 'Di cualquier'; big = 'Futbolista'; }
  else if (g.expect === 'club') { label = 'Di un <b>CLUB</b> donde jugó'; big = g.anchor.name; }
  else { label = 'Di un <b>FUTBOLISTA</b> que jugó en'; big = g.anchor.name; }
  $('promptLabel').innerHTML = label;
  $('prompt').textContent = big;
  if (big + label !== lastPrompt) { lastPrompt = big + label; pulse($('prompt'), 'enter'); }
  $('answer').placeholder = g.expect === 'club' ? 'Escribe un club…' : 'Escribe un futbolista…';
  const amAlive = room.players.find(p => p.id === me)?.alive;
  $('answerForm').classList.toggle('hidden', !myTurn);
  if (!myTurn) { clearSuggest(); $('answer').value = ''; document.body.classList.remove('kb'); }
  if (myTurn) setTimeout(() => $('answer').focus(), 0);
  if (!amAlive) $('feedback').textContent = 'Estás eliminado. Puedes seguir mirando la partida.';
  else if (!myTurn) $('feedback').textContent = '';
  renderChain(g.chain);
  startTimer(Date.now() + g.remainingMs, room.turnMs);
}

function startTimer(deadline, total) {
  clearInterval(tick);
  const update = () => {
    const left = Math.max(0, deadline - Date.now());
    setRing(left, total, String(Math.ceil(left / 1000)));
    if (!left) clearInterval(tick);
  };
  update(); tick = setInterval(update, 100);
}

function confetti(n) {
  const box = $('confetti'); box.innerHTML = '';
  if (!n || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#D4FF3A', '#EEF5F0', '#7FD6FF', '#FFB37A', '#FF9EC7', '#9EF0D2'];
  for (let i = 0; i < n; i++) {
    const s = document.createElement('i');
    s.style.cssText = `--x:${Math.random() * 100}%;--d:${(Math.random() * 0.8).toFixed(2)}s;--t:${(1.8 + Math.random() * 1.6).toFixed(2)}s;--r:${Math.round(Math.random() * 720 - 360)}deg;--dx:${Math.round(Math.random() * 80 - 40)}px;background:${colors[i % colors.length]}`;
    box.appendChild(s);
  }
  setTimeout(() => { box.innerHTML = ''; }, 4500);
}

function renderEnd() {
  clearInterval(tick);
  show('end');
  const w = room.players.find(p => p.id === room.winnerId);
  const iWon = w && w.id === me;
  $('endLabel').textContent = w ? 'Último en pie' : 'Fin de la partida';
  $('winner').innerHTML = iWon ? '¡Has<br><span>ganado!</span>' : (w ? `Gana<br><span>${esc(cleanName(w))}</span>` : 'Partida<br><span>terminada</span>');
  const chain = (room.game?.chain || []);
  const ok = chain.filter(c => c.ok && !c.auto).length;
  const meP = room.players.find(p => p.id === me);
  const mine = meP ? chain.filter(c => c.ok && !c.auto && c.by === meP.name).length : 0;
  $('endStats').innerHTML = [[ok, 'respuestas correctas'], [mine, 'tus aciertos'], [room.players.length, 'jugadores']]
    .map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  $('endInfo').textContent = '';
  if (!partyDone) { partyDone = true; confetti(iWon ? 80 : (w ? 24 : 0)); pulse(document.querySelector('.crown'), 'bounce'); }
  // Clasificación: ganador y luego eliminados del último al primero
  const rows = [];
  if (w) rows.push({ p: w, name: cleanName(w) + (iWon ? ' (tú)' : ''), why: 'Ganador' });
  const seen = new Set(w ? [w.name] : []);
  for (const o of outs.slice().reverse()) {
    if (seen.has(o.name)) continue; seen.add(o.name);
    rows.push({ p: room.players.find(x => x.name === o.name), name: o.name.replace(/^🤖\s*/, '') + (meP && o.name === meP.name ? ' (tú)' : ''), why: o.reason.charAt(0).toUpperCase() + o.reason.slice(1) });
  }
  for (const p of room.players) if (!seen.has(p.name)) rows.push({ p, name: cleanName(p) + (p.id === me ? ' (tú)' : ''), why: '' });
  $('ranking').innerHTML = rows.map((r, i) => `<li class="${i === 0 && w ? 'first' : ''}"><span class="pos">${i + 1}</span>${r.p ? avatar(r.p) : ''}<span class="rname">${esc(r.name)}</span><span class="why">${esc(r.why)}</span></li>`).join('');
  const isHost = room.hostId === me;
  $('againBtn').classList.toggle('hidden', !isHost);
  $('againBtn').textContent = room.practice ? 'Jugar otra vez' : 'Revancha';
  $('waitAgain').classList.toggle('hidden', isHost);
}

show('home');

// Nombre de ejemplo inventado, distinto cada vez
{
  const ej = ['Toni Regate', 'Pichichi Pérez', 'Lucas Chilena', 'Manu Vaselina', 'Rafa Cañonazo', 'Dani Rabona', 'Sergi Volea', 'Kike Tiki-Taka', 'Paco Taconazo', 'Lolo Larguero'];
  $('name').placeholder = 'Ej: ' + ej[Math.floor(Math.random() * ej.length)];
}
