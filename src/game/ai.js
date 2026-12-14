import { SUITS, MAX_RANK, isJoker } from './cards.js';
import { newMeld, extendMeld, matchingJokers, planExchange, jokerReplayMoves } from './melds.js';
import { applyAction } from './engine.js';

function candidates(hand) {
  const jokers = hand.filter(isJoker);
  const real = hand.filter(c => !isJoker(c));
  const result = [];
  for (let r = 1; r <= MAX_RANK; r++) {
    const available = SUITS.map(s => real.find(c => c.r === r && c.s === s)).filter(Boolean);
    for (let n = 3; n <= 4; n++) {
      const cards = available.slice(0, n);
      if (cards.length && n - cards.length <= jokers.length) result.push([...cards, ...jokers.slice(0, n - cards.length)]);
    }
  }
  for (const suit of SUITS) {
    const ranks = new Map(real.filter(c => c.s === suit).map(c => [c.r, c]));
    for (let lo = 1; lo <= MAX_RANK - 2; lo++) {
      for (let hi = lo + 2; hi <= MAX_RANK; hi++) {
        const cards = [];
        for (let r = lo; r <= hi; r++) if (ranks.has(r)) cards.push(ranks.get(r));
        const missing = hi - lo + 1 - cards.length;
        if (cards.length && missing <= jokers.length) result.push([...cards, ...jokers.slice(0, missing)]);
      }
    }
  }
  return result.filter(newMeld);
}

function bestMove(game, hand) {
  if (game.requiredJokerId != null) {
    const moves = jokerReplayMoves(hand, game.groups, game.requiredJokerId);
    const action = moves.sort((a, b) => b.ids.length - a.ids.length)[0];
    return action ? { action, score: 40 } : null;
  }
  let best = null;
  const consider = (action, score) => { if (!best || score > best.score) best = { action, score }; };
  for (const cards of candidates(hand)) {
    consider({ type: 'meld', ids: cards.map(c => c.id) }, cards.length * 10 - cards.filter(isJoker).length * 3);
  }
  game.groups.forEach((group, target) => {
    for (const card of hand) {
      if (extendMeld(group, [card])) consider({ type: 'meld', target, ids: [card.id] }, isJoker(card) ? 8 : 11);
      const joker = matchingJokers(group, card)[0];
      if (joker) {
        if (planExchange(game.groups, hand, target, card, joker.id)) consider({ type: 'joker', target, id: card.id, jokerId: joker.id, choice: 'take' }, 9);
      }
    }
  });
  return best;
}

function potential(card, hand, game) {
  if (isJoker(card)) return 100;
  let score = 0;
  for (const other of hand) {
    if (other.id === card.id) continue;
    if (isJoker(other)) score += 2;
    else if (other.r === card.r && other.s !== card.s) score += 4;
    else if (other.s === card.s) score += Math.max(0, 6 - 2 * Math.abs(other.r - card.r)) * Number(other.r !== card.r);
  }
  if (game.groups.some(g => extendMeld(g, [card]) || matchingJokers(g, card).length)) score += 12;
  return score;
}

export function playBot(game) {
  if (game.winner !== null) return;
  const player = game.players[game.turn];
  const act = action => applyAction(game, player.id, action);
  if (game.phase === 'draw') {
    const top = game.discard.at(-1);
    const before = bestMove(game, player.hand)?.score ?? 0;
    const after = top ? bestMove(game, [...player.hand, top])?.score ?? 0 : 0;
    const source = top && (isJoker(top) || after > before || !game.stock.length && game.discard.length === 1) ? 'discard' : 'stock';
    act({ type: 'draw', source });
  }
  while (game.winner === null) {
    const move = bestMove(game, player.hand);
    if (!move) break;
    act(move.action);
  }
  if (game.winner === null) {
    const card = [...player.hand].sort((a, b) => potential(a, player.hand, game) - potential(b, player.hand, game) || b.r - a.r)[0];
    act({ type: 'discard', id: card.id });
  }
}
