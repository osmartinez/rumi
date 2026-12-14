import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { Room, ROOM } from './room.js';
import { RuleError } from '../game/engine.js';

export function createApp({ pin = process.env.ROOM_PIN || '', botDelay = 800 } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/game', express.static(fileURLToPath(new URL('../game/', import.meta.url))));
  app.use('/src/game', express.static(fileURLToPath(new URL('../game/', import.meta.url))));
  app.use(express.static(fileURLToPath(new URL('../../public/', import.meta.url))));
  const server = createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 8192 });
  const room = new Room({ pin, botDelay, notify: publish });

  function publish() {
    for (const seat of room.seats) {
      if (seat.socketId) io.to(seat.socketId).emit('state', room.view(seat.socketId));
    }
  }

  io.on('connection', socket => {
    let lastAction = 0;
    const handle = (ack, fn) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try { reply({ ok: true, ...fn() }); }
      catch (error) {
        if (!(error instanceof RuleError)) console.error(error);
        reply({ ok: false, error: error instanceof RuleError ? error.message : 'Error interno.' });
      }
    };
    socket.on('join', (data, ack) => handle(ack, () => {
      if (socket.rooms.has(ROOM)) return { token: room.member(socket.id).token };
      const seat = room.join(socket.id, data ?? {});
      socket.join(ROOM);
      room.changed();
      return { token: seat.token };
    }));
    socket.on('command', (data, ack) => handle(ack, () => {
      if (Date.now() - lastAction < 80) throw new RuleError('Demasiadas acciones seguidas.');
      lastAction = Date.now();
      room.command(socket.id, data);
      return {};
    }));
    socket.on('disconnect', () => room.disconnect(socket.id));
  });
  return { app, server, io, room };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { server } = createApp();
  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => console.log(`Rumi disponible en http://localhost:${port}`));
}
