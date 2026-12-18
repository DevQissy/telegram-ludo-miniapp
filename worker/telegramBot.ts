import { WorkerEnv } from './auth';

interface TelegramUpdate {
  message?: {
    chat: { id: number };
    text?: string;
  };
  inline_query?: {
    id: string;
    query?: string;
  };
}

async function telegramApi(botToken: string, method: string, payload: Record<string, unknown>): Promise<Response> {
  return fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function buildMiniAppUrl(origin: string, roomCode?: string): string {
  const base = origin.replace(/\/$/, '');
  return roomCode ? `${base}/?room=${encodeURIComponent(roomCode.toUpperCase())}` : base;
}

function buildDeepLink(env: WorkerEnv, startParam: string): string {
  const cleanBot = (env.BOT_USERNAME || 'ludo_miniapp_bot').replace(/^@/, '');
  const shortName = (env.MINIAPP_SHORT_NAME || '').trim();
  if (shortName) {
    return `https://t.me/${cleanBot}/${shortName}?startapp=${encodeURIComponent(startParam)}`;
  }
  return `https://t.me/${cleanBot}?startapp=${encodeURIComponent(startParam)}`;
}

export async function handleTelegramWebhook(
  request: Request,
  env: WorkerEnv
): Promise<Response> {
  if (!env.BOT_TOKEN) {
    return Response.json({ ok: false, error: 'BOT_TOKEN not configured' }, { status: 500 });
  }

  const update = (await request.json().catch(() => null)) as TelegramUpdate | null;
  if (!update) {
    return Response.json({ ok: false }, { status: 400 });
  }

  const origin = new URL(request.url).origin;

  // Handle /start and /play messages
  if (update.message?.text) {
    const chatId = update.message.chat.id;
    const text = update.message.text.trim();

    if (text.startsWith('/start')) {
      const arg = text.includes(' ') ? text.split(/\s+/, 2)[1].trim() : '';
      const roomCode = arg.toLowerCase().startsWith('room_') ? arg.slice(5).toUpperCase() : undefined;
      const appUrl = buildMiniAppUrl(origin, roomCode);

      const messageText = roomCode
        ? `🎲 *دعوت به بازی لدو!*\n\nشما به اتاق \`${roomCode}\` دعوت شده‌اید.\nروی دکمه زیر بزنید تا مستقیم وارد اتاق شوید:`
        : '🎲 *به مینی‌اپ بازی لدو (منچ) خوش آمدید!*\n\n✨ امکانات:\n• بازی آنلاین چندنفره با دوستان در تلگرام\n• بازی آفلاین با ربات هوشمند یا چندنفره روی یک گوشی\n• تاس سه‌بعدی، ویبره، صدا و جدول رده‌بندی\n\nبرای شروع روی دکمه زیر بزنید 👇';

      await telegramApi(env.BOT_TOKEN, 'sendMessage', {
        chat_id: chatId,
        text: messageText,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: roomCode ? `🎲 ورود به اتاق ${roomCode}` : '🎲 شروع بازی لدو (منچ)',
                web_app: { url: appUrl },
              },
            ],
            [
              {
                text: '👥 دعوت دوستان به بازی',
                switch_inline_query: 'دعوت به بازی لدو!',
              },
            ],
          ],
        },
      });
    } else if (text.startsWith('/play')) {
      await telegramApi(env.BOT_TOKEN, 'sendMessage', {
        chat_id: chatId,
        text: '🎲 آماده بازی هستی؟ وارد مینی‌اپ لدو شو:',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🎲 شروع بازی لدو (منچ)', web_app: { url: buildMiniAppUrl(origin) } }],
          ],
        },
      });
    }
  }

  // Handle inline invite cards
  if (update.inline_query) {
    const q = (update.inline_query.query ?? '').trim();
    let roomCode: string | undefined;
    if (q.toUpperCase().startsWith('ROOM_')) {
      roomCode = q.slice(5).toUpperCase();
    } else if (/^[A-Za-z0-9]{6}$/.test(q)) {
      roomCode = q.toUpperCase();
    }

    const deepLink = buildDeepLink(env, roomCode ? `room_${roomCode}` : 'play');
    const title = roomCode ? `دعوت به اتاق لدو (${roomCode})` : '🎲 دعوت به بازی لدو (منچ آنلاین)';
    const description = roomCode
      ? 'ارسال کارت دعوت مستقیم برای ورود به اتاق بازی'
      : 'ارسال دعوت‌نامه مینی‌اپ بازی لدو به دوستت';
    const content = roomCode
      ? `🎲 بیا لدو (منچ) بازی کنیم!\nکد اتاق: \`${roomCode}\`\nروی دکمه زیر بزن تا وارد اتاق بشی 👇`
      : '🎲 پایه یه دست بازی لدو (منچ) آنلاین هستی؟ روی دکمه زیر بزن!';

    await telegramApi(env.BOT_TOKEN, 'answerInlineQuery', {
      inline_query_id: update.inline_query.id,
      cache_time: 5,
      is_personal: true,
      results: [
        {
          type: 'article',
          id: 'ludo_invite',
          title,
          description,
          input_message_content: {
            message_text: content,
            parse_mode: 'Markdown',
          },
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: roomCode ? `🎲 ورود به اتاق ${roomCode}` : '🎲 شروع بازی لدو',
                  url: deepLink,
                },
              ],
            ],
          },
        },
      ],
    });
  }

  return Response.json({ ok: true });
}
