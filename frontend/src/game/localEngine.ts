import { GameEvent, LudoGameState, OfflineSetup, PlayerColor, PlayerState } from '../types/ludo';
import { getGlobalTrackIndex, SAFE_TRACK_INDICES } from './boardGeometry';

const FINISH_PROGRESS = 56;
const HOME_STRETCH_START = 51;

const SEAT_COLORS: Record<2 | 3 | 4, PlayerColor[]> = {
  2: ['red', 'yellow'],
  3: ['red', 'green', 'yellow'],
  4: ['red', 'green', 'yellow', 'blue'],
};

const BOT_NAMES = ['ربات آلفا 🤖', 'ربات سینا 🤖', 'ربات کیان 🤖', 'ربات آرش 🤖'];

export function createLocalGame(setup: OfflineSetup, selfName: string, selfAvatar = ''): LudoGameState {
  const colors = SEAT_COLORS[setup.playerCount];
  const players: PlayerState[] = colors.map((color, idx) => {
    const isHuman = idx < setup.humanCount;
    let name: string;
    if (idx === 0) {
      name = setup.playerNames?.[0] || selfName || 'شما';
    } else if (isHuman) {
      name = setup.playerNames?.[idx] || `بازیکن ${idx + 1}`;
    } else {
      name = BOT_NAMES[(idx - setup.humanCount) % BOT_NAMES.length];
    }

    return {
      color,
      user_id: isHuman ? `local_human_${idx}` : `local_bot_${idx}`,
      name,
      avatar: idx === 0 ? selfAvatar : '',
      is_bot: !isHuman,
      connected: true,
      tokens: [-1, -1, -1, -1],
      captures: 0,
      finished_rank: null,
    };
  });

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

function cloneState(state: LudoGameState): LudoGameState {
  return {
    ...state,
    players: state.players.map((p) => ({
      ...p,
      tokens: [...p.tokens] as [number, number, number, number],
    })),
    valid_moves: [...state.valid_moves],
    rankings: [...state.rankings],
  };
}

function isPlayerFinished(p: PlayerState): boolean {
  return p.finished_rank !== null || p.tokens.every((t) => t === FINISH_PROGRESS);
}

export function getValidMoves(player: PlayerState, dice: number): number[] {
  const moves: number[] = [];
  player.tokens.forEach((prog, idx) => {
    if (prog === -1) {
      if (dice === 6) moves.push(idx);
    } else if (prog < FINISH_PROGRESS && prog + dice <= FINISH_PROGRESS) {
      moves.push(idx);
    }
  });
  return moves;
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
    const nextIdx = (state.current_turn_idx + offset) % total;
    if (!isPlayerFinished(state.players[nextIdx])) {
      state.current_turn_idx = nextIdx;
      state.current_color = state.players[nextIdx].color;
      state.turn_phase = 'roll';
      return;
    }
  }
}

export function localRollDice(
  prevState: LudoGameState,
  forcedValue?: number
): { state: LudoGameState; event: GameEvent } {
  const state = cloneState(prevState);
  if (state.turn_phase !== 'roll') {
    return { state, event: state.last_event };
  }

  const player = state.players[state.current_turn_idx];
  const value = forcedValue ?? Math.floor(Math.random() * 6) + 1;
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
      return { state, event };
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
    return { state, event };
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
  return { state, event };
}

export function localMoveToken(
  prevState: LudoGameState,
  tokenIndex: number
): { state: LudoGameState; event: GameEvent } {
  const state = cloneState(prevState);
  if (state.turn_phase !== 'move' || state.dice_value === null) {
    return { state, event: state.last_event };
  }
  if (!state.valid_moves.includes(tokenIndex)) {
    return { state, event: state.last_event };
  }

  const player = state.players[state.current_turn_idx];
  const dice = state.dice_value;
  const oldProg = player.tokens[tokenIndex];
  const newProg = oldProg === -1 ? 0 : oldProg + dice;
  player.tokens[tokenIndex] = newProg;

  const path: number[] =
    oldProg === -1 ? [0] : Array.from({ length: newProg - oldProg }, (_, i) => oldProg + 1 + i);

  const captured: Array<{ color: PlayerColor; token_index: number }> = [];
  const destGlobal = getGlobalTrackIndex(player.color, newProg);
  if (destGlobal !== null && !SAFE_TRACK_INDICES.has(destGlobal)) {
    for (const other of state.players) {
      if (other.color === player.color) continue;
      other.tokens.forEach((oProg, oIdx) => {
        if (getGlobalTrackIndex(other.color, oProg) === destGlobal) {
          other.tokens[oIdx] = -1;
          player.captures += 1;
          captured.push({ color: other.color, token_index: oIdx });
        }
      });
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

  let type: GameEvent['type'] = 'move';
  let message = `${player.name} مهره را حرکت داد.`;
  if (captured.length > 0) {
    type = 'capture';
    message = `${player.name} مهره حریف را زد! یک نوبت اضافه 🔥`;
  } else if (reachedHome) {
    type = 'home';
    message = `مهره ${player.name} به خانه رسید! نوبت اضافه ⭐`;
  }

  if (gameOver) {
    finalizeRemaining(state);
    type = 'game_over';
    const winner = state.players.find((p) => p.color === state.rankings[0])!;
    message = `🏆 ${winner.name} برنده بازی شد!`;
  } else if (playerJustFinished) {
    type = 'player_finished';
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
    type,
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
  return { state, event };
}

export function chooseLocalAiMove(state: LudoGameState): number {
  const player = state.players[state.current_turn_idx];
  const dice = state.dice_value;
  if (dice === null || state.valid_moves.length === 0) return 0;
  if (state.valid_moves.length === 1) return state.valid_moves[0];

  const threatCount = (trackIdx: number): number => {
    if (SAFE_TRACK_INDICES.has(trackIdx)) return 0;
    let threats = 0;
    for (const other of state.players) {
      if (other.color === player.color || isPlayerFinished(other)) continue;
      for (const oProg of other.tokens) {
        const oGlobal = getGlobalTrackIndex(other.color, oProg);
        if (oGlobal === null) continue;
        const dist = (trackIdx - oGlobal + 52) % 52;
        if (dist >= 1 && dist <= 6) threats += 1;
      }
    }
    return threats;
  };

  let bestIdx = state.valid_moves[0];
  let bestScore = -10000;

  for (const idx of state.valid_moves) {
    const curProg = player.tokens[idx];
    const newProg = curProg === -1 ? 0 : curProg + dice;
    let score = 0;

    if (newProg === FINISH_PROGRESS) score += 140;
    if (curProg === -1) score += 60;
    if (curProg <= 50 && newProg >= HOME_STRETCH_START) score += 50;

    const destGlobal = getGlobalTrackIndex(player.color, newProg);
    if (destGlobal !== null && !SAFE_TRACK_INDICES.has(destGlobal)) {
      for (const other of state.players) {
        if (other.color === player.color) continue;
        for (const oProg of other.tokens) {
          if (getGlobalTrackIndex(other.color, oProg) === destGlobal) {
            score += 110 + oProg * 0.8;
          }
        }
      }
    }

    if (destGlobal !== null && SAFE_TRACK_INDICES.has(destGlobal)) {
      score += 35;
    }

    const curGlobal = getGlobalTrackIndex(player.color, curProg);
    if (curGlobal !== null) {
      score += threatCount(curGlobal) * 32;
    }
    if (destGlobal !== null) {
      score -= threatCount(destGlobal) * 26;
    }

    score += Math.max(curProg, 0) * 0.45 + Math.random() * 2;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
}
