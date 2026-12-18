export type PlayerColor = 'red' | 'green' | 'yellow' | 'blue';

export type TurnPhase = 'roll' | 'move' | 'finished';

export interface PlayerState {
  color: PlayerColor;
  user_id: string;
  tg_id?: number | null;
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

export interface LobbyPlayer {
  user_id: string;
  tg_id?: number | null;
  name: string;
  avatar: string;
  is_bot: boolean;
  connected: boolean;
}

export interface RoomState {
  code: string;
  host_id: string;
  max_players: number;
  status: 'waiting' | 'playing' | 'finished';
  lobby_players: LobbyPlayer[];
  game: LudoGameState | null;
}

export interface UserProfile {
  tg_id: number;
  username: string;
  first_name: string;
  last_name: string;
  photo_url: string;
  coins: number;
  rating: number;
  games_played: number;
  games_won: number;
  captures: number;
}

export interface MatchHistoryItem {
  id: number;
  room_code: string;
  mode: string;
  winner_name: string;
  player_count: number;
  finished_at: number;
  color: PlayerColor;
  rank: number;
  captures: number;
  coins_delta: number;
  rating_delta: number;
}

export interface AppConfig {
  bot_username: string;
  miniapp_short_name: string;
}

export type OfflineMode = 'ai' | 'pass_and_play';

export interface OfflineSetup {
  mode: OfflineMode;
  playerCount: 2 | 3 | 4;
  humanCount: number;
  playerNames?: string[];
}
