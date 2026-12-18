from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .auth import TelegramUser, get_current_user, get_ws_user
from .config import BASE_DIR, settings
from .database import get_leaderboard, get_user, get_user_history, init_db, record_match
from .room_manager import room_manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db()
    yield


app = FastAPI(title="Telegram Ludo Mini App API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateRoomRequest(BaseModel):
    max_players: int = Field(default=4, ge=2, le=4)


class RecordOfflineMatchPlayer(BaseModel):
    display_name: str
    color: str
    rank: int
    captures: int = 0
    is_bot: bool = False
    is_self: bool = False


class RecordOfflineMatchRequest(BaseModel):
    mode: str = Field(default="ai")
    players: list[RecordOfflineMatchPlayer]


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "ok": True,
        "bot_username": settings.bot_username,
        "miniapp_short_name": settings.miniapp_short_name,
        "active_rooms": len(room_manager.rooms),
    }


@app.get("/api/me")
async def me(user: TelegramUser = Depends(get_current_user)) -> dict[str, Any]:
    profile = await get_user(user.tg_id)
    return {
        "user": profile,
        "config": {
            "bot_username": settings.bot_username,
            "miniapp_short_name": settings.miniapp_short_name,
        },
    }


@app.get("/api/leaderboard")
async def leaderboard(limit: int = 30) -> dict[str, Any]:
    rows = await get_leaderboard(limit=max(1, min(limit, 100)))
    return {"leaderboard": rows}


@app.get("/api/history")
async def history(
    limit: int = 20,
    user: TelegramUser = Depends(get_current_user),
) -> dict[str, Any]:
    rows = await get_user_history(user.tg_id, limit=max(1, min(limit, 50)))
    return {"history": rows}


@app.post("/api/matches/offline")
async def save_offline_match(
    payload: RecordOfflineMatchRequest,
    user: TelegramUser = Depends(get_current_user),
) -> dict[str, Any]:
    if len(payload.players) < 2 or len(payload.players) > 4:
        raise HTTPException(status_code=400, detail="تعداد بازیکنان نامعتبر است.")

    summary = [
        {
            "tg_id": user.tg_id if p.is_self else None,
            "display_name": p.display_name,
            "color": p.color,
            "rank": p.rank,
            "captures": p.captures,
            "is_bot": p.is_bot,
        }
        for p in payload.players
    ]
    match_id = await record_match("LOCAL", payload.mode, summary)
    updated = await get_user(user.tg_id)
    return {"match_id": match_id, "user": updated}


@app.post("/api/rooms")
async def create_room(
    payload: CreateRoomRequest,
    user: TelegramUser = Depends(get_current_user),
) -> dict[str, Any]:
    room = room_manager.create_room(user, max_players=payload.max_players)
    return {"room": room.to_dict()}


@app.get("/api/rooms/{code}")
async def get_room(code: str) -> dict[str, Any]:
    room = room_manager.get_room(code)
    if not room:
        raise HTTPException(status_code=404, detail="اتاق پیدا نشد.")
    return {"room": room.to_dict()}


@app.post("/api/rooms/{code}/join")
async def join_room(
    code: str,
    user: TelegramUser = Depends(get_current_user),
) -> dict[str, Any]:
    try:
        room = room_manager.join_room(code, user)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await room_manager.broadcast(room, {"type": "room_state", "room": room.to_dict()})
    return {"room": room.to_dict()}


@app.websocket("/ws/room/{code}")
async def room_websocket(
    websocket: WebSocket,
    code: str,
    user: TelegramUser = Depends(get_ws_user),
) -> None:
    room = room_manager.get_room(code)
    if not room:
        await websocket.accept()
        await websocket.send_json({"type": "error", "message": "اتاق مورد نظر وجود ندارد یا منقضی شده است."})
        await websocket.close(code=4004)
        return

    try:
        room_manager.join_room(code, user)
    except ValueError as exc:
        await websocket.accept()
        await websocket.send_json({"type": "error", "message": str(exc)})
        await websocket.close(code=4003)
        return

    await room_manager.connect(room, user, websocket)

    try:
        while True:
            data = await websocket.receive_json()
            action = data.get("action")
            try:
                if action == "add_bot":
                    room_manager.add_bot(room, user.user_id)
                    await room_manager.broadcast(room, {"type": "room_state", "room": room.to_dict()})
                elif action == "remove_bot":
                    bot_id = str(data.get("bot_id", ""))
                    room_manager.remove_bot(room, user.user_id, bot_id)
                    await room_manager.broadcast(room, {"type": "room_state", "room": room.to_dict()})
                elif action == "start_game":
                    await room_manager.start_game(room, user.user_id)
                elif action == "restart_room":
                    await room_manager.restart_room(room, user.user_id)
                elif action == "roll":
                    await room_manager.handle_roll(room, user.user_id)
                elif action == "move":
                    token_index = int(data.get("token_index", -1))
                    await room_manager.handle_move(room, user.user_id, token_index)
                elif action == "reaction":
                    text = str(data.get("text", "")).strip()[:40]
                    if text:
                        await room_manager.broadcast(
                            room,
                            {
                                "type": "reaction",
                                "user_id": user.user_id,
                                "name": user.display_name,
                                "text": text,
                            },
                        )
                elif action == "leave":
                    room_manager.leave_room(room, user.user_id)
                    await room_manager.broadcast(room, {"type": "room_state", "room": room.to_dict()})
                    break
                elif action == "ping":
                    await websocket.send_json({"type": "pong"})
            except ValueError as exc:
                await websocket.send_json({"type": "error", "message": str(exc)})
    except WebSocketDisconnect:
        await room_manager.disconnect(room, user.user_id)
    except Exception:
        await room_manager.disconnect(room, user.user_id)


# Serve built React frontend if present
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str) -> FileResponse:
        target = FRONTEND_DIST / full_path
        if full_path and target.is_file():
            return FileResponse(str(target))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
