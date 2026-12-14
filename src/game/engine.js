import { createDeck, shuffle, cardName } from './cards.js';
import { newMeld, extendMeld, planExchange } from './melds.js';

export class RuleError extends Error {}
const requireRule = (valid, message) => { if (!valid) throw new RuleError(message); };

export function createGame(seats, random = Math.random) {
  requireRule(seats.length >= 2 && seats.length <= 4, 'Se necesitan de 2 a 4 jugadores.');
  const stock = createDeck(random);
  const players = seats.map(({ id, name }) => ({ id, name, hand: [] }));
  for (let i = 0; i < 13; i++) for (const player of players) player.hand.push(stock.pop());
  return { stock, players, discard: [stock.pop()], groups: [], turn: 0, phase: 'draw', drawnId: null, requiredJokerId: null, winner: null, log: ['Empieza la partida.'] };
}

function record(game, text) {
  game.log.unshift(text);
  game.log.length = Math.min(game.log.length, 40);
}

function checkWin(game) {
  if (game.players[game.turn].hand.length) return false;
  game.winner = game.turn;
  game.phase = 'finished';
  record(game, `${game.players[game.turn].name} gana la partida.`);
  return true;
}

function getCards(player, ids) {
  requireRule(Array.isArray(ids) && ids.length > 0 && ids.length <= 14 && new Set(ids).size === ids.length, 'Selección no válida.');
  const cards = ids.map(id => player.hand.find(c => c.id === id));
  requireRule(cards.every(Boolean), 'Las cartas deben estar en tu mano.');
  return cards;
}

export function applyAction(game, playerId, action) {
  requireRule(game && game.winner === null && game.players[game.turn].id === playerId, 'No es tu turno.');
  requireRule(action && typeof action === 'object', 'Acción no válida.');
  const player = game.players[game.turn];
  if (action.type === 'draw') {
    requireRule(game.phase === 'draw', 'Ya has robado.');
    requireRule(['stock', 'discard'].includes(action.source), 'Montón no válido.');
    if (action.source === 'stock' && !game.stock.length && game.discard.length > 1) {
      const top = game.discard.pop();
      game.stock = shuffle(game.discard);
      game.discard = [top];
    }
    const pile = game[action.source];
    requireRule(pile.length, 'No hay cartas en ese montón.');
    const card = pile.pop();
    player.hand.push(card);
    game.phase = 'play';
    game.drawnId = card.id;
    record(game, `${player.name} roba ${action.source === 'stock' ? 'del mazo' : cardName(card)}.`);
    return;
  }
  requireRule(game.phase === 'play', 'Primero debes robar.');
  if (action.type === 'discard') {
    requireRule(game.requiredJokerId == null, 'Debes volver a jugar el comodín recuperado antes de descartar.');
    const [card] = getCards(player, [action.id]);
    player.hand = player.hand.filter(c => c.id !== card.id);
    game.discard.push(card);
    game.drawnId = null;
    record(game, `${player.name} descarta ${cardName(card)}.`);
    if (!checkWin(game)) {
      game.turn = (game.turn + 1) % game.players.length;
      game.phase = 'draw';
    }
    return;
  }
  if (action.type === 'joker') {
    const [card] = getCards(player, [action.id]);
    requireRule(game.requiredJokerId == null, 'Primero debes jugar el comodín recuperado.');
    requireRule(Number.isInteger(action.target) && action.choice === 'take', 'El comodín debe recuperarse y volver a jugarse.');
    const plan = planExchange(game.groups, player.hand, action.target, card, action.jokerId);
    requireRule(plan, 'No puedes sustituir ese comodín o no tienes una jugada válida para reutilizarlo.');
    game.groups[action.target] = plan.entry;
    player.hand = plan.hand;
    game.requiredJokerId = action.jokerId;
    if (game.drawnId === card.id) game.drawnId = null;
    record(game, `${player.name} recupera un comodín con ${cardName(card)} y debe volver a jugarlo.`);
    return;
  }
  requireRule(action.type === 'meld', 'Acción desconocida.');
  const cards = getCards(player, action.ids);
  requireRule(game.requiredJokerId == null || action.ids.includes(game.requiredJokerId), 'La siguiente combinación debe incluir el comodín recuperado.');
  const target = action.target ?? null;
  const group = target === null ? null : game.groups[target];
  requireRule(target === null || (Number.isInteger(target) && group), 'Grupo no válido.');
  const entry = group ? extendMeld(group, cards) : newMeld(cards);
  requireRule(entry, 'Combinación no válida. Para sustituir un comodín, selecciona su carta natural.');
  if (group) game.groups[target] = entry;
  else game.groups.push(entry);
  const ids = new Set(action.ids);
  player.hand = player.hand.filter(c => !ids.has(c.id));
  if (ids.has(game.requiredJokerId)) game.requiredJokerId = null;
  if (ids.has(game.drawnId)) game.drawnId = null;
  record(game, `${player.name} ${group ? 'amplía' : 'baja'} ${cards.length} carta(s).`);
  checkWin(game);
}
