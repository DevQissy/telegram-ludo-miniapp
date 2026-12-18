from __future__ import annotations

import asyncio
import random
import string
import time
from dataclasses import dataclass, field
from typing import Any
from fastapi import WebSocket

from .auth import TelegramUser
from .database import record_match
from .ludo_engine import LudoGame, PlayerState, SEAT_COLORS_BY_COUNT

BOT_NAMES = ["ربات آلفا 🤖", "ربات سینا 🤖", "ربات کیان 🤖", "ربات آرش 🤖"]


def generate_room_code(length: int = 6) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(random.choices(alphabet, k=length))


@dataclass
class LobbyPlayer:
    user_id: str
    tg_id: int | None
    name: str
    avatar: str = ""
    is_bot: bool = False
    connected: bool = True

    def to_dict(self) -> dict[str, Any]:
        return {
            "user_id": self.user_id,
            "tg_id": self.tg_id,
            "name": self.name,
            "avatar": self.avatar,
            "is_bot": self.is_bot,
            "connected": self.connected,
        }


@dataclass
class Room:
    code: str
    host_id: str
    max_players: int = 4
    status: str = "waiting"  # "waiting" | "playing" | "finished"
    lobby_players: list[LobbyPlayer] = field(default_factory=list)
    game: LudoGame | None = None
    connections: dict[str, WebSocket] = field(default_factory=dict)
    created_at: float = field(default_factory=time.time)
    match_recorded: bool = False
    bot_loop_task: asyncio.Task[Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "code": self.code,
            "host_id": self.host_id,
            "max_players": self.max_players,
            "status": self.status,
            "lobby_players": [p.to_dict() for p in self.lobby_players],
            "game": self.game.to_dict() if self.game else None,
        }


class RoomManager:
    def __init__(self) -> None:
        self.rooms: dict[str, Room] = {}

    def _cleanup_stale_rooms(self) -> None:
        now = time.time()
        stale = [
            code
            for code, room in self.rooms.items()
            if (now - room.created_at > 7200 and not room.connections)
        ]
        for code in stale:
            room = self.rooms.pop(code, None)
            if room and room.bot_loop_task:
                room.bot_loop_task.cancel()

    def create_room(self, user: TelegramUser, max_players: int = 4) -> Room:
        self._cleanup_stale_rooms()
        max_players = max(2, min(4, max_players))
        code = generate_room_code()
        while code in self.rooms:
            code = generate_room_code()

        host = LobbyPlayer(
            user_id=user.user_id,
            tg_id=user.tg_id,
            name=user.display_name,
            avatar=user.photo_url,
            is_bot=False,
            connected=True,
        )
        room = Room(code=code, host_id=user.user_id, max_players=max_players, lobby_players=[host])
        self.rooms[code] = room
        return room

    def get_room(self, code: str) -> Room | None:
        return self.rooms.get(code.upper().strip())

    def join_room(self, code: str, user: TelegramUser) -> Room:
        room = self.get_room(code)
        if not room:
            raise ValueError("اتاق مورد نظر پیدا نشد.")

        # Already in room? Reconnect cleanly
        for p in room.lobby_players:
            if p.user_id == user.user_id:
                p.connected = True
                if room.game:
                    for gp in room.game.players:
                        if gp.user_id == user.user_id:
                            gp.connected = True
                return room

        if room.status != "waiting":
            raise ValueError("این بازی قبلاً شروع شده است.")
        if len(room.lobby_players) >= room.max_players:
            raise ValueError("ظرفیت اتاق تکمیل است.")

        room.lobby_players.append(
            LobbyPlayer(
                user_id=user.user_id,
                tg_id=user.tg_id,
                name=user.display_name,
                avatar=user.photo_url,
                is_bot=False,
                connected=True,
            )
        )
        return room

    def add_bot(self, room: Room, requester_id: str) -> None:
        if room.host_id != requester_id:
            raise ValueError("فقط سازنده اتاق می‌تواند ربات اضافه کند.")
        if room.status != "waiting":
            raise ValueError("بازی قبلاً شروع شده است.")
        if len(room.lobby_players) >= room.max_players:
            raise ValueError("ظرفیت اتاق پر است.")

        existing_bots = sum(1 for p in room.lobby_players if p.is_bot)
        bot_id = f"bot_{room.code}_{existing_bots + 1}_{random.randint(100,999)}"
        bot_name = BOT_NAMES[existing_bots % len(BOT_NAMES)]
        room.lobby_players.append(
            LobbyPlayer(
                user_id=bot_id,
                tg_id=None,
                name=bot_name,
                is_bot=True,
                connected=True,
            )
        )

    def remove_bot(self, room: Room, requester_id: str, bot_user_id: str) -> None:
        if room.host_id != requester_id:
            raise ValueError("فقط سازنده اتاق می‌تواند ربات را حذف کند.")
        if room.status != "waiting":
            raise ValueError("بازی قبلاً شروع شده است.")
        room.lobby_players = [
            p for p in room.lobby_players if not (p.is_bot and p.user_id == bot_user_id)
        ]

    def leave_room(self, room: Room, user_id: str) -> None:
        if room.status == "waiting":
            room.lobby_players = [p for p in room.lobby_players if p.user_id != user_id]
            humans = [p for p in room.lobby_players if not p.is_bot]
            if not humans:
                self.rooms.pop(room.code, None)
                return
            if room.host_id == user_id:
                room.host_id = humans[0].user_id
        else:
            if room.game:
                for gp in room.game.players:
                    if gp.user_id == user_id:
                        gp.connected = False

    async def start_game(self, room: Room, requester_id: str) -> None:
        if room.host_id != requester_id:
            raise ValueError("فقط سازنده اتاق می‌تواند بازی را شروع کند.")
        if room.status != "waiting":
            raise ValueError("بازی قبلاً شروع شده است.")
        if len(room.lobby_players) < 2:
            raise ValueError("حداقل ۲ بازیکن (یا یک ربات) برای شروع بازی نیاز است.")

        colors = SEAT_COLORS_BY_COUNT[len(room.lobby_players)]
        game_players: list[PlayerState] = []
        for lp, color in zip(room.lobby_players, colors):
            game_players.append(
                PlayerState(
                    color=color,
                    user_id=lp.user_id,
                    tg_id=lp.tg_id,
                    name=lp.name,
                    avatar=lp.avatar,
                    is_bot=lp.is_bot,
                    connected=lp.connected,
                )
            )

        room.game = LudoGame(game_players)
        room.status = "playing"
        room.match_recorded = False
        await self.broadcast(room, {"type": "room_state", "room": room.to_dict()})
        self._schedule_bot_if_needed(room)

    async def restart_room(self, room: Room, requester_id: str) -> None:
        if room.host_id != requester_id:
            raise ValueError("فقط میزبان می‌تواند بازی جدید را شروع کند.")
        room.status = "waiting"
        room.game = None
        room.match_recorded = False
        await self.broadcast(room, {"type": "room_state", "room": room.to_dict()})

    async def handle_roll(self, room: Room, user_id: str) -> None:
        if not room.game or room.status != "playing":
            raise ValueError("بازی فعال نیست.")
        event = room.game.roll_dice(user_id)
        await self.broadcast(
            room,
            {"type": "game_event", "event": event, "room": room.to_dict()},
        )
        await self._check_finish_and_bots(room)

    async def handle_move(self, room: Room, user_id: str, token_index: int) -> None:
        if not room.game or room.status != "playing":
            raise ValueError("بازی فعال نیست.")
        event = room.game.move_token(user_id, token_index)
        await self.broadcast(
            room,
            {"type": "game_event", "event": event, "room": room.to_dict()},
        )
        await self._check_finish_and_bots(room)

    async def _check_finish_and_bots(self, room: Room) -> None:
        if not room.game:
            return
        if room.game.turn_phase == "finished":
            room.status = "finished"
            if not room.match_recorded:
                room.match_recorded = True
                summary = [
                    {
                        "tg_id": p.tg_id,
                        "display_name": p.name,
                        "color": p.color,
                        "rank": p.finished_rank or len(room.game.players),
                        "captures": p.captures,
                        "is_bot": p.is_bot,
                    }
                    for p in room.game.players
                ]
                await record_match(room.code, "online", summary)
            await self.broadcast(room, {"type": "room_state", "room": room.to_dict()})
            return

        self._schedule_bot_if_needed(room)

    def _schedule_bot_if_needed(self, room: Room) -> None:
        if not room.game or room.status != "playing":
            return
        if room.game.current_player.is_bot:
            if room.bot_loop_task and not room.bot_loop_task.done():
                return
            room.bot_loop_task = asyncio.create_task(self._run_bot_turns(room))

    async def _run_bot_turns(self, room: Room) -> None:
        try:
            while room.game and room.status == "playing" and room.game.current_player.is_bot:
                bot = room.game.current_player
                if room.game.turn_phase == "roll":
                    await asyncio.sleep(0.85)
                    if not room.game or room.status != "playing":
                        return
                    event = room.game.roll_dice(bot.user_id)
                    await self.broadcast(
                        room,
                        {"type": "game_event", "event": event, "room": room.to_dict()},
                    )
                if room.game.turn_phase == "move" and room.game.current_player.user_id == bot.user_id:
                    await asyncio.sleep(0.75)
                    if not room.game or room.status != "playing":
                        return
                    chosen = room.game.choose_ai_move()
                    event = room.game.move_token(bot.user_id, chosen)
                    await self.broadcast(
                        room,
                        {"type": "game_event", "event": event, "room": room.to_dict()},
                    )
                if room.game.turn_phase == "finished":
                    await self._check_finish_and_bots(room)
                    return
        except asyncio.CancelledError:
            return
        except Exception:
            return

    async def connect(self, room: Room, user: TelegramUser, websocket: WebSocket) -> None:
        await websocket.accept()
        room.connections[user.user_id] = websocket
        for lp in room.lobby_players:
            if lp.user_id == user.user_id:
                lp.connected = True
        if room.game:
            for gp in room.game.players:
                if gp.user_id == user.user_id:
                    gp.connected = True
        await self.broadcast(room, {"type": "room_state", "room": room.to_dict()})

    async def disconnect(self, room: Room, user_id: str) -> None:
        room.connections.pop(user_id, None)
        for lp in room.lobby_players:
            if lp.user_id == user_id:
                lp.connected = False
        if room.game:
            for gp in room.game.players:
                if gp.user_id == user_id:
                    gp.connected = False
        await self.broadcast(room, {"type": "room_state", "room": room.to_dict()})

    async def broadcast(self, room: Room, payload: dict[str, Any]) -> None:
        dead: list[str] = []
        for uid, ws in list(room.connections.items()):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(uid)
        for uid in dead:
            room.connections.pop(uid, None)


room_manager = RoomManager()
