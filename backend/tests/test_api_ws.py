from __future__ import annotations

from urllib.parse import quote
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app


def test_rest_and_websocket_multiplayer_flow(tmp_path):
    settings.database_path = str(tmp_path / "test_ludo.db")
    settings.allow_dev_auth = True

    with TestClient(app) as client:
        # Health & SPA index
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["ok"] is True

        # Auth profile (URL-encoded Persian display name)
        me = client.get("/api/me", headers={"X-Dev-User-Id": "101", "X-Dev-User-Name": quote("علی")})
        assert me.status_code == 200
        assert me.json()["user"]["tg_id"] == 101
        assert me.json()["user"]["first_name"] == "علی"

        # Create room
        created = client.post(
            "/api/rooms",
            json={"max_players": 4},
            headers={"X-Dev-User-Id": "101", "X-Dev-User-Name": quote("علی")},
        )
        assert created.status_code == 200
        code = created.json()["room"]["code"]

        # Second player joins room
        joined = client.post(
            f"/api/rooms/{code}/join",
            headers={"X-Dev-User-Id": "102", "X-Dev-User-Name": quote("سارا")},
        )
        assert joined.status_code == 200
        assert len(joined.json()["room"]["lobby_players"]) == 2

        # Connect host via WebSocket, start game, roll dice
        with client.websocket_connect(f"/ws/room/{code}?dev_id=101&dev_name=Ali") as ws:
            initial = ws.receive_json()
            assert initial["type"] == "room_state"
            assert initial["room"]["status"] == "waiting"

            ws.send_json({"action": "start_game"})
            started = ws.receive_json()
            assert started["type"] == "room_state"
            assert started["room"]["status"] == "playing"
            assert started["room"]["game"]["current_color"] == "red"

            ws.send_json({"action": "roll"})
            rolled = ws.receive_json()
            assert rolled["type"] == "game_event"
            assert rolled["event"]["type"] in ("rolled", "no_moves")

        # Record offline match & check leaderboard + history
        rec = client.post(
            "/api/matches/offline",
            json={
                "mode": "ai",
                "players": [
                    {"display_name": "علی", "color": "red", "rank": 1, "captures": 2, "is_bot": False, "is_self": True},
                    {"display_name": "ربات", "color": "yellow", "rank": 2, "captures": 0, "is_bot": True, "is_self": False},
                ],
            },
            headers={"X-Dev-User-Id": "101", "X-Dev-User-Name": quote("علی")},
        )
        assert rec.status_code == 200
        assert rec.json()["user"]["games_won"] == 1

        lb = client.get("/api/leaderboard")
        assert lb.status_code == 200
        assert len(lb.json()["leaderboard"]) >= 1

        hist = client.get("/api/history", headers={"X-Dev-User-Id": "101", "X-Dev-User-Name": quote("علی")})
        assert hist.status_code == 200
        assert len(hist.json()["history"]) == 1
