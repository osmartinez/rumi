export const SUITS = ['oro', 'copa', 'espada', 'basto'];
export const LABELS = { oro: 'Oros', copa: 'Copas', espada: 'Espadas', basto: 'Bastos', joker: 'Comodín' };
export const MAX_RANK = 13;
export const RANK_LABELS = Object.freeze({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' });
export const rankLabel = rank => RANK_LABELS[rank] ?? String(rank);
export const isJoker = card => card?.s === 'joker';
export const cardName = card => isJoker(card) ? 'Comodín' : `${rankLabel(card.r)} de ${LABELS[card.s].toLowerCase()}`;

export function shuffle(cards, random = Math.random) {
  const result = [...cards];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function createDeck(random = Math.random) {
  const cards = [];
  for (let deck = 0; deck < 2; deck++) {
    for (const s of SUITS) {
      for (let r = 1; r <= MAX_RANK; r++) cards.push({ id: cards.length, s, r });
    }
    for (let j = 0; j < 2; j++) cards.push({ id: cards.length, s: 'joker', r: 0 });
  }
  return shuffle(cards, random);
}

export function compareHand(a, b, mode = 'rank') {
  const jokers = Number(isJoker(b)) - Number(isJoker(a));
  const suits = SUITS.indexOf(a.s) - SUITS.indexOf(b.s);
  return jokers || (mode === 'suit' ? suits || b.r - a.r : b.r - a.r || suits) || a.id - b.id;
}
