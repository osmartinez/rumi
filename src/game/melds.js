import { SUITS, MAX_RANK, isJoker } from './cards.js';

export function classify(cards) {
  if (cards.length < 3) return null;
  const real = cards.filter(c => !isJoker(c));
  if (!real.length) return null;
  const ranks = new Set(real.map(c => c.r));
  const suits = new Set(real.map(c => c.s));
  if (cards.length <= 4 && ranks.size === 1 && suits.size === real.length) return { type: 'set', rank: real[0].r };
  if (cards.length > MAX_RANK || suits.size !== 1 || ranks.size !== real.length) return null;
  const start = Math.max(1, Math.max(...ranks) - cards.length + 1);
  if (start > Math.min(...ranks) || start + cards.length - 1 > MAX_RANK) return null;
  return { type: 'run', suit: real[0].s, start };
}

export const isClosed = group => group.kind.type === 'set' && group.cards.length === 4 && !group.cards.some(isJoker);

export function jokerValue(group, jokerId) {
  const index = group.cards.findIndex(c => c.id === jokerId && isJoker(c));
  if (index < 0) return null;
  return group.kind.type === 'run'
    ? { r: group.kind.start + index, s: group.kind.suit }
    : { r: group.kind.rank, s: group.kind.jokerSuits[jokerId] };
}

export function matchingJokers(group, card) {
  if (!card || isJoker(card)) return [];
  return group.cards.filter(c => {
    if (!isJoker(c)) return false;
    const value = jokerValue(group, c.id);
    return value.r === card.r && value.s === card.s;
  });
}

function arrangeSet(cards, rank, existing = {}) {
  const occupied = new Set(cards.filter(c => !isJoker(c)).map(c => c.s));
  const jokerSuits = {};
  for (const c of cards.filter(isJoker)) {
    const suit = existing[c.id];
    if (suit) {
      if (occupied.has(suit)) return null;
      jokerSuits[c.id] = suit;
      occupied.add(suit);
    }
  }
  for (const c of cards.filter(isJoker)) {
    if (jokerSuits[c.id]) continue;
    const suit = SUITS.find(s => !occupied.has(s));
    if (!suit) return null;
    jokerSuits[c.id] = suit;
    occupied.add(suit);
  }
  const suitOf = c => isJoker(c) ? jokerSuits[c.id] : c.s;
  return { kind: { type: 'set', rank, jokerSuits }, cards: [...cards].sort((a, b) => SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b))) };
}

function arrangeRun(cards, kind, fixed = new Map()) {
  const real = cards.filter(c => !isJoker(c));
  const jokers = cards.filter(c => isJoker(c) && ![...fixed.values()].some(j => j.id === c.id));
  return { kind, cards: Array.from({ length: cards.length }, (_, i) => real.find(c => c.r === kind.start + i) || fixed.get(kind.start + i) || jokers.shift()) };
}

export function newMeld(cards) {
  const kind = classify(cards);
  if (!kind) return null;
  return kind.type === 'set' ? arrangeSet(cards, kind.rank) : arrangeRun(cards, kind);
}

export function extendMeld(group, added) {
  if (!added.length || isClosed(group) || added.some(c => matchingJokers(group, c).length)) return null;
  const cards = [...group.cards, ...added];
  const { kind } = group;
  if (kind.type === 'set') {
    const next = classify(cards);
    return next?.type === 'set' && next.rank === kind.rank ? arrangeSet(cards, kind.rank, kind.jokerSuits) : null;
  }
  const real = cards.filter(c => !isJoker(c));
  if (cards.length > MAX_RANK || real.some(c => c.s !== kind.suit) || new Set(real.map(c => c.r)).size !== real.length) return null;
  const oldEnd = kind.start + group.cards.length - 1;
  const fixed = new Map(group.cards.flatMap((c, i) => isJoker(c) ? [[kind.start + i, c]] : []));
  for (let start = Math.min(kind.start, MAX_RANK + 1 - cards.length); start >= Math.max(1, oldEnd - cards.length + 1); start--) {
    if (real.some(c => c.r < start || c.r >= start + cards.length)) continue;
    return arrangeRun(cards, { ...kind, start }, fixed);
  }
  return null;
}

export function exchangeJoker(group, card, jokerId) {
  if (!matchingJokers(group, card).some(c => c.id === jokerId)) return null;
  const cards = group.cards.map(c => c.id === jokerId ? card : c);
  return group.kind.type === 'set' ? arrangeSet(cards, group.kind.rank, group.kind.jokerSuits) : { kind: group.kind, cards };
}

export function jokerReplayMoves(hand, groups, jokerId) {
  const joker = hand.find(c => c.id === jokerId && isJoker(c));
  if (!joker) return [];
  const moves = [];
  groups.forEach((g, target) => {
    if (extendMeld(g, [joker])) moves.push({ type: 'meld', target, ids: [jokerId] });
  });
  const rest = hand.filter(c => c.id !== jokerId);
  for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) {
    const cards = [joker, rest[i], rest[j]];
    if (newMeld(cards)) moves.push({ type: 'meld', ids: cards.map(c => c.id) });
  }
  return moves;
}

export function planExchange(groups, hand, target, card, jokerId) {
  const group = groups[target];
  if (!group || !card) return null;
  const entry = exchangeJoker(group, card, jokerId);
  if (!entry) return null;
  const joker = group.cards.find(c => c.id === jokerId);
  const nextHand = hand.map(c => c.id === card.id ? joker : c);
  const nextGroups = groups.map((g, i) => i === target ? entry : g);
  const moves = jokerReplayMoves(nextHand, nextGroups, jokerId);
  return moves.length ? { entry, hand: nextHand, moves } : null;
}
