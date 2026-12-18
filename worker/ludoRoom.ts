import { DurableObject } from 'cloudflare:workers';
import { recordMatch } from './db';
import {
  applyMoveToken,
  applyRollDice,
  chooseAiMove,
  createGameState,
  LudoGameState,
  PlayerState,
  SEAT_COLORS_BY_COUNT,
  secureRandomInt,
} from './ludoEngine';

const BOT_NAMES = ['ربات آلفا 🤖', 'ربات سینا 🤖', 'ربات کیان 🤖', 'ربات آرش 🤖'];

export interface LobbyPlayer {
  user_id: string;
  tg_id: number | null;
  name: string;
  avatar: string;
  is_bot: boolean;
  connected: boolean;
}

export interface PersistedRoom {
  code: string;
  host_id: string;
  max_players: number;
  status: 'waiting' | 'playing' | 'finished';
  lobby_players: LobbyPlayer[];
  game: LudoGameState | null;
  match_recorded: boolean;
  created_at: number;
}

interface SocketAttachment {
  userId: string;
  tgId: number | null;
  name: string;
  avatar: string;
}

export interface PublicRoomResponse {
  code: string;
  host_id: string;
  max_players: number;
  status: 'waiting' | 'playing' | 'finished';
  lobby_players: LobbyPlayer[];
  game: LudoGameState | null;
}

export class LudoRoom extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS room_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          data TEXT NOT NULL
        )
      `);
    });
  }

  private loadRoom(): PersistedRoom | null {
    const rows = this.ctx.storage.sql
      .exec<{ data: string }>('SELECT data FROM room_state WHERE id = 1')
      .toArray();
    if (rows.length === 0) return null;
    return JSON.parse(rows[0].data) as PersistedRoom;
  }

  private saveRoom(room: PersistedRoom): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO room_state (id, data) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET data = excluded.data`,
      JSON.stringify(room)
    );
  }

  private toPublic(room: PersistedRoom): PublicRoomResponse {
    return {
      code: room.code,
      host_id: room.host_id,
      max_players: room.max_players,
      status: room.status,
      lobby_players: room.lobby_players,
      game: room.game,
    };
  }

  private broadcast(payload: Record<string, unknown>): void {
    const serialized = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(serialized);
      } catch {
        // Ignore broken sockets; webSocketClose cleans up
      }
    }
  }

  private async scheduleBotAlarmIfNeeded(room: PersistedRoom): Promise<void> {
    if (
      room.status === 'playing' &&
      room.game &&
      room.game.turn_phase !== 'finished' &&
      room.game.players[room.game.current_turn_idx]?.is_bot
    ) {
      await this.ctx.storage.setAlarm(Date.now() + 750);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private async finalizeIfGameOver(room: PersistedRoom): Promise<void> {
    if (!room.game || room.game.turn_phase !== 'finished') return;
    room.status = 'finished';
    if (!room.match_recorded) {
      room.match_recorded = true;
      this.saveRoom(room);
      const summary = room.game.players.map((p) => ({
        tg_id: p.tg_id,
        display_name: p.name,
        color: p.color,
        rank: p.finished_rank ?? room.game!.players.length,
        captures: p.captures,
        is_bot: p.is_bot,
      }));
      try {
        await recordMatch(this.env.DB, room.code, 'online', summary);
      } catch (err) {
        console.error(
          JSON.stringify({
            event: 'record_online_match_failed',
            room_code: room.code,
            error: err instanceof Error ? err.message : String(err),
          })
        );
      }
    } else {
      this.saveRoom(room);
    }
    await this.ctx.storage.deleteAlarm();
  }

  // RPC: create a new room
  async createRoom(
    code: string,
    maxPlayers: number,
    host: { userId: string; tgId: number; name: string; avatar: string }
  ): Promise<{ ok: boolean; room?: PublicRoomResponse; error?: string }> {
    const existing = this.loadRoom();
    if (existing) {
      return { ok: false, error: 'کد اتاق تکراری است، دوباره تلاش کنید.' };
    }

    const clamped = Math.max(2, Math.min(4, maxPlayers));
    const room: PersistedRoom = {
      code,
      host_id: host.userId,
      max_players: clamped,
      status: 'waiting',
      lobby_players: [
        {
          user_id: host.userId,
          tg_id: host.tgId,
          name: host.name,
          avatar: host.avatar,
          is_bot: false,
          connected: true,
        },
      ],
      game: null,
      match_recorded: false,
      created_at: Date.now(),
    };

    this.saveRoom(room);
    return { ok: true, room: this.toPublic(room) };
  }

  // RPC: read current room state
  async getRoomState(): Promise<PublicRoomResponse | null> {
    const room = this.loadRoom();
    return room ? this.toPublic(room) : null;
  }

  // RPC: join existing room
  async joinRoom(player: {
    userId: string;
    tgId: number;
    name: string;
    avatar: string;
  }): Promise<{ ok: boolean; room?: PublicRoomResponse; error?: string }> {
    const room = this.loadRoom();
    if (!room) {
      return { ok: false, error: 'اتاق مورد نظر پیدا نشد.' };
    }

    const existing = room.lobby_players.find((p) => p.user_id === player.userId);
    if (existing) {
      existing.connected = true;
      existing.name = player.name;
      if (player.avatar) existing.avatar = player.avatar;
      if (room.game) {
        const gp = room.game.players.find((p) => p.user_id === player.userId);
        if (gp) gp.connected = true;
      }
      this.saveRoom(room);
      this.broadcast({ type: 'room_state', room: this.toPublic(room) });
      return { ok: true, room: this.toPublic(room) };
    }

    if (room.status !== 'waiting') {
      return { ok: false, error: 'این بازی قبلاً شروع شده است.' };
    }
    if (room.lobby_players.length >= room.max_players) {
      return { ok: false, error: 'ظرفیت اتاق تکمیل است.' };
    }

    room.lobby_players.push({
      user_id: player.userId,
      tg_id: player.tgId,
      name: player.name,
      avatar: player.avatar,
      is_bot: false,
      connected: true,
    });
    this.saveRoom(room);
    this.broadcast({ type: 'room_state', room: this.toPublic(room) });
    return { ok: true, room: this.toPublic(room) };
  }

  // WebSocket upgrade handler (Hibernatable WebSockets API)
  async fetch(request: Request): Promise<Response> {
    const upgradeHeader = request.headers.get('Upgrade');
    if (upgradeHeader?.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket upgrade', { status: 426 });
    }

    const userId = request.headers.get('X-Room-User-Id') ?? '';
    const tgIdRaw = request.headers.get('X-Room-Tg-Id') ?? '';
    const tgId = Number.isFinite(Number(tgIdRaw)) && tgIdRaw !== '' ? Number(tgIdRaw) : null;
    const name = decodeURIComponent(request.headers.get('X-Room-User-Name') ?? 'بازیکن');
    const avatar = decodeURIComponent(request.headers.get('X-Room-User-Avatar') ?? '');

    const room = this.loadRoom();
    if (!room) {
      return new Response('اتاق مورد نظر وجود ندارد.', { status: 404 });
    }

    // Ensure player is joined or allowed to join
    const joinRes = await this.joinRoom({
      userId,
      tgId: tgId ?? 0,
      name,
      avatar,
    });
    if (!joinRes.ok) {
      return new Response(joinRes.error ?? 'امکان ورود به اتاق وجود ندارد.', { status: 403 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    const attachment: SocketAttachment = { userId, tgId, name, avatar };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);

    // Send latest state to everyone including the newly connected socket
    const freshRoom = this.loadRoom();
    if (freshRoom) {
      this.broadcast({ type: 'room_state', room: this.toPublic(freshRoom) });
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    if (!attachment) return;

    let data: Record<string, unknown>;
    try {
      data = JSON.parse(message) as Record<string, unknown>;
    } catch {
      return;
    }

    const action = String(data.action ?? '');
    if (action === 'ping') {
      ws.send(JSON.stringify({ type: 'pong' }));
      return;
    }

    const room = this.loadRoom();
    if (!room) {
      ws.send(JSON.stringify({ type: 'error', message: 'اتاق پیدا نشد.' }));
      return;
    }

    try {
      if (action === 'add_bot') {
        if (room.host_id !== attachment.userId) throw new Error('فقط سازنده اتاق می‌تواند ربات اضافه کند.');
        if (room.status !== 'waiting') throw new Error('بازی قبلاً شروع شده است.');
        if (room.lobby_players.length >= room.max_players) throw new Error('ظرفیت اتاق پر است.');

        const botCount = room.lobby_players.filter((p) => p.is_bot).length;
        room.lobby_players.push({
          user_id: `bot_${room.code}_${botCount + 1}_${secureRandomInt(100, 999)}`,
          tg_id: null,
          name: BOT_NAMES[botCount % BOT_NAMES.length],
          avatar: '',
          is_bot: true,
          connected: true,
        });
        this.saveRoom(room);
        this.broadcast({ type: 'room_state', room: this.toPublic(room) });
      } else if (action === 'remove_bot') {
        if (room.host_id !== attachment.userId) throw new Error('فقط سازنده اتاق می‌تواند ربات را حذف کند.');
        if (room.status !== 'waiting') throw new Error('بازی قبلاً شروع شده است.');
        const botId = String(data.bot_id ?? '');
        room.lobby_players = room.lobby_players.filter((p) => !(p.is_bot && p.user_id === botId));
        this.saveRoom(room);
        this.broadcast({ type: 'room_state', room: this.toPublic(room) });
      } else if (action === 'start_game') {
        if (room.host_id !== attachment.userId) throw new Error('فقط سازنده اتاق می‌تواند بازی را شروع کند.');
        if (room.status !== 'waiting') throw new Error('بازی قبلاً شروع شده است.');
        if (room.lobby_players.length < 2) throw new Error('حداقل ۲ بازیکن (یا ربات) برای شروع بازی نیاز است.');

        const colors = SEAT_COLORS_BY_COUNT[room.lobby_players.length];
        const gamePlayers: PlayerState[] = room.lobby_players.map((lp, idx) => ({
          color: colors[idx],
          user_id: lp.user_id,
          tg_id: lp.tg_id,
          name: lp.name,
          avatar: lp.avatar,
          is_bot: lp.is_bot,
          connected: lp.connected,
          tokens: [-1, -1, -1, -1],
          captures: 0,
          finished_rank: null,
        }));

        room.game = createGameState(gamePlayers);
        room.status = 'playing';
        room.match_recorded = false;
        this.saveRoom(room);
        this.broadcast({ type: 'room_state', room: this.toPublic(room) });
        await this.scheduleBotAlarmIfNeeded(room);
      } else if (action === 'restart_room') {
        if (room.host_id !== attachment.userId) throw new Error('فقط میزبان می‌تواند بازی جدید را شروع کند.');
        room.status = 'waiting';
        room.game = null;
        room.match_recorded = false;
        this.saveRoom(room);
        await this.ctx.storage.deleteAlarm();
        this.broadcast({ type: 'room_state', room: this.toPublic(room) });
      } else if (action === 'roll') {
        if (!room.game || room.status !== 'playing') throw new Error('بازی فعال نیست.');
        const event = applyRollDice(room.game, attachment.userId);
        this.saveRoom(room);
        this.broadcast({ type: 'game_event', event, room: this.toPublic(room) });
        await this.finalizeIfGameOver(room);
        await this.scheduleBotAlarmIfNeeded(room);
      } else if (action === 'move') {
        if (!room.game || room.status !== 'playing') throw new Error('بازی فعال نیست.');
        const tokenIndex = Number(data.token_index ?? -1);
        const event = applyMoveToken(room.game, attachment.userId, tokenIndex);
        this.saveRoom(room);
        await this.finalizeIfGameOver(room);
        this.broadcast({ type: 'game_event', event, room: this.toPublic(room) });
        await this.scheduleBotAlarmIfNeeded(room);
      } else if (action === 'reaction') {
        const text = String(data.text ?? '').trim().slice(0, 40);
        if (text) {
          this.broadcast({
            type: 'reaction',
            user_id: attachment.userId,
            name: attachment.name,
            text,
          });
        }
      } else if (action === 'leave') {
        this.handlePlayerLeave(room, attachment.userId);
        ws.close(1000, 'Left room');
      }
    } catch (err) {
      ws.send(
        JSON.stringify({
          type: 'error',
          message: err instanceof Error ? err.message : 'عملیات ناموفق بود.',
        })
      );
    }
  }

  private handlePlayerLeave(room: PersistedRoom, userId: string): void {
    if (room.status === 'waiting') {
      room.lobby_players = room.lobby_players.filter((p) => p.user_id !== userId);
      const remainingHumans = room.lobby_players.filter((p) => !p.is_bot);
      if (remainingHumans.length > 0 && room.host_id === userId) {
        room.host_id = remainingHumans[0].user_id;
      }
    } else if (room.game) {
      const gp = room.game.players.find((p) => p.user_id === userId);
      if (gp) gp.connected = false;
    }
    this.saveRoom(room);
    this.broadcast({ type: 'room_state', room: this.toPublic(room) });
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    if (!attachment) return;
    const room = this.loadRoom();
    if (!room) return;

    // Check if the same user still has another open socket
    const stillConnected = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const att = other.deserializeAttachment() as SocketAttachment | null;
      return att?.userId === attachment.userId;
    });

    if (!stillConnected) {
      const lp = room.lobby_players.find((p) => p.user_id === attachment.userId);
      if (lp) lp.connected = false;
      if (room.game) {
        const gp = room.game.players.find((p) => p.user_id === attachment.userId);
        if (gp) gp.connected = false;
      }
      this.saveRoom(room);
      this.broadcast({ type: 'room_state', room: this.toPublic(room) });
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  // Alarm handler executes one AI bot step cleanly across hibernation
  async alarm(): Promise<void> {
    const room = this.loadRoom();
    if (!room || !room.game || room.status !== 'playing') return;

    const current = room.game.players[room.game.current_turn_idx];
    if (!current?.is_bot) return;

    try {
      if (room.game.turn_phase === 'roll') {
        const event = applyRollDice(room.game, current.user_id);
        this.saveRoom(room);
        this.broadcast({ type: 'game_event', event, room: this.toPublic(room) });
      } else if (room.game.turn_phase === 'move') {
        const chosen = chooseAiMove(room.game);
        const event = applyMoveToken(room.game, current.user_id, chosen);
        this.saveRoom(room);
        await this.finalizeIfGameOver(room);
        this.broadcast({ type: 'game_event', event, room: this.toPublic(room) });
      }
      await this.scheduleBotAlarmIfNeeded(room);
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'bot_alarm_error',
          room_code: room.code,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }
}
