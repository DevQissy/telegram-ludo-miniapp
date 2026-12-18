export interface DbUser {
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
  created_at?: number;
  updated_at?: number;
}

export interface MatchPlayerSummary {
  tg_id: number | null;
  display_name: string;
  color: string;
  rank: number;
  captures: number;
  is_bot: boolean;
}

export async function upsertUser(
  db: D1Database,
  params: {
    tg_id: number;
    first_name: string;
    last_name?: string;
    username?: string;
    photo_url?: string;
  }
): Promise<DbUser | null> {
  const now = Math.floor(Date.now() / 1000);
  await db
    .prepare(
      `INSERT INTO users (tg_id, username, first_name, last_name, photo_url, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(tg_id) DO UPDATE SET
         username = excluded.username,
         first_name = excluded.first_name,
         last_name = excluded.last_name,
         photo_url = CASE WHEN excluded.photo_url != '' THEN excluded.photo_url ELSE users.photo_url END,
         updated_at = excluded.updated_at`
    )
    .bind(
      params.tg_id,
      params.username ?? '',
      params.first_name,
      params.last_name ?? '',
      params.photo_url ?? '',
      now,
      now
    )
    .run();

  return getUser(db, params.tg_id);
}

export async function getUser(db: D1Database, tgId: number): Promise<DbUser | null> {
  const row = await db
    .prepare('SELECT * FROM users WHERE tg_id = ?')
    .bind(tgId)
    .first<DbUser>();
  return row ?? null;
}

export async function recordMatch(
  db: D1Database,
  roomCode: string,
  mode: string,
  players: MatchPlayerSummary[]
): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const winner = players.reduce((best, cur) => (cur.rank < best.rank ? cur : best), players[0]);
  const winnerTgId = winner && !winner.is_bot ? winner.tg_id : null;
  const winnerName = winner?.display_name ?? 'برنده';

  const insertMatch = await db
    .prepare(
      `INSERT INTO matches (room_code, mode, winner_tg_id, winner_name, player_count, finished_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .bind(roomCode, mode, winnerTgId, winnerName, players.length, now)
    .run();

  const matchId = Number(insertMatch.meta.last_row_id ?? 0);
  const statements: D1PreparedStatement[] = [];

  for (const p of players) {
    const rank = Number(p.rank);
    const captures = Number(p.captures ?? 0);
    const isBot = Boolean(p.is_bot);
    const tgId = isBot ? null : p.tg_id;

    let coinsDelta: number;
    let ratingDelta: number;
    if (mode === 'online') {
      const coinTable: Record<number, number> = { 1: 120, 2: 50, 3: 20, 4: 10 };
      const ratingTable: Record<number, number> = { 1: 30, 2: 10, 3: -8, 4: -15 };
      coinsDelta = (coinTable[rank] ?? 10) + captures * 10;
      ratingDelta = ratingTable[rank] ?? 0;
    } else {
      coinsDelta = (rank === 1 ? 50 : 15) + captures * 5;
      ratingDelta = rank === 1 ? 10 : 0;
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO match_players (
             match_id, tg_id, display_name, color, rank, captures, is_bot, coins_delta, rating_delta
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          matchId,
          tgId,
          p.display_name,
          p.color,
          rank,
          captures,
          isBot ? 1 : 0,
          isBot ? 0 : coinsDelta,
          isBot ? 0 : ratingDelta
        )
    );

    if (tgId !== null) {
      statements.push(
        db
          .prepare(
            `UPDATE users
             SET coins = MAX(0, coins + ?),
                 rating = MAX(100, rating + ?),
                 games_played = games_played + 1,
                 games_won = games_won + ?,
                 captures = captures + ?,
                 updated_at = ?
             WHERE tg_id = ?`
          )
          .bind(coinsDelta, ratingDelta, rank === 1 ? 1 : 0, captures, now, tgId)
      );
    }
  }

  if (statements.length > 0) {
    await db.batch(statements);
  }
  return matchId;
}

export async function getLeaderboard(db: D1Database, limit = 30): Promise<DbUser[]> {
  const safeLimit = Math.max(1, Math.min(limit, 100));
  const res = await db
    .prepare(
      `SELECT tg_id, username, first_name, last_name, photo_url,
              coins, rating, games_played, games_won, captures
       FROM users
       ORDER BY rating DESC, games_won DESC, coins DESC
       LIMIT ?`
    )
    .bind(safeLimit)
    .all<DbUser>();
  return res.results ?? [];
}

export async function getUserHistory(
  db: D1Database,
  tgId: number,
  limit = 20
): Promise<Record<string, unknown>[]> {
  const safeLimit = Math.max(1, Math.min(limit, 50));
  const res = await db
    .prepare(
      `SELECT m.id, m.room_code, m.mode, m.winner_name, m.player_count, m.finished_at,
              mp.color, mp.rank, mp.captures, mp.coins_delta, mp.rating_delta
       FROM match_players mp
       JOIN matches m ON m.id = mp.match_id
       WHERE mp.tg_id = ?
       ORDER BY m.finished_at DESC
       LIMIT ?`
    )
    .bind(tgId, safeLimit)
    .all<Record<string, unknown>>();
  return res.results ?? [];
}
