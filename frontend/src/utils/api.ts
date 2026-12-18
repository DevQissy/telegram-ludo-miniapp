import { AppConfig, MatchHistoryItem, RoomState, UserProfile } from '../types/ludo';
import { getAuthIdentity } from './telegram';

function getAuthHeaders(): HeadersInit {
  const id = getAuthIdentity();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (id.initData) {
    headers['X-Telegram-Init-Data'] = id.initData;
  } else {
    headers['X-Dev-User-Id'] = id.devId;
    headers['X-Dev-User-Name'] = encodeURIComponent(id.devName);
  }
  return headers;
}

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: {
      ...getAuthHeaders(),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || 'خطا در ارتباط با سرور');
  }
  return data as T;
}

export async function fetchMe(): Promise<{ user: UserProfile; config: AppConfig }> {
  return apiRequest('/api/me');
}

export async function fetchLeaderboard(): Promise<{ leaderboard: UserProfile[] }> {
  return apiRequest('/api/leaderboard');
}

export async function fetchHistory(): Promise<{ history: MatchHistoryItem[] }> {
  return apiRequest('/api/history');
}

export async function createOnlineRoom(maxPlayers: number): Promise<{ room: RoomState }> {
  return apiRequest('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ max_players: maxPlayers }),
  });
}

export async function joinOnlineRoom(code: string): Promise<{ room: RoomState }> {
  return apiRequest(`/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}/join`, {
    method: 'POST',
  });
}

export async function recordOfflineMatch(payload: {
  mode: string;
  players: Array<{
    display_name: string;
    color: string;
    rank: number;
    captures: number;
    is_bot: boolean;
    is_self: boolean;
  }>;
}): Promise<{ match_id: number; user: UserProfile }> {
  return apiRequest('/api/matches/offline', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function buildRoomWsUrl(code: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const id = getAuthIdentity();
  const params = new URLSearchParams();
  if (id.initData) {
    params.set('init_data', id.initData);
  } else {
    params.set('dev_id', id.devId);
    params.set('dev_name', id.devName);
  }
  return `${protocol}//${window.location.host}/ws/room/${encodeURIComponent(code.toUpperCase())}?${params.toString()}`;
}
