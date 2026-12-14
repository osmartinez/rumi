import { SUITS, LABELS, MAX_RANK, rankLabel } from '../src/game/cards.js';

export const SUIT_ICONS = Object.freeze({ oro: '🪙', copa: '🏆', espada: '⚔️', basto: '🪵', joker: '★' });

export function cardPresentation(card) {
  if (card.s === 'back') return { rank: '', icon: 'R', label: 'Reverso' };
  if (card.s === 'joker') return { rank: '★', icon: SUIT_ICONS.joker, label: LABELS.joker };
  if (!SUITS.includes(card.s) || !Number.isInteger(card.r) || card.r < 1 || card.r > MAX_RANK) throw new RangeError('Carta desconocida');
  return { rank: rankLabel(card.r), icon: SUIT_ICONS[card.s], label: LABELS[card.s] };
}

export function cardImagePath(card) {
  cardPresentation(card);
  if (card.s === 'back') return '/cards/back.png';
  if (card.s === 'joker') return `/cards/joker-${Number.isInteger(card.id) ? card.id % 2 : 0}.png`;
  return `/cards/${card.s}-${card.r}.png`;
}

export function cardFace(card, accessibleLabel, mode = 'simple') {
  const { rank, icon, label } = cardPresentation(card);
  const face = document.createElement('span');
  face.className = 'face';
  face.setAttribute('role', 'img');
  face.setAttribute('aria-label', accessibleLabel);
  for (const [className, text] of [['card-index', rank], ['card-symbol', icon], ['card-suit-label', label]]) {
    if (!text) continue;
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    node.setAttribute('aria-hidden', 'true');
    face.append(node);
  }
  if (mode === 'real') {
    const image = document.createElement('img');
    image.className = 'card-art';
    image.alt = '';
    image.draggable = false;
    image.setAttribute('aria-hidden', 'true');
    image.addEventListener('load', () => face.classList.add('real-face'), { once: true });
    image.addEventListener('error', () => { face.classList.remove('real-face'); image.remove(); }, { once: true });
    face.append(image);
    image.src = cardImagePath(card);
  }
  return face;
}
