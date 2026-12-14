import { randomUUID } from 'node:crypto';
import { createGame, applyAction, RuleError } from '../game/engine.js';
import { playBot } from '../game/ai.js';

export const ROOM = 'mesa-unica';
const requireRoom = (valid, message) => { if (!valid) throw new RuleError(message); };

export class Room {
  constructor({ pin = '', botDelay = 800, notify = () => {} } = {}) {
    this.pin = pin;
    this.botDelay = botDelay;
    this.notify = notify;
    this.seats = [];
    this.game = null;
    this.hostId = null;
    this.revision = 0;
    this.timer = null;
  }

  join(socketId, { token, name, pin } = {}) {
    const previous = this.seats.find(s => !s.bot && s.token === token && token);
    if (previous) {
      requireRoom(!previous.socketId || previous.socketId === socketId, 'Esta sesión ya está conectada.');
      previous.socketId = socketId;
      this.electHost();
      return previous;
    }
    requireRoom(!this.pin || pin === this.pin, 'PIN incorrecto.');
    requireRoom(typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 24, 'Introduce un nombre de 1 a 24 caracteres.');
    if (this.game && !this.seats.some(s => s.socketId)) {
      this.game = null;
      this.seats = [];
      this.hostId = null;
    }
    requireRoom(!this.game, 'Hay una partida en curso. Espera a que se vuelva a la sala.');
    requireRoom(this.seats.length < 4, 'La sala está llena.');
    const seat = { id: randomUUID(), token: randomUUID(), name: name.trim(), socketId, bot: false };
    this.seats.push(seat);
    this.electHost();
    return seat;
  }

  electHost() {
    if (!this.seats.some(s => s.id === this.hostId && s.socketId)) this.hostId = this.seats.find(s => s.socketId)?.id ?? null;
  }

  disconnect(socketId) {
    const seat = this.seats.find(s => s.socketId === socketId);
    if (!seat) return;
    seat.socketId = null;
    if (!this.game) this.seats = this.seats.filter(s => s.id !== seat.id);
    if (!this.seats.some(s => s.socketId)) {
      clearTimeout(this.timer);
      this.timer = null;
      if (!this.game) this.seats = [];
    }
    this.electHost();
    this.changed();
  }

  member(socketId) {
    const seat = this.seats.find(s => s.socketId === socketId);
    requireRoom(seat, 'Debes entrar en la sala.');
    return seat;
  }

  command(socketId, message) {
    const seat = this.member(socketId);
    requireRoom(message && typeof message === 'object', 'Mensaje no válido.');
    requireRoom(message.revision === this.revision, 'La mesa ha cambiado. Inténtalo de nuevo.');
    const { type } = message;
    if (['start', 'lobby', 'addBot', 'removeBot'].includes(type)) {
      requireRoom(seat.id === this.hostId, 'Solo el anfitrión puede hacer esto.');
      if (type === 'lobby') {
        this.game = null;
        this.seats = this.seats.filter(s => s.bot || s.socketId);
      } else {
        requireRoom(!this.game, 'Primero vuelve a la sala.');
        if (type === 'start') this.game = createGame(this.seats);
        if (type === 'addBot') {
          requireRoom(this.seats.length < 4, 'No quedan plazas.');
          let n = 1;
          while (this.seats.some(s => s.name === `IA ${n}`)) n++;
          this.seats.push({ id: randomUUID(), name: `IA ${n}`, bot: true, socketId: null });
        }
        if (type === 'removeBot') {
          const bot = this.seats.find(s => s.id === message.id && s.bot);
          requireRoom(bot, 'No existe ese jugador IA.');
          this.seats = this.seats.filter(s => s.id !== bot.id);
        }
      }
    } else {
      requireRoom(this.game, 'La partida no ha comenzado.');
      applyAction(this.game, seat.id, message.action);
    }
    this.changed();
  }

  changed() {
    this.revision++;
    this.notify();
    this.schedule();
  }

  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    if (!this.game || this.game.winner !== null || !this.seats.some(s => s.socketId)) return;
    const current = this.seats.find(s => s.id === this.game.players[this.game.turn].id);
    if (current?.socketId) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      playBot(this.game);
      this.changed();
    }, this.botDelay);
  }

  view(socketId) {
    const seat = this.member(socketId);
    const players = this.seats.map(s => ({ id: s.id, name: s.name, bot: s.bot, connected: Boolean(s.socketId), count: this.game?.players.find(p => p.id === s.id)?.hand.length ?? 0 }));
    const game = this.game;
    return {
      revision: this.revision, me: seat.id, hostId: this.hostId, players,
      game: game ? {
        hand: game.players.find(p => p.id === seat.id).hand,
        groups: game.groups, stockCount: game.stock.length, discard: game.discard.at(-1) ?? null,
        discardCount: game.discard.length, turn: game.players[game.turn].id,
        drawnId: game.players[game.turn].id === seat.id ? game.drawnId : null,
        requiredJokerId: game.players[game.turn].id === seat.id ? game.requiredJokerId : null,
        phase: game.phase, winner: game.winner === null ? null : game.players[game.winner].id,
        log: game.log
      } : null
    };
  }

  close() { clearTimeout(this.timer); }
}
