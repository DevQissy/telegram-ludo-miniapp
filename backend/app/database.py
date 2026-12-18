from __future__ import annotations

import time
from typing import Any
import aiosqlite

from .config import settings


async def init_db() -> None:
    async with aiosqlite.connect(settings.database_path) as db:
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                tg_id INTEGER PRIMARY KEY,
                username TEXT DEFAULT '',
                first_name TEXT NOT NULL,
                last_name TEXT DEFAULT '',
                photo_url TEXT DEFAULT '',
                coins INTEGER DEFAULT 500,
                rating INTEGER DEFAULT 1000,
                games_played INTEGER DEFAULT 0,
                games_won INTEGER DEFAULT 0,
                captures INTEGER DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            )
            """
        )
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS matches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                room_code TEXT NOT NULL,
                mode TEXT NOT NULL,
                winner_tg_id INTEGER,
                winner_name TEXT NOT NULL,
                player_count INTEGER NOT NULL,
                finished_at INTEGER NOT NULL
            )
            """
        )
        await db.execute(
            """
            CREATE TABLE IF NOT EXISTS match_players (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                match_id INTEGER NOT NULL,
                tg_id INTEGER,
                display_name TEXT NOT NULL,
                color TEXT NOT NULL,
                rank INTEGER NOT NULL,
                captures INTEGER DEFAULT 0,
                is_bot INTEGER DEFAULT 0,
                coins_delta INTEGER DEFAULT 0,
                rating_delta INTEGER DEFAULT 0,
                FOREIGN KEY(match_id) REFERENCES matches(id)
            )
            """
        )
        await db.commit()


async def upsert_user(
    tg_id: int,
    first_name: str,
    last_name: str = "",
    username: str = "",
    photo_url: str = "",
) -> dict[str, Any]:
    now = int(time.time())
    async with aiosqlite.connect(settings.database_path) as db:
        db.row_factory = aiosqlite.Row
        await db.execute(
            """
            INSERT INTO users (tg_id, username, first_name, last_name, photo_url, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(tg_id) DO UPDATE SET
                username = excluded.username,
                first_name = excluded.first_name,
                last_name = excluded.last_name,
                photo_url = CASE WHEN excluded.photo_url != '' THEN excluded.photo_url ELSE users.photo_url END,
                updated_at = excluded.updated_at
            """,
            (tg_id, username, first_name, last_name, photo_url, now, now),
        )
        await db.commit()
        async with db.execute("SELECT * FROM users WHERE tg_id = ?", (tg_id,)) as cur:
            row = await cur.fetchone()
            return dict(row) if row else {}


async def get_user(tg_id: int) -> dict[str, Any] | None:
    async with aiosqlite.connect(settings.database_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute("SELECT * FROM users WHERE tg_id = ?", (tg_id,)) as cur:
            row = await cur.fetchone()
            return dict(row) if row else None


async def record_match(
    room_code: str,
    mode: str,
    players_summary: list[dict[str, Any]],
) -> int:
    """
    players_summary items:
      {tg_id: int | None, display_name: str, color: str, rank: int, captures: int, is_bot: bool}
    """
    now = int(time.time())
    winner = min(players_summary, key=lambda p: p["rank"])
    winner_tg_id = winner.get("tg_id") if not winner.get("is_bot") else None
    winner_name = winner["display_name"]

    async with aiosqlite.connect(settings.database_path) as db:
        cur = await db.execute(
            """
            INSERT INTO matches (room_code, mode, winner_tg_id, winner_name, player_count, finished_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (room_code, mode, winner_tg_id, winner_name, len(players_summary), now),
        )
        match_id = int(cur.lastrowid or 0)

        for p in players_summary:
            rank = int(p["rank"])
            is_bot = bool(p.get("is_bot"))
            tg_id = p.get("tg_id")
            captures = int(p.get("captures", 0))

            if mode == "online":
                coins_delta = {1: 120, 2: 50, 3: 20, 4: 10}.get(rank, 10) + captures * 10
                rating_delta = {1: 30, 2: 10, 3: -8, 4: -15}.get(rank, 0)
            else:
                coins_delta = (50 if rank == 1 else 15) + captures * 5
                rating_delta = 10 if rank == 1 else 0

            await db.execute(
                """
                INSERT INTO match_players (
                    match_id, tg_id, display_name, color, rank, captures, is_bot, coins_delta, rating_delta
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    match_id,
                    tg_id if not is_bot else None,
                    p["display_name"],
                    p["color"],
                    rank,
                    captures,
                    1 if is_bot else 0,
                    coins_delta if not is_bot else 0,
                    rating_delta if not is_bot else 0,
                ),
            )

            if tg_id and not is_bot:
                await db.execute(
                    """
                    UPDATE users
                    SET coins = MAX(0, coins + ?),
                        rating = MAX(100, rating + ?),
                        games_played = games_played + 1,
                        games_won = games_won + ?,
                        captures = captures + ?,
                        updated_at = ?
                    WHERE tg_id = ?
                    """,
                    (
                        coins_delta,
                        rating_delta,
                        1 if rank == 1 else 0,
                        captures,
                        now,
                        tg_id,
                    ),
                )

        await db.commit()
        return match_id


async def get_leaderboard(limit: int = 30) -> list[dict[str, Any]]:
    async with aiosqlite.connect(settings.database_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            """
            SELECT tg_id, username, first_name, last_name, photo_url,
                   coins, rating, games_played, games_won, captures
            FROM users
            ORDER BY rating DESC, games_won DESC, coins DESC
            LIMIT ?
            """,
            (limit,),
        ) as cur:
            rows = await cur.fetchall()
            return [dict(r) for r in rows]


async def get_user_history(tg_id: int, limit: int = 20) -> list[dict[str, Any]]:
    async with aiosqlite.connect(settings.database_path) as db:
        db.row_factory = aiosqlite.Row
        async with db.execute(
            """
            SELECT m.id, m.room_code, m.mode, m.winner_name, m.player_count, m.finished_at,
                   mp.color, mp.rank, mp.captures, mp.coins_delta, mp.rating_delta
            FROM match_players mp
            JOIN matches m ON m.id = mp.match_id
            WHERE mp.tg_id = ?
            ORDER BY m.finished_at DESC
            LIMIT ?
            """,
            (tg_id, limit),
        ) as cur:
            rows = await cur.fetchall()
            return [dict(r) for r in rows]
