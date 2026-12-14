import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../src/server/room.js';

const cmd = (room, socket, type, extra = {}) => room.command(socket, { revision: room.revision, type, ...extra });

test('Sala única: anfitrión, humanos, IA, límite de plazas, privacidad', () => {
  const room = new Room({ pin: '1234', botDelay: 100000 });
  try {
    assert.throws(() => room.join('x', { name: 'X', pin: 'wrong' }));
    const a = room.join('a', { name: 'Ana', pin: '1234' }); room.changed();
    const b = room.join('b', { name: 'Luis', pin: '1234' }); room.changed();
    assert.equal(room.hostId, a.id);
    assert.throws(() => cmd(room, 'b', 'start'));
    cmd(room, 'a', 'addBot'); cmd(room, 'a', 'addBot');
    assert.throws(() => room.join('c', { name: 'C', pin: '1234' }));
    cmd(room, 'a', 'start');
    const va = room.view('a'), vb = room.view('b');
    assert.equal(va.game.hand.length, 13);
    assert.equal(vb.game.hand.length, 13);
    assert.ok(va.game.hand.every(c => !vb.game.hand.some(x => x.id === c.id)));
    assert.ok(va.players.every(p => !('hand' in p) && !('token' in p) && !('socketId' in p)));
    assert.equal(va.game.stock, undefined);
    assert.throws(() => cmd(room, 'b', 'action', { action: { type: 'draw', source: 'stock' } }));
    cmd(room, 'a', 'action', { action: { type: 'draw', source: 'stock' } });
    assert.equal(room.view('a').game.drawnId, room.game.drawnId);
    assert.equal(room.view('b').game.drawnId, null);
    assert.throws(() => room.command('a', { revision: va.revision, type: 'action', action: { type: 'discard', id: va.game.hand[0].id } }));
    room.disconnect('a');
    assert.equal(room.hostId, b.id);
    const recovered = room.join('a2', { token: a.token }); room.changed();
    assert.equal(recovered.id, a.id);
    assert.equal(room.view('a2').game.hand.length, 14);
    assert.throws(() => room.join('intruder', { token: a.token }));
    cmd(room, 'b', 'lobby');
    assert.equal(room.game, null);
  } finally { room.close(); }
});

test('La IA juega cuando se desconecta un jugador y conserva la sesión', async () => {
  const room = new Room({ botDelay: 5 });
  try {
    const a = room.join('a', { name: 'Ana' }); room.changed();
    room.join('b', { name: 'Luis' }); room.changed();
    cmd(room, 'a', 'start');
    room.disconnect('a');
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(room.game.turn, 1);
    room.join('a2', { token: a.token }); room.changed();
    assert.equal(room.view('a2').me, a.id);
  } finally { room.close(); }
});
