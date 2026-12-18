from __future__ import annotations

import hashlib
import hmac
import json
import time
from urllib.parse import urlencode
import pytest

from app.auth import verify_telegram_init_data
from app.ludo_engine import (
    FINISH_PROGRESS,
    LudoGame,
    PlayerState,
    SAFE_TRACK_INDICES,
    global_track_index,
)


def make_two_player_game() -> LudoGame:
    p1 = PlayerState(color="red", user_id="u1", name="علی")
    p2 = PlayerState(color="yellow", user_id="u2", name="سارا")
    return LudoGame([p1, p2])


def test_deploy_token_requires_six():
    game = make_two_player_game()
    ev = game.roll_dice("u1", forced_value=4)
    assert ev["type"] == "no_moves"
    assert game.current_player.user_id == "u2"

    ev2 = game.roll_dice("u2", forced_value=6)
    assert ev2["type"] == "rolled"
    assert ev2["valid_moves"] == [0, 1, 2, 3]
    move_ev = game.move_token("u2", 0)
    assert game.players[1].tokens[0] == 0
    # Rolling a 6 grants a bonus roll
    assert game.current_player.user_id == "u2"
    assert game.turn_phase == "roll"
    assert move_ev["to_progress"] == 0


def test_three_consecutive_sixes_forfeits_turn():
    game = make_two_player_game()
    game.roll_dice("u1", forced_value=6)
    game.move_token("u1", 0)
    game.roll_dice("u1", forced_value=6)
    game.move_token("u1", 0)
    ev3 = game.roll_dice("u1", forced_value=6)
    assert ev3["type"] == "three_sixes"
    assert game.current_player.user_id == "u2"
    assert game.consecutive_sixes == 0


def test_capture_on_unsafe_square_and_safe_protection():
    game = make_two_player_game()
    # Yellow start is global index 26. Red progress 27 is global 27 (unsafe).
    # Yellow progress 1 is global (26 + 1) % 52 = 27.
    game.players[0].tokens[0] = 24
    game.players[1].tokens[0] = 1
    assert global_track_index("red", 27) == 27
    assert global_track_index("yellow", 1) == 27
    assert 27 not in SAFE_TRACK_INDICES

    game.roll_dice("u1", forced_value=3)
    ev = game.move_token("u1", 0)
    assert ev["type"] == "capture"
    assert game.players[1].tokens[0] == -1
    assert game.players[0].captures == 1
    # Capture grants bonus roll
    assert game.current_player.user_id == "u1"
    assert game.turn_phase == "roll"

    # Now test SAFE square protection: global 26 is Yellow's start (safe)
    game.players[0].tokens[0] = 25
    game.players[1].tokens[0] = 0  # global 26
    game.roll_dice("u1", forced_value=1)
    ev_safe = game.move_token("u1", 0)
    assert ev_safe["type"] == "move"
    assert game.players[1].tokens[0] == 0  # NOT captured!


def test_exact_home_finish_and_win():
    game = make_two_player_game()
    game.players[0].tokens = [56, 56, 56, 54]
    game.roll_dice("u1", forced_value=4)
    # 54 + 4 = 58 > 56 -> no valid move
    assert game.current_player.user_id == "u2"

    # Switch back to u1
    game.current_turn_idx = 0
    game.turn_phase = "roll"
    game.roll_dice("u1", forced_value=2)
    ev = game.move_token("u1", 3)
    assert ev["type"] == "game_over"
    assert game.turn_phase == "finished"
    assert game.rankings == ["red", "yellow"]
    assert game.players[0].tokens[3] == FINISH_PROGRESS


def test_ai_prefers_capture_over_normal_move():
    p1 = PlayerState(color="red", user_id="bot1", name="ربات", is_bot=True)
    p2 = PlayerState(color="yellow", user_id="u2", name="سارا")
    game = LudoGame([p1, p2])
    # Token 0 can capture yellow at global 27; Token 1 just moves normally
    p1.tokens = [24, 5, -1, -1]
    p2.tokens = [1, -1, -1, -1]
    game.roll_dice("bot1", forced_value=3)
    chosen = game.choose_ai_move()
    assert chosen == 0


def test_telegram_init_data_verification():
    bot_token = "123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
    user_payload = json.dumps({"id": 777001, "first_name": "Reza", "username": "reza_dev"})
    params = {
        "auth_date": str(int(time.time())),
        "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
        "user": user_payload,
    }
    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(params.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    sig = hmac.new(secret_key, data_check_string.encode(), hashlib.sha256).hexdigest()
    params["hash"] = sig
    init_data = urlencode(params)

    tg_user = verify_telegram_init_data(init_data, bot_token)
    assert tg_user.tg_id == 777001
    assert tg_user.first_name == "Reza"
    assert tg_user.username == "reza_dev"

    with pytest.raises(ValueError):
        verify_telegram_init_data(init_data + "tampered", bot_token)
