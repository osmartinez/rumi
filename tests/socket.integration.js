import { test } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { once } from 'node:events';
import { createApp } from '../src/server/index.js';

const request = (socket, event, data) => new Promise((resolve, reject) => {
  socket.timeout(3000).emit(event, data, (err, reply) => err ? reject(err) : resolve(reply));
});
const waitFor = async predicate => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('No llegó el estado esperado.');
};

test('Dos navegadores sincronizan la mesa y reciben manos privadas', { timeout: 10000 }, async () => {
  const { server, io, room } = createApp({ pin: '1234' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const a = connect(url, { autoConnect: false, transports: ['websocket'] });
  const b = connect(url, { autoConnect: false, transports: ['websocket'] });
  let va, vb;
  a.on('state', s => { va = s; });
  b.on('state', s => { vb = s; });
  try {
    const connected = Promise.all([once(a, 'connect'), once(b, 'connect')]);
    a.connect(); b.connect(); await connected;
    assert.ok((await request(a, 'join', { name: 'Ana', pin: '1234' })).ok);
    assert.ok((await request(b, 'join', { name: 'Luis', pin: '1234' })).ok);
    await waitFor(() => va?.players.length === 2 && vb?.players.length === 2);
    assert.equal((await request(b, 'command', { type: 'start', revision: vb.revision })).ok, false);
    assert.ok((await request(a, 'command', { type: 'start', revision: va.revision })).ok);
    await waitFor(() => va?.game && vb?.game);
    assert.equal(va.game.hand.length, 13);
    assert.equal(vb.game.hand.length, 13);
    assert.ok(va.game.hand.every(c => !vb.game.hand.some(x => x.id === c.id)));
    assert.equal(va.game.stock, undefined);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok((await request(a, 'command', { type: 'action', revision: va.revision, action: { type: 'draw', source: 'stock' } })).ok);
    await waitFor(() => va.game.hand.length === 14 && vb.players.find(p => p.id === va.me).count === 14);
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok((await request(a, 'command', { type: 'action', revision: va.revision, action: { type: 'discard', id: va.game.hand[0].id } })).ok);
    await waitFor(() => va.game.turn === vb.me && vb.game.turn === vb.me);
  } finally {
    a.disconnect(); b.disconnect(); room.close();
    await new Promise(resolve => io.close(resolve));
  }
});
