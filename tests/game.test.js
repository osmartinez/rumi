import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeck, compareHand } from '../src/game/cards.js';
import { newMeld, extendMeld, exchangeJoker, isClosed, jokerValue } from '../src/game/melds.js';
import { createGame, applyAction, RuleError } from '../src/game/engine.js';
import { playBot } from '../src/game/ai.js';

const card = (id, r, s = 'oro') => ({ id, r, s });
const seats = Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
function allCards(g) { return [...g.stock, ...g.discard, ...g.players.flatMap(p => p.hand), ...g.groups.flatMap(x => x.cards)]; }

test('Dos barajas completas, cuatro comodines y 13 cartas iniciales', () => {
  const deck = createDeck();
  assert.equal(deck.length, 108);
  assert.equal(new Set(deck.map(c => c.id)).size, 108);
  assert.equal(deck.filter(c => c.s === 'joker').length, 4);
  const g = createGame(seats);
  assert.deepEqual(g.players.map(p => p.hand.length), [13, 13, 13, 13]);
  assert.equal(g.stock.length, 55);
});
test('Orden de mano: comodines a la izquierda, números descendentes', () => {
  const hand = [card(1, 1), card(2, 12), card(3, 0, 'joker'), card(4, 6), card(5, 0, 'joker')];
  assert.deepEqual(hand.sort(compareHand).map(c => c.r), [0, 0, 12, 6, 1]);
});
test('Tríos de palos distintos y escaleras válidas', () => {
  assert.equal(newMeld([card(0, 5), card(1, 5, 'copa'), card(2, 5, 'basto')]).kind.type, 'set');
  assert.equal(newMeld([card(0, 5), card(1, 5), card(2, 5, 'basto')]), null);
  assert.equal(newMeld([card(0, 12), card(1, 1), card(2, 2)]), null);
  assert.equal(newMeld([card(0, 7), card(1, 8), card(2, 9)]).kind.start, 7);
});
test('Sustituir un comodín o prolongar conservando su posición', () => {
  const j = card(30, 0, 'joker');
  const group = newMeld([card(4, 4), card(5, 5), j, card(7, 7)]);
  const six = card(6, 6);
  assert.equal(extendMeld(group, [six]), null);
  assert.deepEqual(exchangeJoker(group, six, j.id).cards.map(c => c.r), [4, 5, 6, 7]);
  assert.equal(extendMeld(group, [six], true), null);
  assert.deepEqual(extendMeld(group, [card(8, 8)]).cards.map(c => c.r), [4, 5, 0, 7, 8]);
  assert.equal(exchangeJoker(group, card(20, 6, 'copa'), j.id), null);
});
test('No mover un comodín cuando el cuarteto ya está lleno', () => {
  const j = card(30, 0, 'joker');
  const group = newMeld([card(1, 7), card(2, 7, 'copa'), card(3, 7, 'espada'), j]);
  const replacement = card(4, 7, 'basto');
  assert.equal(extendMeld(group, [replacement], true), null);
  assert.ok(exchangeJoker(group, replacement, j.id));
});
test('El servidor rechaza turno ajeno, robo doble y cartas ajenas', () => {
  const g = createGame(seats);
  assert.throws(() => applyAction(g, 'p1', { type: 'draw', source: 'stock' }), RuleError);
  assert.throws(() => applyAction(g, 'p0', { type: 'discard', id: g.players[0].hand[0].id }), RuleError);
  applyAction(g, 'p0', { type: 'draw', source: 'stock' });
  assert.throws(() => applyAction(g, 'p0', { type: 'draw', source: 'stock' }), RuleError);
  assert.throws(() => applyAction(g, 'p0', { type: 'discard', id: g.players[1].hand[0].id }), RuleError);
  const id = g.players[0].hand[0].id;
  assert.throws(() => applyAction(g, 'p0', { type: 'meld', ids: [id, id, id] }), RuleError);
  applyAction(g, 'p0', { type: 'discard', id });
  assert.equal(g.turn, 1);
  assert.equal(g.phase, 'draw');
});
test('Recuperación real mantiene cantidad de cartas y deja el comodín en mano', () => {
  const j = card(30, 0, 'joker');
  const group = newMeld([card(4, 4), card(5, 5), j, card(7, 7)]);
  const g = { players: [{ id: 'a', name: 'A', hand: [card(6, 6)] }], turn: 0, groups: [group], phase: 'play', winner: null, log: [] };
  applyAction(g, 'a', { type: 'joker', target: 0, id: 6, jokerId: 30, choice: 'take' });
  assert.deepEqual(g.players[0].hand, [j]);
  assert.equal(g.winner, null);
  assert.equal(g.requiredJokerId, j.id);
  assert.throws(() => applyAction(g, 'a', { type: 'discard', id: j.id }), RuleError);
  applyAction(g, 'a', { type: 'meld', target: 0, ids: [j.id] });
  assert.equal(g.requiredJokerId, null);
  assert.equal(g.winner, 0);
});
test('100 partidas simuladas: conservación de cartas y combinaciones', () => {
  let finished = 0;
  for (let i = 0; i < 100; i++) {
    const g = createGame(seats.slice(0, 2 + i % 3));
    for (let turn = 0; turn < 500 && g.winner === null; turn++) {
      playBot(g);
      const cards = allCards(g);
      assert.equal(cards.length, 108);
      assert.equal(new Set(cards.map(c => c.id)).size, 108);
      for (const group of g.groups) {
        assert.ok(newMeld(group.cards));
        if (group.kind.type === 'run') group.cards.forEach((c, i) => assert.ok(c.s === 'joker' || c.s === group.kind.suit && c.r === group.kind.start + i));
      }
    }
    if (g.winner !== null) { finished++; assert.equal(g.players[g.winner].hand.length, 0); }
  }
  assert.ok(finished >= 95, `${finished}/100 partidas terminadas`);
});

function fixture(groups, hand) {
  return { stock: [], discard: [], players: [{ id: 'a', name: 'A', hand }], turn: 0, groups, phase: 'play', winner: null, log: [], drawnId: null, requiredJokerId: null };
}

test('Comodín en el extremo: sustituir por su valor o prolongar sin moverlo', () => {
  const j = card(30, 0, 'joker');
  const group = newMeld([card(4, 4), card(5, 5), j]);
  assert.equal(group.kind.start, 3);
  assert.deepEqual(jokerValue(group, j.id), { r: 3, s: 'oro' });
  assert.deepEqual(extendMeld(group, [card(2, 2)]).cards.map(c => c.r), [2, 0, 4, 5]);
  assert.ok(exchangeJoker(group, card(3, 3), j.id));
  assert.equal(extendMeld(group, [card(3, 3)]), null);
});

test('Cuarteto de tres seises y comodín: se cierra, obliga a reutilizar y no admite más cartas', () => {
  const j = card(30, 0, 'joker');
  const group = newMeld([card(1, 6), card(2, 6, 'copa'), card(3, 6, 'espada'), j]);
  const natural = card(4, 6, 'basto');
  const a = card(7, 8), b = card(8, 9), extra = card(9, 12);
  const g = fixture([group], [natural, a, b, extra]);
  assert.throws(() => applyAction(g, 'a', { type: 'joker', target: 0, id: natural.id, jokerId: j.id, choice: 'leave' }), RuleError);
  applyAction(g, 'a', { type: 'joker', target: 0, id: natural.id, jokerId: j.id, choice: 'take' });
  assert.ok(isClosed(g.groups[0]));
  assert.equal(extendMeld(g.groups[0], [extra]), null);
  assert.throws(() => applyAction(g, 'a', { type: 'discard', id: extra.id }), RuleError);
  assert.throws(() => applyAction(g, 'a', { type: 'meld', ids: [a.id, b.id, extra.id] }), RuleError);
  applyAction(g, 'a', { type: 'meld', ids: [j.id, a.id, b.id] });
  assert.equal(g.requiredJokerId, null);
  applyAction(g, 'a', { type: 'discard', id: extra.id });
  assert.equal(g.winner, 0);
});

test('Trío con comodín: conserva el palo asignado al ampliar', () => {
  const j = card(30, 0, 'joker');
  const group = newMeld([card(1, 6), card(2, 6, 'copa'), j]);
  assert.deepEqual(jokerValue(group, j.id), { r: 6, s: 'espada' });
  assert.equal(exchangeJoker(group, card(4, 6, 'basto'), j.id), null);
  const extended = extendMeld(group, [card(4, 6, 'basto')]);
  assert.deepEqual(jokerValue(extended, j.id), { r: 6, s: 'espada' });
  assert.ok(isClosed(exchangeJoker(extended, card(5, 6, 'espada'), j.id)));
});

test('No recuperar un comodín si no puede volver a jugarse', () => {
  const j = card(30, 0, 'joker');
  const group = newMeld([card(1, 6), card(2, 6, 'copa'), card(3, 6, 'espada'), j]);
  const g = fixture([group], [card(4, 6, 'basto')]);
  const before = structuredClone(g);
  assert.throws(() => applyAction(g, 'a', { type: 'joker', target: 0, id: 4, jokerId: j.id, choice: 'take' }), RuleError);
  assert.deepEqual(g, before);
});

test('Marca la carta robada de cualquiera de las pilas y la limpia al terminar el turno', () => {
  for (const source of ['stock', 'discard']) {
    const g = createGame(seats);
    const top = g[source].at(-1);
    applyAction(g, 'p0', { type: 'draw', source });
    assert.equal(g.drawnId, top.id);
    applyAction(g, 'p0', { type: 'discard', id: g.players[0].hand[0].id });
    assert.equal(g.drawnId, null);
  }
});

 test('Figuras J, Q, K forman escaleras y cuartetos, sin vuelta al as', () => {
  const run = newMeld([card(1, 10), card(2, 11), card(3, 12)]);
  assert.deepEqual(extendMeld(run, [card(4, 13)]).cards.map(c => c.r), [10, 11, 12, 13]);
  assert.equal(extendMeld(run, [card(5, 1)]), null);
  assert.equal(newMeld([card(1, 12), card(2, 13), card(3, 1)]), null);
  const j = card(30, 0, 'joker');
  const group = newMeld([card(1, 11), j, card(3, 13)]);
  assert.deepEqual(jokerValue(group, 30), {r: 12, s: 'oro'});
  assert.ok(exchangeJoker(group, card(4, 12), 30));
  assert.ok(isClosed(newMeld(['oro','copa','espada','basto'].map((s,i)=>card(i,13,s)))));
 });
