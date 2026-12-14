import { compareHand, LABELS, isJoker, cardName, rankLabel } from '/game/cards.js';
import { matchingJokers, jokerValue, isClosed, planExchange } from '/game/melds.js';

import { cardFace } from './card-art.js';

const $ = id => document.getElementById(id);
const socket = window.io();
const selected = new Set();
let state = null;
let sort = 'rank';
const viewKey = 'rumi-card-view';
let cardView = 'simple';
try { if (localStorage.getItem(viewKey) === 'real') cardView = 'real'; } catch {}
let busy = false;
let token = sessionStorage.getItem('rumi-token');

function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
function button(text, onClick, disabled = false) {
  const node = el('button', '', text);
  node.type = 'button';
  node.onclick = onClick;
  node.disabled = disabled;
  return node;
}
function error(text = '') { $('error').textContent = text; $('error').hidden = !text; }
function myPlay() {
  return socket.connected && !busy && state?.game?.turn === state.me && state.game.phase === 'play';
}
function resetSelection() {
  selected.clear();
  if (state?.game?.requiredJokerId != null) selected.add(state.game.requiredJokerId);
}

function join(data) {
  socket.timeout(7000).emit('join', data, (err, reply) => {
    if (err || !reply?.ok) {
      error(err ? 'No responde el servidor. Vuelve a intentarlo.' : reply.error);
      if (data.token) { token = null; state = null; sessionStorage.removeItem('rumi-token'); render(); }
      $('login').hidden = false;
      return;
    }
    token = reply.token;
    sessionStorage.setItem('rumi-token', token);
    error();
  });
}
function command(type, payload = {}, clear = false) {
  if (!socket.connected || !state || busy) return;
  busy = true;
  error();
  const revision = state.revision;
  socket.timeout(7000).emit('command', { type, revision, ...payload }, (err, reply) => {
    busy = false;
    if (err || !reply?.ok) error(err ? 'Sin respuesta. Comprueba el estado antes de repetir.' : reply.error);
    else if (clear) resetSelection();
    render();
  });
  render();
}
const action = a => command('action', { action: a }, true);

function cardNode(card, interactive = false) {
  const node = el(interactive ? 'button' : 'div', `card ${card.s}${interactive && selected.has(card.id) ? ' selected' : ''}`);
  if (interactive && card.id === state.game.drawnId) node.classList.add('drawn');
  if (interactive && card.id === state.game.requiredJokerId) node.classList.add('required-joker');
  node.title = cardName(card) + (interactive && card.id === state.game.drawnId ? ' · Última carta robada' : '') + (interactive && card.id === state.game.requiredJokerId ? ' · Debes volver a jugarlo' : '');
  node.setAttribute('aria-label', node.title);
  node.append(cardFace(card, cardName(card), cardView));
  if (interactive) {
    node.type = 'button';
    node.disabled = !myPlay();
    node.draggable = myPlay();
    node.setAttribute('aria-pressed', String(selected.has(card.id)));
    node.onclick = () => {
      if (card.id === state.game.requiredJokerId) return;
      if (selected.has(card.id)) selected.delete(card.id); else selected.add(card.id);
      render();
    };
    node.ondragstart = event => {
      event.dataTransfer.setData('text/plain', String(card.id));
      event.dataTransfer.effectAllowed = 'move';
    };
  }
  return node;
}
function backNode() {
  const node = el('div', 'card back');
  node.append(cardFace({ s: 'back' }, 'Reverso', cardView));
  return node;
}
function renderLobby() {
  const host = state.me === state.hostId;
  $('seats').replaceChildren(...state.players.map(player => {
    const node = el('div', 'opponent');
    const info = el('div');
    info.append(el('b', '', player.name + (player.id === state.me ? ' (tú)' : '')), el('small', '', player.bot ? 'Inteligencia artificial' : player.id === state.hostId ? 'Anfitrión' : 'Conectado'));
    node.append(info);
    if (host && player.bot) node.append(button('Quitar', () => command('removeBot', { id: player.id }), busy));
    return node;
  }));
  $('hostControls').hidden = !host;
  $('addBot').disabled = busy || state.players.length >= 4;
  $('start').disabled = busy || state.players.length < 2;
  $('lobbyInfo').textContent = host ? `${state.players.length}/4 plazas ocupadas` : 'El anfitrión iniciará la partida.';
}
function pile(source, label, card, available) {
  const node = el('div', 'pile');
  const btn = button('', () => action({ type: 'draw', source }), !socket.connected || busy || state.game.turn !== state.me || state.game.phase !== 'draw' || !available);
  btn.setAttribute('aria-label', `Robar ${label}`);
  btn.append(card ? cardNode(card) : source === 'stock' ? backNode() : el('div', 'card empty-pile', '—'));
  node.append(btn, el('span', '', label));
  return node;
}
function addToGroup(target, jokerId) {
  if (!myPlay() || !selected.size) return;
  const group = state.game.groups[target];
  if (isClosed(group)) return error('Este cuarteto está cerrado.');
  const cards = state.game.hand.filter(c => selected.has(c.id));
  const matches = cards.flatMap(c => matchingJokers(group, c).map(j => ({ id: c.id, jokerId: j.id })));
  if (jokerId !== undefined && !matches.some(m => m.jokerId === jokerId)) return error('La carta no sustituye a ese comodín.');
  if (matches.length) {
    if (cards.length !== 1) return error('Selecciona una única carta para sustituir un comodín.');
    if (state.game.requiredJokerId != null) return error('Primero debes jugar el comodín recuperado.');
    const match = matches.find(m => jokerId === undefined || m.jokerId === jokerId);
    if (!planExchange(state.game.groups, state.game.hand, target, cards[0], match.jokerId)) return error('No puedes recuperar este comodín: necesitas una combinación válida para volver a jugarlo.');
    action({ type: 'joker', target, ...match, choice: 'take' });
  } else action({ type: 'meld', target, ids: [...selected] });
}
function drop(event, target, jokerId) {
  event.preventDefault();
  event.stopPropagation();
  const raw = event.dataTransfer.getData('text/plain');
  if (!myPlay() || !/^\d+$/.test(raw) || !state.game.hand.some(c => c.id === Number(raw))) return;
  resetSelection();
  selected.add(Number(raw));
  addToGroup(target, jokerId);
}
function renderGroup(group, target) {
  const node = el('div', 'group');
  const cards = el('div', 'cards');
  node.ondragover = event => { if (myPlay()) event.preventDefault(); };
  node.ondrop = event => drop(event, target);
  group.cards.forEach(card => {
    const item = cardNode(card);
    if (isJoker(card)) {
      const value = jokerValue(group, card.id);
      const badge = el('span', 'value-chip', `${rankLabel(value.r)} · ${LABELS[value.s]}`);
      item.append(badge);
      item.title = `Comodín: ${rankLabel(value.r)} de ${LABELS[value.s].toLowerCase()}`;
      item.setAttribute('aria-label', item.title);
      const natural = state.game.hand.find(c => selected.has(c.id));
      if (myPlay() && selected.size === 1 && matchingJokers(group, natural).some(j => j.id === card.id)) {
        item.classList.add('replaceable');
        item.tabIndex = 0;
        item.setAttribute('role', 'button');
        item.onclick = () => addToGroup(target, card.id);
        item.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); addToGroup(target, card.id); } };
      }
      item.ondrop = event => drop(event, target, card.id);
    }
    cards.append(item);
  });
  node.append(cards);
  const natural = state.game.hand.find(c => selected.has(c.id));
  const replaces = selected.size === 1 && matchingJokers(group, natural).length > 0;
  const add = button(replaces ? 'Cambiar J' : '+ Añadir', () => addToGroup(target), !myPlay() || !selected.size);
  add.className = 'group-action';
  add.setAttribute('aria-label', replaces ? 'Sustituir comodín' : 'Añadir seleccionadas');
  node.append(add);
  return node;
}
function renderClosed(groups) {
  const counts = new Map();
  for (const group of groups) counts.set(group.kind.rank, (counts.get(group.kind.rank) ?? 0) + 1);
  const items = [...counts].sort(([a], [b]) => b - a).map(([rank, count]) => {
    const chip = el('span', 'closed-chip', `${rankLabel(rank)}${count > 1 ? ` ×${count}` : ''}`);
    chip.title = `${count === 1 ? 'Cuarteto cerrado' : `${count} cuartetos cerrados`} de ${rankLabel(rank)}`;
    chip.setAttribute('aria-label', chip.title);
    return chip;
  });
  $('closedGroups').hidden = !groups.length;
  $('closedGroups').replaceChildren(el('span', 'closed-heading', `✓ Cerrados · ${groups.length}`), ...items);
}
function renderGame() {
  const game = state.game;
  const playerName = id => state.players.find(p => p.id === id)?.name ?? '';
  const mine = game.turn === state.me;
  $('backLobby').hidden = state.hostId !== state.me;
  $('backLobby').disabled = busy;
  $('opponents').replaceChildren(...state.players.filter(p => p.id !== state.me).map(p => {
    const node = el('div', `opponent${game.turn === p.id && game.winner === null ? ' active' : ''}`);
    const label = el('b', 'opponent-name', p.name);
    const detail = p.bot ? 'IA' : p.connected ? 'En línea' : 'IA temporal';
    node.title = `${p.name} · ${p.count} cartas · ${detail}`;
    node.append(label, el('span', 'opponent-count', String(p.count)), el('small', 'opponent-kind', p.bot || !p.connected ? 'IA' : ''));
    node.setAttribute('aria-label', node.title);
    return node;
  }));
  $('turn').textContent = game.winner !== null ? game.winner === state.me ? '¡Has ganado!' : `${playerName(game.winner)} ha ganado` : mine ? 'Tu turno' : `Turno de ${playerName(game.turn)}`;
  $('phase').textContent = game.winner !== null ? 'Partida terminada' : !mine ? 'Esperando al rival…' : game.phase === 'draw' ? 'Roba del mazo o del descarte.' : game.requiredJokerId != null ? 'Juega el comodín recuperado.' : 'Selecciona y juega cartas.';
  $('piles').replaceChildren(pile('stock', `Mazo · ${game.stockCount}`, null, game.stockCount > 0 || game.discardCount > 1), pile('discard', 'Descarte', game.discard, !!game.discard));
  const open = game.groups.flatMap((group, index) => isClosed(group) ? [] : [renderGroup(group, index)]);
  $('groups').replaceChildren(...(open.length ? open : [el('div', 'empty', game.groups.length ? 'Sin combinaciones abiertas.' : 'Todavía no hay combinaciones.') ]));
  renderClosed(game.groups.filter(isClosed));
  const scroll = $('hand').scrollTop;
  $('hand').replaceChildren(...[...game.hand].sort((a, b) => compareHand(a, b, sort)).map(c => cardNode(c, true)));
  $('hand').scrollTop = scroll;
  $('handTitle').textContent = `Tu mano · ${game.hand.length} cartas`;
  $('sortRank').setAttribute('aria-pressed', String(sort === 'rank'));
  $('sortSuit').setAttribute('aria-pressed', String(sort === 'suit'));
  $('meld').disabled = !myPlay() || selected.size < 3;
  $('discard').disabled = !myPlay() || selected.size !== 1 || game.requiredJokerId != null;
  $('clear').disabled = !selected.size || (game.requiredJokerId != null && selected.size === 1);
  $('status').textContent = game.requiredJokerId != null ? 'Juega el comodín' : selected.size ? `${selected.size} seleccionada(s)` : game.drawnId != null ? 'Azul: última robada' : '';
  $('log').replaceChildren(...game.log.map(t => el('div', '', t)));
}
function render() {
  const inGame = !!state?.game;
  document.body.classList.toggle('playing', inGame);
  $('openMenu').hidden = !inGame;
  $('copyLink').hidden = inGame;
  if (!inGame && $('settings').open) $('settings').close();
  $('room').hidden = !state;
  if (!state) return;
  $('login').hidden = true;
  $('lobby').hidden = !!state.game;
  $('game').hidden = !state.game;
  if (state.game) renderGame(); else renderLobby();
}

socket.on('connect', () => {
  $('connection').textContent = 'Conectado';
  if (token) join({ token });
});
socket.on('disconnect', () => {
  $('connection').textContent = 'Reconectando…';
  busy = false;
  resetSelection();
  render();
});
socket.on('state', next => {
  const newlyRequired = next.game?.requiredJokerId != null && next.game.requiredJokerId !== state?.game?.requiredJokerId;
  state = next;
  if (newlyRequired) resetSelection();
  for (const id of selected) if (!state.game?.hand.some(c => c.id === id)) selected.delete(id);
  if (!state.game || state.game.turn !== state.me) resetSelection();
  if (state.game?.requiredJokerId != null) selected.add(state.game.requiredJokerId);
  render();
});
$('joinForm').onsubmit = event => { event.preventDefault(); join({ name: $('playerName').value, pin: $('pin').value }); };
$('addBot').onclick = () => command('addBot');
$('start').onclick = () => command('start');
$('backLobby').onclick = () => { if (state.game.winner !== null || confirm('¿Terminar la partida y volver a la sala para todos?')) command('lobby', {}, true); };
function updateViewControls() {
  $('viewSimple').setAttribute('aria-pressed', String(cardView === 'simple'));
  $('viewReal').setAttribute('aria-pressed', String(cardView === 'real'));
}
function changeCardView(mode) {
  cardView = mode;
  try { localStorage.setItem(viewKey, mode); } catch {}
  updateViewControls();
  render();
  $('settings').close();
}
$('viewSimple').onclick = () => changeCardView('simple');
$('viewReal').onclick = () => changeCardView('real');
updateViewControls();
$('openMenu').onclick = () => $('settings').showModal();
$('closeMenu').onclick = () => $('settings').close();
$('sortRank').onclick = () => { sort = 'rank'; render(); $('settings').close(); };
$('sortSuit').onclick = () => { sort = 'suit'; render(); $('settings').close(); };
$('clear').onclick = () => { resetSelection(); render(); };
$('meld').onclick = () => action({ type: 'meld', ids: [...selected] });
$('discard').onclick = () => action({ type: 'discard', id: [...selected][0] });
async function copyLink(event) {
  const trigger = event.currentTarget;
  try { await navigator.clipboard.writeText(location.origin); trigger.textContent = 'Enlace copiado'; }
  catch { prompt('Comparte este enlace:', location.origin); }
}
$('copyLink').onclick = copyLink;
$('shareGame').onclick = copyLink;
