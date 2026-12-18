from __future__ import annotations

import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from urllib.parse import parse_qsl, unquote
from fastapi import Header, HTTPException, Query

from .config import settings
from .database import upsert_user


@dataclass
class TelegramUser:
    tg_id: int
    first_name: str
    last_name: str = ""
    username: str = ""
    photo_url: str = ""

    @property
    def display_name(self) -> str:
        full = f"{self.first_name} {self.last_name}".strip()
        return full or self.username or f"بازیکن {self.tg_id % 10000}"

    @property
    def user_id(self) -> str:
        return str(self.tg_id)


def verify_telegram_init_data(init_data: str, bot_token: str, max_age_sec: int = 86400) -> TelegramUser:
    if not init_data or not bot_token:
        raise ValueError("Missing initData or bot token")

    pairs = dict(parse_qsl(init_data, keep_blank_values=True))
    received_hash = pairs.pop("hash", None)
    if not received_hash:
        raise ValueError("Missing hash in initData")

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    calculated_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    if not hmac.compare_digest(calculated_hash, received_hash):
        raise ValueError("Invalid Telegram initData signature")

    auth_date = int(pairs.get("auth_date", "0"))
    if auth_date and abs(time.time() - auth_date) > max_age_sec:
        raise ValueError("Telegram initData expired")

    user_raw = pairs.get("user")
    if not user_raw:
        raise ValueError("Missing user in initData")

    user_json = json.loads(user_raw)
    return TelegramUser(
        tg_id=int(user_json["id"]),
        first_name=str(user_json.get("first_name", "کاربر")),
        last_name=str(user_json.get("last_name", "")),
        username=str(user_json.get("username", "")),
        photo_url=str(user_json.get("photo_url", "")),
    )


async def resolve_user(
    init_data: str | None,
    dev_id: str | None = None,
    dev_name: str | None = None,
) -> TelegramUser:
    if init_data and settings.bot_token:
        try:
            tg_user = verify_telegram_init_data(init_data, settings.bot_token)
            await upsert_user(
                tg_id=tg_user.tg_id,
                first_name=tg_user.first_name,
                last_name=tg_user.last_name,
                username=tg_user.username,
                photo_url=tg_user.photo_url,
            )
            return tg_user
        except Exception as exc:
            if not settings.allow_dev_auth:
                raise HTTPException(status_code=401, detail=f"احراز هویت تلگرام نامعتبر است: {exc}") from exc

    if settings.allow_dev_auth:
        try:
            parsed_id = int(dev_id) if dev_id else 900001
        except ValueError:
            parsed_id = abs(hash(dev_id)) % 900000 + 100000
        decoded_name = unquote(dev_name) if dev_name else ""
        name = (decoded_name or f"بازیکن {parsed_id % 1000}").strip()[:32]
        tg_user = TelegramUser(
            tg_id=parsed_id,
            first_name=name,
            username=f"player_{parsed_id % 10000}",
        )
        await upsert_user(
            tg_id=tg_user.tg_id,
            first_name=tg_user.first_name,
            username=tg_user.username,
        )
        return tg_user

    raise HTTPException(status_code=401, detail="احراز هویت تلگرام الزامی است")


async def get_current_user(
    x_telegram_init_data: str | None = Header(default=None),
    x_dev_user_id: str | None = Header(default=None),
    x_dev_user_name: str | None = Header(default=None),
) -> TelegramUser:
    return await resolve_user(x_telegram_init_data, x_dev_user_id, x_dev_user_name)


async def get_ws_user(
    init_data: str | None = Query(default=None),
    dev_id: str | None = Query(default=None),
    dev_name: str | None = Query(default=None),
) -> TelegramUser:
    return await resolve_user(init_data, dev_id, dev_name)
