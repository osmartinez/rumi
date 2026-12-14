import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardPresentation, cardImagePath, SUIT_ICONS } from '../public/card-art.js';
import { SUITS, MAX_RANK, rankLabel } from '../src/game/cards.js';

test('Las 52 cartas muestran valores y palos correctos, sin imágenes', () => {
  const cards = SUITS.flatMap(s => Array.from({ length: MAX_RANK }, (_, i) => ({ s, r: i + 1 })));
  const faces = cards.map(cardPresentation);
  assert.equal(new Set(faces.map(({rank, icon}) => `${rank}:${icon}`)).size, 52);
  for (const card of cards) {
    assert.equal(cardPresentation(card).rank, rankLabel(card.r));
    assert.equal(cardPresentation(card).icon, SUIT_ICONS[card.s]);
  }
  assert.deepEqual([1, 10, 11, 12, 13].map(rankLabel), ['A', '10', 'J', 'Q', 'K']);
  assert.equal(cardPresentation({ s: 'joker' }).icon, '★');
  assert.equal(cardPresentation({ s: 'back' }).icon, 'R');
  assert.throws(() => cardPresentation({ s: 'oro', r: 14 }), RangeError);
});

 test('Las 52 cartas reales, los comodines y el reverso tienen PNG locales', () => {
  const cards = SUITS.flatMap(s => Array.from({ length: MAX_RANK }, (_, i) => ({ s, r: i + 1 })));
  cards.push({ s: 'joker', id: 0 }, { s: 'joker', id: 1 }, { s: 'back' });
  const paths = cards.map(cardImagePath);
  assert.equal(new Set(paths).size, 55);
  for (const path of paths) {
    const bytes = readFileSync(new URL('../public' + path, import.meta.url));
    assert.equal(bytes.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
  }
});
