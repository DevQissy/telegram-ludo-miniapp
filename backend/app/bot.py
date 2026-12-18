from __future__ import annotations

import logging
from aiogram import Bot, Dispatcher, F
from aiogram.filters import Command, CommandStart
from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    InlineQuery,
    InlineQueryResultArticle,
    InputTextMessageContent,
    Message,
    WebAppInfo,
)

from .config import settings

logger = logging.getLogger(__name__)


def build_miniapp_url(room_code: str | None = None) -> str:
    base = settings.webapp_url.rstrip("/")
    if room_code:
        sep = "&" if "?" in base else "?"
        return f"{base}{sep}room={room_code.upper()}"
    return base


def build_start_keyboard(room_code: str | None = None) -> InlineKeyboardMarkup:
    url = build_miniapp_url(room_code)
    btn_text = f"🎲 ورود به اتاق {room_code}" if room_code else "🎲 شروع بازی لدو (منچ)"
    rows = [
        [InlineKeyboardButton(text=btn_text, web_app=WebAppInfo(url=url))],
        [
            InlineKeyboardButton(
                text="👥 دعوت دوستان به بازی",
                switch_inline_query="دعوت به بازی لدو!",
            )
        ],
    ]
    return InlineKeyboardMarkup(inline_keyboard=rows)


def create_dispatcher() -> Dispatcher:
    dp = Dispatcher()

    @dp.message(CommandStart())
    async def cmd_start(message: Message) -> None:
        args = ""
        if message.text and " " in message.text:
            args = message.text.split(" ", 1)[1].strip()

        room_code: str | None = None
        if args.lower().startswith("room_"):
            room_code = args[5:].upper()

        if room_code:
            text = (
                f"🎲 **دعوت به بازی لدو!**\n\n"
                f"شما به اتاق شماره `{room_code}` دعوت شده‌اید.\n"
                f"روی دکمه زیر بزنید تا مستقیم وارد اتاق شوید:"
            )
        else:
            text = (
                "🎲 **به مینی‌اپ بازی لدو (منچ) خوش آمدید!**\n\n"
                "✨ امکانات بازی:\n"
                "• بازی آنلاین چندنفره با دوستان در تلگرام\n"
                "• بازی آفلاین با ربات هوشمند یا چندنفره روی یک گوشی\n"
                "• تاس سه‌بعدی، ویبره، صدا و جدول رده‌بندی\n\n"
                "برای شروع روی دکمه زیر کلیک کنید 👇"
            )

        await message.answer(
            text,
            parse_mode="Markdown",
            reply_markup=build_start_keyboard(room_code),
        )

    @dp.message(Command("play"))
    async def cmd_play(message: Message) -> None:
        await message.answer(
            "🎲 آماده بازی هستی؟ وارد مینی‌اپ لدو شو:",
            reply_markup=build_start_keyboard(),
        )

    @dp.inline_query()
    async def inline_invite(query: InlineQuery) -> None:
        q = (query.query or "").strip()
        room_code = None
        if q.upper().startswith("ROOM_"):
            room_code = q[5:].upper()
        elif len(q) == 6 and q.isalnum():
            room_code = q.upper()

        if room_code:
            deep_link = f"https://t.me/{settings.bot_username}?startapp=room_{room_code}"
            title = f"دعوت به اتاق لدو ({room_code})"
            desc = "ارسال کارت دعوت مستقیم برای ورود به اتاق بازی"
            msg_text = (
                f"🎲 بیا لدو (منچ) بازی کنیم!\n"
                f"کد اتاق: `{room_code}`\n"
                f"روی دکمه زیر بزن تا وارد اتاق بشی 👇"
            )
            kb = InlineKeyboardMarkup(
                inline_keyboard=[[InlineKeyboardButton(text=f"🎲 ورود به اتاق {room_code}", url=deep_link)]]
            )
        else:
            deep_link = f"https://t.me/{settings.bot_username}?startapp=play"
            title = "🎲 دعوت به بازی لدو (منچ آنلاین)"
            desc = "ارسال دعوت‌نامه مینی‌اپ بازی لدو به دوستت"
            msg_text = "🎲 پایه یه دست بازی لدو (منچ) آنلاین هستی؟ روی دکمه زیر بزن!"
            kb = InlineKeyboardMarkup(
                inline_keyboard=[[InlineKeyboardButton(text="🎲 شروع بازی لدو", url=deep_link)]]
            )

        result = InlineQueryResultArticle(
            id="ludo_invite",
            title=title,
            description=desc,
            input_message_content=InputTextMessageContent(
                message_text=msg_text,
                parse_mode="Markdown",
            ),
            reply_markup=kb,
        )
        await query.answer([result], cache_time=5, is_personal=True)

    return dp


async def start_bot_polling() -> None:
    if not settings.bot_token or settings.bot_token == "your_telegram_bot_token_here":
        logger.warning("BOT_TOKEN is not configured; Telegram bot polling skipped.")
        return
    bot = Bot(token=settings.bot_token)
    dp = create_dispatcher()
    logger.info("Starting aiogram Telegram bot polling...")
    await dp.start_polling(bot)
