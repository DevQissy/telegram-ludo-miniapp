from __future__ import annotations

import random
from dataclasses import dataclass, field
from typing import Any

COLORS: list[str] = ["red", "green", "yellow", "blue"]

START_INDEX: dict[str, int] = {
    "red": 0,
    "green": 13,
    "yellow": 26,
    "blue": 39,
}

# 4 colored starting squares + 4 star squares
SAFE_TRACK_INDICES: set[int] = {0, 8, 13, 21, 26, 34, 39, 47}

TRACK_LENGTH = 52
HOME_STRETCH_START = 51  # 51..55 are private colored home cells
FINISH_PROGRESS = 56     # 56 means reached center triangle

# Standard seating layout based on player count so 2 players sit diagonally opposite
SEAT_COLORS_BY_COUNT: dict[int, list[str]] = {
    2: ["red", "yellow"],
    3: ["red", "green", "yellow"],
    4: ["red", "green", "yellow", "blue"],
}


def global_track_index(color: str, progress: int) -> int | None:
    """Return 0..51 shared track index for a token, or None if in yard/home stretch/finished."""
    if 0 <= progress <= 50:
        return (START_INDEX[color] + progress) % TRACK_LENGTH
    return None


@dataclass
class PlayerState:
    color: str
    user_id: str
    name: str
    tg_id: int | None = None
    avatar: str = ""
    is_bot: bool = False
    connected: bool = True
    tokens: list[int] = field(default_factory=lambda: [-1, -1, -1, -1])
    captures: int = 0
    finished_rank: int | None = None

    def is_finished(self) -> bool:
        return self.finished_rank is not None or all(t == FINISH_PROGRESS for t in self.tokens)

    def to_dict(self) -> dict[str, Any]:
        return {
            "color": self.color,
            "user_id": self.user_id,
            "tg_id": self.tg_id,
            "name": self.name,
            "avatar": self.avatar,
            "is_bot": self.is_bot,
            "connected": self.connected,
            "tokens": list(self.tokens),
            "captures": self.captures,
            "finished_rank": self.finished_rank,
        }


class LudoGame:
    """Authoritative Ludo rules engine."""

    def __init__(self, players: list[PlayerState]) -> None:
        if len(players) < 2 or len(players) > 4:
            raise ValueError("Ludo requires between 2 and 4 players.")
        self.players: list[PlayerState] = players
        self.current_turn_idx: int = 0
        self.turn_phase: str = "roll"  # "roll" | "move" | "finished"
        self.dice_value: int | None = None
        self.consecutive_sixes: int = 0
        self.valid_moves: list[int] = []
        self.rankings: list[str] = []
        self.turn_number: int = 1
        self.last_event: dict[str, Any] = {
            "type": "game_started",
            "color": self.players[0].color,
            "message": f"نوبت {self.players[0].name} است",
        }

    @property
    def current_player(self) -> PlayerState:
        return self.players[self.current_turn_idx]

    def get_valid_moves(self, player: PlayerState, dice: int) -> list[int]:
        valid: list[int] = []
        for idx, prog in enumerate(player.tokens):
            if prog == -1:
                if dice == 6:
                    valid.append(idx)
            elif prog < FINISH_PROGRESS:
                if prog + dice <= FINISH_PROGRESS:
                    valid.append(idx)
        return valid

    def _advance_turn(self) -> None:
        self.dice_value = None
        self.valid_moves = []
        self.consecutive_sixes = 0
        self.turn_number += 1

        unfinished = [i for i, p in enumerate(self.players) if not p.is_finished()]
        if len(unfinished) <= 1:
            self._finalize_remaining()
            return

        total = len(self.players)
        for offset in range(1, total + 1):
            nxt = (self.current_turn_idx + offset) % total
            if not self.players[nxt].is_finished():
                self.current_turn_idx = nxt
                self.turn_phase = "roll"
                return

    def _finalize_remaining(self) -> None:
        # Assign remaining unfinished players ranks by total progress descending
        unfinished = [p for p in self.players if not p.is_finished()]
        unfinished.sort(
            key=lambda p: (
                sum(1 for t in p.tokens if t == FINISH_PROGRESS),
                sum(max(t, -1) for t in p.tokens),
                p.captures,
            ),
            reverse=True,
        )
        for p in unfinished:
            p.finished_rank = len(self.rankings) + 1
            self.rankings.append(p.color)
        self.turn_phase = "finished"
        self.valid_moves = []

    def roll_dice(self, user_id: str, forced_value: int | None = None) -> dict[str, Any]:
        if self.turn_phase != "roll":
            raise ValueError("Cannot roll dice in current phase.")
        player = self.current_player
        if player.user_id != user_id:
            raise ValueError("Not your turn.")

        value = forced_value if forced_value is not None else random.randint(1, 6)
        if value < 1 or value > 6:
            raise ValueError("Invalid dice value.")

        self.dice_value = value

        # Three consecutive sixes rule
        if value == 6:
            self.consecutive_sixes += 1
            if self.consecutive_sixes >= 3:
                event = {
                    "type": "three_sixes",
                    "color": player.color,
                    "dice": value,
                    "message": f"{player.name} سه بار پشت‌سرهم ۶ آورد! نوبت سوخت.",
                }
                self.last_event = event
                self._advance_turn()
                return event
        else:
            self.consecutive_sixes = 0

        valid = self.get_valid_moves(player, value)
        self.valid_moves = valid

        if not valid:
            event = {
                "type": "no_moves",
                "color": player.color,
                "dice": value,
                "message": f"{player.name} عدد {value} آورد ولی حرکتی ممکن نیست.",
            }
            self.last_event = event
            self._advance_turn()
            return event

        self.turn_phase = "move"
        event = {
            "type": "rolled",
            "color": player.color,
            "dice": value,
            "valid_moves": list(valid),
            "message": f"{player.name} عدد {value} آورد.",
        }
        self.last_event = event
        return event

    def move_token(self, user_id: str, token_index: int) -> dict[str, Any]:
        if self.turn_phase != "move" or self.dice_value is None:
            raise ValueError("Cannot move token in current phase.")
        player = self.current_player
        if player.user_id != user_id:
            raise ValueError("Not your turn.")
        if token_index not in self.valid_moves:
            raise ValueError("Selected token cannot move.")

        dice = self.dice_value
        old_prog = player.tokens[token_index]
        new_prog = 0 if old_prog == -1 else old_prog + dice
        player.tokens[token_index] = new_prog

        # Build step-by-step progress list for smooth frontend hopping
        if old_prog == -1:
            path = [0]
        else:
            path = list(range(old_prog + 1, new_prog + 1))

        # Check captures on main track
        captured: list[dict[str, Any]] = []
        dest_global = global_track_index(player.color, new_prog)
        if dest_global is not None and dest_global not in SAFE_TRACK_INDICES:
            for other in self.players:
                if other.color == player.color:
                    continue
                for o_idx, o_prog in enumerate(other.tokens):
                    if global_track_index(other.color, o_prog) == dest_global:
                        other.tokens[o_idx] = -1
                        player.captures += 1
                        captured.append({"color": other.color, "token_index": o_idx})

        reached_home = new_prog == FINISH_PROGRESS
        player_just_finished = False

        if all(t == FINISH_PROGRESS for t in player.tokens) and player.finished_rank is None:
            player.finished_rank = len(self.rankings) + 1
            self.rankings.append(player.color)
            player_just_finished = True

        # Check if game ended
        unfinished = [p for p in self.players if not p.is_finished()]
        humans_unfinished = [p for p in unfinished if not p.is_bot]
        game_over = len(unfinished) <= 1 or (
            player_just_finished and len(humans_unfinished) == 0 and any(not p.is_bot for p in self.players)
        )

        event_type = "move"
        message = f"{player.name} مهره را حرکت داد."
        if captured:
            event_type = "capture"
            message = f"{player.name} مهره حریف را زد! یک نوبت اضافه 🔥"
        elif reached_home:
            event_type = "home"
            message = f"مهره {player.name} به خانه رسید! نوبت اضافه ⭐"

        if game_over:
            self._finalize_remaining()
            event_type = "game_over"
            winner = next(p for p in self.players if p.color == self.rankings[0])
            message = f"🏆 {winner.name} برنده بازی شد!"
        elif player_just_finished:
            event_type = "player_finished"
            message = f"🎉 {player.name} با رتبه {player.finished_rank} بازی را تمام کرد!"
            self._advance_turn()
        else:
            # Bonus turn on rolling 6, capturing opponent, or reaching home
            grant_bonus = (dice == 6) or bool(captured) or reached_home
            if grant_bonus:
                self.dice_value = None
                self.valid_moves = []
                self.turn_phase = "roll"
                if dice != 6:
                    # Capture/home bonus resets consecutive sixes streak
                    self.consecutive_sixes = 0
            else:
                self._advance_turn()

        event = {
            "type": event_type,
            "color": player.color,
            "token_index": token_index,
            "dice": dice,
            "from_progress": old_prog,
            "to_progress": new_prog,
            "path": path,
            "captured": captured,
            "reached_home": reached_home,
            "message": message,
        }
        self.last_event = event
        return event

    def choose_ai_move(self) -> int:
        """Heuristic AI that picks the strongest tactical move."""
        player = self.current_player
        dice = self.dice_value
        if dice is None or not self.valid_moves:
            raise ValueError("AI has no valid moves.")

        if len(self.valid_moves) == 1:
            return self.valid_moves[0]

        def opponent_threat_count(track_idx: int) -> int:
            if track_idx in SAFE_TRACK_INDICES:
                return 0
            threats = 0
            for other in self.players:
                if other.color == player.color or other.is_finished():
                    continue
                for o_prog in other.tokens:
                    o_global = global_track_index(other.color, o_prog)
                    if o_global is None:
                        continue
                    dist = (track_idx - o_global) % TRACK_LENGTH
                    if 1 <= dist <= 6:
                        threats += 1
            return threats

        best_idx = self.valid_moves[0]
        best_score = -10_000.0

        for idx in self.valid_moves:
            cur_prog = player.tokens[idx]
            new_prog = 0 if cur_prog == -1 else cur_prog + dice
            score = 0.0

            # 1. Exact finish into home triangle
            if new_prog == FINISH_PROGRESS:
                score += 140.0

            # 2. Deploy new token from base
            if cur_prog == -1:
                score += 60.0

            # 3. Enter safe home stretch
            if cur_prog <= 50 and new_prog >= HOME_STRETCH_START:
                score += 50.0

            # 4. Capturing opponent
            dest_global = global_track_index(player.color, new_prog)
            if dest_global is not None and dest_global not in SAFE_TRACK_INDICES:
                for other in self.players:
                    if other.color == player.color:
                        continue
                    for o_prog in other.tokens:
                        if global_track_index(other.color, o_prog) == dest_global:
                            score += 110.0 + (o_prog * 0.8)

            # 5. Landing on safe square
            if dest_global is not None and dest_global in SAFE_TRACK_INDICES:
                score += 35.0

            # 6. Escaping current danger
            cur_global = global_track_index(player.color, cur_prog)
            if cur_global is not None:
                cur_threats = opponent_threat_count(cur_global)
                score += cur_threats * 32.0

            # 7. Danger at destination
            if dest_global is not None:
                dest_threats = opponent_threat_count(dest_global)
                score -= dest_threats * 26.0

            # 8. Prefer progressing further tokens slightly
            score += max(cur_prog, 0) * 0.45
            # Small jitter so AI isn't robotic when tied
            score += random.uniform(0.0, 2.0)

            if score > best_score:
                best_score = score
                best_idx = idx

        return best_idx

    def to_dict(self) -> dict[str, Any]:
        return {
            "players": [p.to_dict() for p in self.players],
            "current_turn_idx": self.current_turn_idx,
            "current_color": self.current_player.color,
            "turn_phase": self.turn_phase,
            "dice_value": self.dice_value,
            "consecutive_sixes": self.consecutive_sixes,
            "valid_moves": list(self.valid_moves),
            "rankings": list(self.rankings),
            "turn_number": self.turn_number,
            "last_event": self.last_event,
        }
