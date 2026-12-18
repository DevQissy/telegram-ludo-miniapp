export type PlayerColor = 'red' | 'green' | 'yellow' | 'blue';
export type TurnPhase = 'roll' | 'move' | 'finished';

export const START_INDEX: Record<PlayerColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

export const SAFE_TRACK_INDICES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);
export const TRACK_LENGTH = 52;
export const HOME_STRETCH_START = 51;
export const FINISH_PROGRESS = 56;

export const SEAT_COLORS_BY_COUNT: Record<number, PlayerColor[]> = {
  2: ['red', 'yellow'],
  3: ['red', 'green', 'yellow'],
  4: ['red', 'green', 'yellow', 'blue'],
};

export interface PlayerState {
  color: PlayerColor;
  user_id: string;
  tg_id: number | null;
  name: string;
  avatar: string;
  is_bot: boolean;
  connected: boolean;
  tokens: [number, number, number, number];
  captures: number;
  finished_rank: number | null;
}

export interface GameEvent {
  type:
    | 'game_started'
    | 'rolled'
    | 'no_moves'
    | 'three_sixes'
    | 'move'
    | 'capture'
    | 'home'
    | 'player_finished'
    | 'game_over';
  color: PlayerColor;
  token_index?: number;
  dice?: number;
  from_progress?: number;
  to_progress?: number;
  path?: number[];
  captured?: Array<{ color: PlayerColor; token_index: number }>;
  reached_home?: boolean;
  valid_moves?: number[];
  message: string;
}

export interface LudoGameState {
  players: PlayerState[];
  current_turn_idx: number;
  current_color: PlayerColor;
  turn_phase: TurnPhase;
  dice_value: number | null;
  consecutive_sixes: number;
  valid_moves: number[];
  rankings: PlayerColor[];
  turn_number: number;
  last_event: GameEvent;
}

export function secureRandomInt(min: number, max: number): number {
  const range = max - min + 1;
  const maxUnbiased = Math.floor(256 / range) * range;
  const buf = new Uint8Array(1);
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= maxUnbiased);
  return min + (val % range);
}

export function globalTrackIndex(color: PlayerColor, progress: number): number | null {
  if (progress >= 0 && progress <= 50) {
    return (START_INDEX[color] + progress) % TRACK_LENGTH;
  }
  return null;
}

export function isPlayerFinished(p: PlayerState): boolean {
  return p.finished_rank !== null || p.tokens.every((t) => t === FINISH_PROGRESS);
}

export function createGameState(players: PlayerState[]): LudoGameState {
  if (players.length < 2 || players.length > 4) {
    throw new Error('بازی لدو بین ۲ تا ۴ بازیکن نیاز دارد.');
  }
  return {
    players,
    current_turn_idx: 0,
    current_color: players[0].color,
    turn_phase: 'roll',
    dice_value: null,
    consecutive_sixes: 0,
    valid_moves: [],
    rankings: [],
    turn_number: 1,
    last_event: {
      type: 'game_started',
      color: players[0].color,
      message: `نوبت ${players[0].name} است`,
    },
  };
}

export function getValidMoves(player: PlayerState, dice: number): number[] {
  const valid: number[] = [];
  for (let idx = 0; idx < player.tokens.length; idx++) {
    const prog = player.tokens[idx];
    if (prog === -1) {
      if (dice === 6) valid.push(idx);
    } else if (prog < FINISH_PROGRESS && prog + dice <= FINISH_PROGRESS) {
      valid.push(idx);
    }
  }
  return valid;
}

function finalizeRemaining(state: LudoGameState): void {
  const unfinished = state.players.filter((p) => !isPlayerFinished(p));
  unfinished.sort((a, b) => {
    const aHome = a.tokens.filter((t) => t === FINISH_PROGRESS).length;
    const bHome = b.tokens.filter((t) => t === FINISH_PROGRESS).length;
    if (bHome !== aHome) return bHome - aHome;
    const aSum = a.tokens.reduce((acc, v) => acc + Math.max(v, -1), 0);
    const bSum = b.tokens.reduce((acc, v) => acc + Math.max(v, -1), 0);
    if (bSum !== aSum) return bSum - aSum;
    return b.captures - a.captures;
  });
  for (const p of unfinished) {
    p.finished_rank = state.rankings.length + 1;
    state.rankings.push(p.color);
  }
  state.turn_phase = 'finished';
  state.valid_moves = [];
}

function advanceTurn(state: LudoGameState): void {
  state.dice_value = null;
  state.valid_moves = [];
  state.consecutive_sixes = 0;
  state.turn_number += 1;

  const unfinished = state.players.filter((p) => !isPlayerFinished(p));
  if (unfinished.length <= 1) {
    finalizeRemaining(state);
    return;
  }

  const total = state.players.length;
  for (let offset = 1; offset <= total; offset++) {
    const nxt = (state.current_turn_idx + offset) % total;
    if (!isPlayerFinished(state.players[nxt])) {
      state.current_turn_idx = nxt;
      state.current_color = state.players[nxt].color;
      state.turn_phase = 'roll';
      return;
    }
  }
}

export function applyRollDice(
  state: LudoGameState,
  userId: string,
  forcedValue?: number
): GameEvent {
  if (state.turn_phase !== 'roll') {
    throw new Error('الان زمان انداختن تاس نیست.');
  }
  const player = state.players[state.current_turn_idx];
  if (player.user_id !== userId) {
    throw new Error('نوبت شما نیست.');
  }

  const value = forcedValue ?? secureRandomInt(1, 6);
  if (value < 1 || value > 6) {
    throw new Error('مقدار تاس نامعتبر است.');
  }
  state.dice_value = value;

  if (value === 6) {
    state.consecutive_sixes += 1;
    if (state.consecutive_sixes >= 3) {
      const event: GameEvent = {
        type: 'three_sixes',
        color: player.color,
        dice: value,
        message: `${player.name} سه بار پشت‌سرهم ۶ آورد! نوبت سوخت.`,
      };
      state.last_event = event;
      advanceTurn(state);
      return event;
    }
  } else {
    state.consecutive_sixes = 0;
  }

  const valid = getValidMoves(player, value);
  state.valid_moves = valid;

  if (valid.length === 0) {
    const event: GameEvent = {
      type: 'no_moves',
      color: player.color,
      dice: value,
      message: `${player.name} عدد ${value} آورد ولی حرکتی ممکن نیست.`,
    };
    state.last_event = event;
    advanceTurn(state);
    return event;
  }

  state.turn_phase = 'move';
  const event: GameEvent = {
    type: 'rolled',
    color: player.color,
    dice: value,
    valid_moves: [...valid],
    message: `${player.name} عدد ${value} آورد.`,
  };
  state.last_event = event;
  return event;
}

export function applyMoveToken(
  state: LudoGameState,
  userId: string,
  tokenIndex: number
): GameEvent {
  if (state.turn_phase !== 'move' || state.dice_value === null) {
    throw new Error('الان زمان حرکت مهره نیست.');
  }
  const player = state.players[state.current_turn_idx];
  if (player.user_id !== userId) {
    throw new Error('نوبت شما نیست.');
  }
  if (!state.valid_moves.includes(tokenIndex)) {
    throw new Error('این مهره قابل حرکت نیست.');
  }

  const dice = state.dice_value;
  const oldProg = player.tokens[tokenIndex];
  const newProg = oldProg === -1 ? 0 : oldProg + dice;
  player.tokens[tokenIndex] = newProg;

  const path =
    oldProg === -1 ? [0] : Array.from({ length: newProg - oldProg }, (_, i) => oldProg + 1 + i);

  const captured: Array<{ color: PlayerColor; token_index: number }> = [];
  const destGlobal = globalTrackIndex(player.color, newProg);
  if (destGlobal !== null && !SAFE_TRACK_INDICES.has(destGlobal)) {
    for (const other of state.players) {
      if (other.color === player.color) continue;
      for (let oIdx = 0; oIdx < other.tokens.length; oIdx++) {
        if (globalTrackIndex(other.color, other.tokens[oIdx]) === destGlobal) {
          other.tokens[oIdx] = -1;
          player.captures += 1;
          captured.push({ color: other.color, token_index: oIdx });
        }
      }
    }
  }

  const reachedHome = newProg === FINISH_PROGRESS;
  let playerJustFinished = false;
  if (player.tokens.every((t) => t === FINISH_PROGRESS) && player.finished_rank === null) {
    player.finished_rank = state.rankings.length + 1;
    state.rankings.push(player.color);
    playerJustFinished = true;
  }

  const unfinished = state.players.filter((p) => !isPlayerFinished(p));
  const humansUnfinished = unfinished.filter((p) => !p.is_bot);
  const gameOver =
    unfinished.length <= 1 ||
    (playerJustFinished &&
      humansUnfinished.length === 0 &&
      state.players.some((p) => !p.is_bot));

  let eventType: GameEvent['type'] = 'move';
  let message = `${player.name} مهره را حرکت داد.`;
  if (captured.length > 0) {
    eventType = 'capture';
    message = `${player.name} مهره حریف را زد! یک نوبت اضافه 🔥`;
  } else if (reachedHome) {
    eventType = 'home';
    message = `مهره ${player.name} به خانه رسید! نوبت اضافه ⭐`;
  }

  if (gameOver) {
    finalizeRemaining(state);
    eventType = 'game_over';
    const winner = state.players.find((p) => p.color === state.rankings[0])!;
    message = `🏆 ${winner.name} برنده بازی شد!`;
  } else if (playerJustFinished) {
    eventType = 'player_finished';
    message = `🎉 ${player.name} با رتبه ${player.finished_rank} بازی را تمام کرد!`;
    advanceTurn(state);
  } else {
    const grantBonus = dice === 6 || captured.length > 0 || reachedHome;
    if (grantBonus) {
      state.dice_value = null;
      state.valid_moves = [];
      state.turn_phase = 'roll';
      if (dice !== 6) {
        state.consecutive_sixes = 0;
      }
    } else {
      advanceTurn(state);
    }
  }

  const event: GameEvent = {
    type: eventType,
    color: player.color,
    token_index: tokenIndex,
    dice,
    from_progress: oldProg,
    to_progress: newProg,
    path,
    captured,
    reached_home: reachedHome,
    message,
  };
  state.last_event = event;
  return event;
}

export function chooseAiMove(state: LudoGameState): number {
  const player = state.players[state.current_turn_idx];
  const dice = state.dice_value;
  if (dice === null || state.valid_moves.length === 0) {
    throw new Error('ربات حرکت معتبری ندارد.');
  }
  if (state.valid_moves.length === 1) {
    return state.valid_moves[0];
  }

  const threatCount = (trackIdx: number): number => {
    if (SAFE_TRACK_INDICES.has(trackIdx)) return 0;
    let threats = 0;
    for (const other of state.players) {
      if (other.color === player.color || isPlayerFinished(other)) continue;
      for (const oProg of other.tokens) {
        const oGlobal = globalTrackIndex(other.color, oProg);
        if (oGlobal === null) continue;
        const dist = (trackIdx - oGlobal + TRACK_LENGTH) % TRACK_LENGTH;
        if (dist >= 1 && dist <= 6) threats += 1;
      }
    }
    return threats;
  };

  let bestIdx = state.valid_moves[0];
  let bestScore = -10_000;

  for (const idx of state.valid_moves) {
    const curProg = player.tokens[idx];
    const newProg = curProg === -1 ? 0 : curProg + dice;
    let score = 0;

    if (newProg === FINISH_PROGRESS) score += 140;
    if (curProg === -1) score += 60;
    if (curProg <= 50 && newProg >= HOME_STRETCH_START) score += 50;

    const destGlobal = globalTrackIndex(player.color, newProg);
    if (destGlobal !== null && !SAFE_TRACK_INDICES.has(destGlobal)) {
      for (const other of state.players) {
        if (other.color === player.color) continue;
        for (const oProg of other.tokens) {
          if (globalTrackIndex(other.color, oProg) === destGlobal) {
            score += 110 + oProg * 0.8;
          }
        }
      }
    }

    if (destGlobal !== null && SAFE_TRACK_INDICES.has(destGlobal)) {
      score += 35;
    }

    const curGlobal = globalTrackIndex(player.color, curProg);
    if (curGlobal !== null) {
      score += threatCount(curGlobal) * 32;
    }
    if (destGlobal !== null) {
      score -= threatCount(destGlobal) * 26;
    }

    score += Math.max(curProg, 0) * 0.45 + secureRandomInt(0, 20) / 10;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
}
