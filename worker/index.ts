import { constantTimeEqual, resolveRequestUser, WorkerEnv } from './auth';
import { getLeaderboard, getUser, getUserHistory, recordMatch } from './db';
import { secureRandomInt } from './ludoEngine';
import { LudoRoom } from './ludoRoom';
import { handleTelegramWebhook } from './telegramBot';

export { LudoRoom };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_ALPHABET[secureRandomInt(0, ROOM_ALPHABET.length - 1)];
  }
  return code;
}

function jsonError(message: string, status = 400): Response {
  return Response.json({ detail: message }, { status });
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Health check
    if (pathname === '/api/health' && request.method === 'GET') {
      return Response.json({
        ok: true,
        runtime: 'cloudflare-workers',
        bot_username: env.BOT_USERNAME || '',
        miniapp_short_name: env.MINIAPP_SHORT_NAME || '',
      });
    }

    // 2. Telegram Bot Webhook
    if (pathname === '/telegram/webhook' && request.method === 'POST') {
      if (env.WEBHOOK_SECRET) {
        const headerToken = request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
        if (!constantTimeEqual(headerToken, env.WEBHOOK_SECRET)) {
          return jsonError('Invalid webhook secret', 401);
        }
      }
      return handleTelegramWebhook(request, env);
    }

    // One-click webhook registration helper (protected by WEBHOOK_SECRET)
    if (pathname === '/telegram/setup-webhook' && request.method === 'POST') {
      if (!env.BOT_TOKEN) return jsonError('BOT_TOKEN تنظیم نشده است.', 500);
      if (env.WEBHOOK_SECRET) {
        const provided = request.headers.get('X-Setup-Secret') ?? '';
        if (!constantTimeEqual(provided, env.WEBHOOK_SECRET)) {
          return jsonError('Unauthorized', 401);
        }
      }
      const webhookUrl = `${url.origin}/telegram/webhook`;
      const tgRes = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: env.WEBHOOK_SECRET || undefined,
          allowed_updates: ['message', 'inline_query'],
        }),
      });
      const result = await tgRes.json();
      return Response.json({ webhook_url: webhookUrl, telegram: result });
    }

    // 3. Leaderboard (public)
    if (pathname === '/api/leaderboard' && request.method === 'GET') {
      const limit = Number.parseInt(url.searchParams.get('limit') ?? '30', 10) || 30;
      const leaderboard = await getLeaderboard(env.DB, limit);
      return Response.json({ leaderboard });
    }

    // 4. Get room state (public)
    const getRoomMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{4,12})$/);
    if (getRoomMatch && request.method === 'GET') {
      const code = getRoomMatch[1].toUpperCase();
      const stub = env.LUDO_ROOM.getByName(code);
      const room = await stub.getRoomState();
      if (!room) return jsonError('اتاق پیدا نشد.', 404);
      return Response.json({ room });
    }

    // 5. Authenticated REST endpoints
    if (pathname.startsWith('/api/')) {
      let user;
      try {
        user = await resolveRequestUser(request, env, false);
      } catch (err) {
        return jsonError(err instanceof Error ? err.message : 'احراز هویت ناموفق بود.', 401);
      }

      if (pathname === '/api/me' && request.method === 'GET') {
        const profile = await getUser(env.DB, user.tg_id);
        return Response.json({
          user: profile,
          config: {
            bot_username: env.BOT_USERNAME || 'ludo_miniapp_bot',
            miniapp_short_name: env.MINIAPP_SHORT_NAME || '',
          },
        });
      }

      if (pathname === '/api/history' && request.method === 'GET') {
        const limit = Number.parseInt(url.searchParams.get('limit') ?? '20', 10) || 20;
        const history = await getUserHistory(env.DB, user.tg_id, limit);
        return Response.json({ history });
      }

      if (pathname === '/api/matches/offline' && request.method === 'POST') {
        const body = (await request.json().catch(() => null)) as {
          mode?: string;
          players?: Array<{
            display_name: string;
            color: string;
            rank: number;
            captures?: number;
            is_bot?: boolean;
            is_self?: boolean;
          }>;
        } | null;

        if (!body?.players || body.players.length < 2 || body.players.length > 4) {
          return jsonError('تعداد بازیکنان نامعتبر است.', 400);
        }

        const summary = body.players.map((p) => ({
          tg_id: p.is_self ? user.tg_id : null,
          display_name: p.display_name,
          color: p.color,
          rank: p.rank,
          captures: p.captures ?? 0,
          is_bot: Boolean(p.is_bot),
        }));

        const matchId = await recordMatch(env.DB, 'LOCAL', body.mode || 'ai', summary);
        const updated = await getUser(env.DB, user.tg_id);
        return Response.json({ match_id: matchId, user: updated });
      }

      if (pathname === '/api/rooms' && request.method === 'POST') {
        const body = (await request.json().catch(() => ({}))) as { max_players?: number };
        const maxPlayers = Number(body.max_players ?? 4);

        for (let attempt = 0; attempt < 5; attempt++) {
          const code = generateRoomCode(6);
          const stub = env.LUDO_ROOM.getByName(code);
          const created = await stub.createRoom(code, maxPlayers, {
            userId: user.user_id,
            tgId: user.tg_id,
            name: user.display_name,
            avatar: user.photo_url,
          });
          if (created.ok && created.room) {
            return Response.json({ room: created.room });
          }
        }
        return jsonError('خطا در ساخت کد اتاق، لطفاً دوباره تلاش کنید.', 500);
      }

      const joinMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{4,12})\/join$/);
      if (joinMatch && request.method === 'POST') {
        const code = joinMatch[1].toUpperCase();
        const stub = env.LUDO_ROOM.getByName(code);
        const joined = await stub.joinRoom({
          userId: user.user_id,
          tgId: user.tg_id,
          name: user.display_name,
          avatar: user.photo_url,
        });
        if (!joined.ok || !joined.room) {
          return jsonError(joined.error ?? 'ورود به اتاق ناموفق بود.', 400);
        }
        return Response.json({ room: joined.room });
      }

      return jsonError('مسیر API یافت نشد.', 404);
    }

    // 6. WebSocket room connection -> Durable Object
    const wsMatch = pathname.match(/^\/ws\/room\/([A-Za-z0-9]{4,12})$/);
    if (wsMatch) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonError('Expected WebSocket upgrade', 426);
      }

      let user;
      try {
        user = await resolveRequestUser(request, env, true);
      } catch (err) {
        return jsonError(err instanceof Error ? err.message : 'احراز هویت ناموفق بود.', 401);
      }

      const code = wsMatch[1].toUpperCase();
      const stub = env.LUDO_ROOM.getByName(code);
      const headers = new Headers(request.headers);
      headers.set('X-Room-User-Id', user.user_id);
      headers.set('X-Room-Tg-Id', String(user.tg_id));
      headers.set('X-Room-User-Name', encodeURIComponent(user.display_name));
      headers.set('X-Room-User-Avatar', encodeURIComponent(user.photo_url));

      return stub.fetch(new Request(request.url, { headers }));
    }

    // 7. Static Assets fallback (React SPA)
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<WorkerEnv>;
