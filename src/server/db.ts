import fs from 'fs';
import path from 'path';
import { DatabaseSync } from 'node:sqlite';
import { getRankTier, getXpForLevel } from '../shared/rules.ts';
import { ACHIEVEMENTS_CATALOG, COSMETICS } from '../shared/catalog.ts';
import type { CardColor, LeaderboardEntry, MatchHistoryRecord, MissionRecord, RoomMode, UserProfile } from '../shared/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'kroma.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE,
    password_hash TEXT,
    is_guest INTEGER DEFAULT 0,
    avatar_id TEXT DEFAULT 'tactician',
    avatar_frame TEXT DEFAULT 'none',
    card_back TEXT DEFAULT 'classic_obsidian',
    table_theme TEXT DEFAULT 'emerald_felt',
    level INTEGER DEFAULT 1,
    xp INTEGER DEFAULT 0,
    coins INTEGER DEFAULT 350,
    rating INTEGER DEFAULT 1000,
    games_played INTEGER DEFAULT 0,
    games_won INTEGER DEFAULT 0,
    games_lost INTEGER DEFAULT 0,
    total_cards_played INTEGER DEFAULT 0,
    wild_cards_played INTEGER DEFAULT 0,
    color_red INTEGER DEFAULT 0,
    color_blue INTEGER DEFAULT 0,
    color_green INTEGER DEFAULT 0,
    color_yellow INTEGER DEFAULT 0,
    current_streak INTEGER DEFAULT 0,
    best_streak INTEGER DEFAULT 0,
    daily_last_claim TEXT,
    daily_streak INTEGER DEFAULT 0,
    unlocked_cosmetics TEXT DEFAULT '["classic_obsidian","none","emerald_felt"]',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS friends (
    user_id TEXT NOT NULL,
    friend_id TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, friend_id)
  );

  CREATE TABLE IF NOT EXISTS user_achievements (
    user_id TEXT NOT NULL,
    achievement_id TEXT NOT NULL,
    unlocked_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, achievement_id)
  );

  CREATE TABLE IF NOT EXISTS user_missions (
    user_id TEXT NOT NULL,
    mission_id TEXT NOT NULL,
    period TEXT NOT NULL,
    progress INTEGER DEFAULT 0,
    target INTEGER NOT NULL,
    claimed INTEGER DEFAULT 0,
    reset_key TEXT NOT NULL,
    PRIMARY KEY(user_id, mission_id, reset_key)
  );

  CREATE TABLE IF NOT EXISTS match_history (
    id TEXT PRIMARY KEY,
    mode TEXT NOT NULL,
    winner_id TEXT NOT NULL,
    winner_name TEXT NOT NULL,
    players_json TEXT NOT NULL,
    duration_sec INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS reports (
    id TEXT PRIMARY KEY,
    reporter_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    reason TEXT NOT NULL,
    room_id TEXT,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_invites (
    id TEXT PRIMARY KEY,
    from_user_id TEXT NOT NULL,
    to_user_id TEXT NOT NULL,
    room_code TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

export interface DbUserRow {
  id: string;
  username: string;
  email: string | null;
  password_hash: string | null;
  is_guest: number;
  avatar_id: string;
  avatar_frame: string;
  card_back: string;
  table_theme: string;
  level: number;
  xp: number;
  coins: number;
  rating: number;
  games_played: number;
  games_won: number;
  games_lost: number;
  total_cards_played: number;
  wild_cards_played: number;
  color_red: number;
  color_blue: number;
  color_green: number;
  color_yellow: number;
  current_streak: number;
  best_streak: number;
  daily_last_claim: string | null;
  daily_streak: number;
  unlocked_cosmetics: string;
  created_at: number;
}

export function getUserRowById(id: string): DbUserRow | undefined {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) as DbUserRow | undefined;
}

export function getUserProfileById(id: string, onlineUserIds?: Set<string>): UserProfile | null {
  const row = getUserRowById(id);
  if (!row) return null;

  const achievementsRows = db
    .prepare('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ?')
    .all(id) as { achievement_id: string; unlocked_at: number }[];

  const colorCounts: Record<CardColor, number> = {
    red: row.color_red,
    blue: row.color_blue,
    green: row.color_green,
    yellow: row.color_yellow,
  };
  const favColor = (Object.entries(colorCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'red') as CardColor;

  let unlocked: string[] = ['classic_obsidian', 'none', 'emerald_felt'];
  try {
    unlocked = JSON.parse(row.unlocked_cosmetics);
  } catch {
    // default fallback
  }

  const winRate = row.games_played > 0 ? Math.round((row.games_won / row.games_played) * 100) : 0;

  return {
    id: row.id,
    username: row.username,
    email: row.email,
    isGuest: Boolean(row.is_guest),
    avatarId: row.avatar_id,
    avatarFrame: row.avatar_frame,
    cardBack: row.card_back,
    tableTheme: row.table_theme,
    level: row.level,
    xp: row.xp,
    xpToNextLevel: getXpForLevel(row.level),
    coins: row.coins,
    rating: row.rating,
    rankTier: getRankTier(row.rating),
    gamesPlayed: row.games_played,
    gamesWon: row.games_won,
    gamesLost: row.games_lost,
    winRate,
    totalCardsPlayed: row.total_cards_played,
    favoriteColor: favColor,
    currentStreak: row.current_streak,
    bestStreak: row.best_streak,
    dailyLastClaim: row.daily_last_claim,
    dailyStreak: row.daily_streak,
    unlockedCosmetics: unlocked,
    achievements: achievementsRows.map((a) => ({ id: a.achievement_id, unlockedAt: a.unlocked_at })),
    isOnline: onlineUserIds ? onlineUserIds.has(row.id) : undefined,
  };
}

export function grantXpAndCoins(userId: string, xpGain: number, coinsGain: number): void {
  const row = getUserRowById(userId);
  if (!row) return;
  let level = row.level;
  let xp = row.xp + xpGain;
  while (xp >= getXpForLevel(level)) {
    xp -= getXpForLevel(level);
    level += 1;
  }
  const coins = Math.max(0, row.coins + coinsGain);
  db.prepare('UPDATE users SET level = ?, xp = ?, coins = ? WHERE id = ?').run(level, xp, coins, userId);
}

export function unlockAchievement(userId: string, achievementId: string): boolean {
  const existing = db
    .prepare('SELECT 1 FROM user_achievements WHERE user_id = ? AND achievement_id = ?')
    .get(userId, achievementId);
  if (existing) return false;
  const def = ACHIEVEMENTS_CATALOG.find((a) => a.id === achievementId);
  if (!def) return false;

  db.prepare('INSERT INTO user_achievements (user_id, achievement_id, unlocked_at) VALUES (?, ?, ?)').run(
    userId,
    achievementId,
    Date.now()
  );
  grantXpAndCoins(userId, def.rewardXp, def.rewardCoins);
  return true;
}

function getMissionResetKeys() {
  const now = new Date();
  const dailyKey = now.toISOString().slice(0, 10);
  const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const days = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
  const weekNum = Math.ceil((days + startOfYear.getUTCDay() + 1) / 7);
  const weeklyKey = `${now.getUTCFullYear()}-W${weekNum}`;
  return { dailyKey, weeklyKey };
}

export const MISSION_TEMPLATES = [
  {
    id: 'daily_play_3',
    title: 'Daily Warmup',
    description: 'Complete 3 matches in any game mode.',
    period: 'daily' as const,
    target: 3,
    rewardXp: 80,
    rewardCoins: 90,
  },
  {
    id: 'daily_win_1',
    title: 'Daily Victor',
    description: 'Win 1 match today.',
    period: 'daily' as const,
    target: 1,
    rewardXp: 100,
    rewardCoins: 120,
  },
  {
    id: 'daily_cards_25',
    title: 'Card Slinger',
    description: 'Play 25 cards across matches today.',
    period: 'daily' as const,
    target: 25,
    rewardXp: 70,
    rewardCoins: 80,
  },
  {
    id: 'weekly_win_7',
    title: 'Weekly Contender',
    description: 'Win 7 matches this week.',
    period: 'weekly' as const,
    target: 7,
    rewardXp: 350,
    rewardCoins: 450,
  },
  {
    id: 'weekly_online_3',
    title: 'Online Rival',
    description: 'Complete 3 online multiplayer matches this week.',
    period: 'weekly' as const,
    target: 3,
    rewardXp: 280,
    rewardCoins: 360,
  },
];

export function ensureUserMissions(userId: string): MissionRecord[] {
  const { dailyKey, weeklyKey } = getMissionResetKeys();
  const insertStmt = db.prepare(
    'INSERT OR IGNORE INTO user_missions (user_id, mission_id, period, progress, target, claimed, reset_key) VALUES (?, ?, ?, 0, ?, 0, ?)'
  );
  for (const tpl of MISSION_TEMPLATES) {
    const key = tpl.period === 'daily' ? dailyKey : weeklyKey;
    insertStmt.run(userId, tpl.id, tpl.period, tpl.target, key);
  }

  return MISSION_TEMPLATES.map((tpl) => {
    const key = tpl.period === 'daily' ? dailyKey : weeklyKey;
    const row = db
      .prepare(
        'SELECT progress, claimed FROM user_missions WHERE user_id = ? AND mission_id = ? AND reset_key = ?'
      )
      .get(userId, tpl.id, key) as { progress: number; claimed: number } | undefined;
    return {
      id: tpl.id,
      title: tpl.title,
      description: tpl.description,
      period: tpl.period,
      progress: Math.min(tpl.target, row?.progress ?? 0),
      target: tpl.target,
      rewardXp: tpl.rewardXp,
      rewardCoins: tpl.rewardCoins,
      claimed: Boolean(row?.claimed),
    };
  });
}

export function incrementMissionProgress(userId: string, missionId: string, amount: number): void {
  ensureUserMissions(userId);
  const tpl = MISSION_TEMPLATES.find((t) => t.id === missionId);
  if (!tpl) return;
  const { dailyKey, weeklyKey } = getMissionResetKeys();
  const key = tpl.period === 'daily' ? dailyKey : weeklyKey;
  db.prepare(
    'UPDATE user_missions SET progress = MIN(target, progress + ?) WHERE user_id = ? AND mission_id = ? AND reset_key = ?'
  ).run(amount, userId, missionId, key);
}

export function recordMatchCompletion(params: {
  matchId: string;
  mode: RoomMode;
  winnerId: string;
  winnerName: string;
  durationSec: number;
  participants: {
    userId: string;
    username: string;
    isBot: boolean;
    isWinner: boolean;
    cardsRemaining: number;
    cardsPlayed: number;
    wildsPlayed: number;
    colorPlays: Record<CardColor, number>;
    ratingDelta: number;
    xpEarned: number;
    coinsEarned: number;
    calledUnoAndWon: boolean;
    peakCardsHeld: number;
  }[];
}): Record<string, string[]> {
  const newlyUnlockedByUser: Record<string, string[]> = {};
  const now = Date.now();

  db.prepare(
    'INSERT INTO match_history (id, mode, winner_id, winner_name, players_json, duration_sec, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    params.matchId,
    params.mode,
    params.winnerId,
    params.winnerName,
    JSON.stringify(
      params.participants.map((p) => ({
        id: p.userId,
        username: p.username,
        cardsRemaining: p.cardsRemaining,
        isWinner: p.isWinner,
      }))
    ),
    params.durationSec,
    now
  );

  for (const p of params.participants) {
    if (p.isBot) continue;
    const row = getUserRowById(p.userId);
    if (!row) continue;

    const newStreak = p.isWinner ? row.current_streak + 1 : 0;
    const bestStreak = Math.max(row.best_streak, newStreak);
    const newRating = Math.max(400, row.rating + p.ratingDelta);

    db.prepare(
      `UPDATE users SET
        games_played = games_played + 1,
        games_won = games_won + ?,
        games_lost = games_lost + ?,
        total_cards_played = total_cards_played + ?,
        wild_cards_played = wild_cards_played + ?,
        color_red = color_red + ?,
        color_blue = color_blue + ?,
        color_green = color_green + ?,
        color_yellow = color_yellow + ?,
        current_streak = ?,
        best_streak = ?,
        rating = ?
      WHERE id = ?`
    ).run(
      p.isWinner ? 1 : 0,
      p.isWinner ? 0 : 1,
      p.cardsPlayed,
      p.wildsPlayed,
      p.colorPlays.red,
      p.colorPlays.blue,
      p.colorPlays.green,
      p.colorPlays.yellow,
      newStreak,
      bestStreak,
      newRating,
      p.userId
    );

    grantXpAndCoins(p.userId, p.xpEarned, p.coinsEarned);

    // Update missions
    incrementMissionProgress(p.userId, 'daily_play_3', 1);
    incrementMissionProgress(p.userId, 'daily_cards_25', p.cardsPlayed);
    if (p.isWinner) {
      incrementMissionProgress(p.userId, 'daily_win_1', 1);
      incrementMissionProgress(p.userId, 'weekly_win_7', 1);
    }
    if (params.mode === 'quick' || params.mode === 'private') {
      incrementMissionProgress(p.userId, 'weekly_online_3', 1);
    }

    // Check achievements
    const updatedRow = getUserRowById(p.userId)!;
    const unlocked: string[] = [];
    const tryUnlock = (id: string) => {
      if (unlockAchievement(p.userId, id)) unlocked.push(id);
    };

    if (p.isWinner) {
      tryUnlock('first_victory');
      if (p.calledUnoAndWon) tryUnlock('uno_master');
      if (p.peakCardsHeld >= 10) tryUnlock('perfect_comeback');
      if (updatedRow.games_won >= 10) tryUnlock('wins_10');
      if (updatedRow.games_won >= 50) tryUnlock('wins_50');
      if (updatedRow.games_won >= 100) tryUnlock('wins_100');
      if (updatedRow.current_streak >= 3) tryUnlock('win_streak_3');
      if (params.mode === 'quick' || params.mode === 'private') tryUnlock('multiplayer_champ');
    }
    if (updatedRow.wild_cards_played >= 25) {
      tryUnlock('wild_expert');
    }

    newlyUnlockedByUser[p.userId] = unlocked;
  }

  return newlyUnlockedByUser;
}

export function getLeaderboard(params: {
  scope: 'global' | 'friends';
  timeframe: 'all' | 'weekly' | 'monthly';
  userId?: string;
}): LeaderboardEntry[] {
  let rows: DbUserRow[] = [];

  if (params.scope === 'friends' && params.userId) {
    rows = db
      .prepare(
        `SELECT u.* FROM users u
         WHERE u.id = ?
            OR u.id IN (
              SELECT CASE WHEN f.user_id = ? THEN f.friend_id ELSE f.user_id END
              FROM friends f
              WHERE (f.user_id = ? OR f.friend_id = ?) AND f.status = 'accepted'
            )
         ORDER BY u.rating DESC, u.games_won DESC
         LIMIT 50`
      )
      .all(params.userId, params.userId, params.userId, params.userId) as unknown as DbUserRow[];
  } else {
    rows = db
      .prepare(
        `SELECT * FROM users
         WHERE games_played > 0 OR is_guest = 0
         ORDER BY rating DESC, games_won DESC, created_at ASC
         LIMIT 50`
      )
      .all() as unknown as DbUserRow[];
  }

  // Filter / adjust by timeframe using match_history if weekly/monthly
  if (params.timeframe === 'weekly' || params.timeframe === 'monthly') {
    const windowMs = params.timeframe === 'weekly' ? 7 * 86400000 : 30 * 86400000;
    const cutoff = Date.now() - windowMs;
    const recentMatches = db
      .prepare('SELECT winner_id, players_json FROM match_history WHERE created_at >= ?')
      .all(cutoff) as { winner_id: string; players_json: string }[];

    const winsMap = new Map<string, number>();
    const gamesMap = new Map<string, number>();
    for (const m of recentMatches) {
      winsMap.set(m.winner_id, (winsMap.get(m.winner_id) ?? 0) + 1);
      try {
        const players = JSON.parse(m.players_json) as { id: string }[];
        for (const pl of players) {
          gamesMap.set(pl.id, (gamesMap.get(pl.id) ?? 0) + 1);
        }
      } catch {
        // ignore
      }
    }

    return rows
      .filter((r) => (gamesMap.get(r.id) ?? 0) > 0)
      .sort((a, b) => (winsMap.get(b.id) ?? 0) - (winsMap.get(a.id) ?? 0) || b.rating - a.rating)
      .map((r, idx) => {
        const played = gamesMap.get(r.id) ?? 0;
        const won = winsMap.get(r.id) ?? 0;
        return {
          rank: idx + 1,
          id: r.id,
          username: r.username,
          avatarId: r.avatar_id,
          avatarFrame: r.avatar_frame,
          level: r.level,
          rating: r.rating,
          rankTier: getRankTier(r.rating),
          gamesWon: won,
          gamesPlayed: played,
          winRate: played > 0 ? Math.round((won / played) * 100) : 0,
        };
      });
  }

  return rows.map((r, idx) => ({
    rank: idx + 1,
    id: r.id,
    username: r.username,
    avatarId: r.avatar_id,
    avatarFrame: r.avatar_frame,
    level: r.level,
    rating: r.rating,
    rankTier: getRankTier(r.rating),
    gamesWon: r.games_won,
    gamesPlayed: r.games_played,
    winRate: r.games_played > 0 ? Math.round((r.games_won / r.games_played) * 100) : 0,
  }));
}

export function getUserMatchHistory(userId: string): MatchHistoryRecord[] {
  const rows = db
    .prepare('SELECT * FROM match_history ORDER BY created_at DESC LIMIT 80')
    .all() as {
    id: string;
    mode: RoomMode;
    winner_id: string;
    winner_name: string;
    players_json: string;
    duration_sec: number;
    created_at: number;
  }[];

  const filtered: MatchHistoryRecord[] = [];
  for (const r of rows) {
    try {
      const players = JSON.parse(r.players_json) as {
        id: string;
        username: string;
        cardsRemaining: number;
        isWinner: boolean;
      }[];
      if (players.some((p) => p.id === userId)) {
        filtered.push({
          id: r.id,
          mode: r.mode,
          winnerId: r.winner_id,
          winnerName: r.winner_name,
          players,
          durationSec: r.duration_sec,
          createdAt: r.created_at,
        });
      }
    } catch {
      // ignore
    }
    if (filtered.length >= 20) break;
  }
  return filtered;
}

export function purchaseCosmeticItem(userId: string, cosmeticId: string): { ok: boolean; error?: string } {
  const item = COSMETICS.find((c) => c.id === cosmeticId);
  if (!item) return { ok: false, error: 'Cosmetic item not found.' };
  const row = getUserRowById(userId);
  if (!row) return { ok: false, error: 'User not found.' };

  let unlocked: string[] = [];
  try {
    unlocked = JSON.parse(row.unlocked_cosmetics);
  } catch {
    unlocked = ['classic_obsidian', 'none', 'emerald_felt'];
  }

  if (!unlocked.includes(cosmeticId)) {
    if (row.coins < item.cost) {
      return { ok: false, error: 'Insufficient coins.' };
    }
    unlocked.push(cosmeticId);
    db.prepare('UPDATE users SET coins = coins - ?, unlocked_cosmetics = ? WHERE id = ?').run(
      item.cost,
      JSON.stringify(unlocked),
      userId
    );
  }

  // Equip immediately
  if (item.category === 'card_back') {
    db.prepare('UPDATE users SET card_back = ? WHERE id = ?').run(item.id, userId);
  } else if (item.category === 'avatar_frame') {
    db.prepare('UPDATE users SET avatar_frame = ? WHERE id = ?').run(item.id, userId);
  } else if (item.category === 'table_theme') {
    db.prepare('UPDATE users SET table_theme = ? WHERE id = ?').run(item.id, userId);
  }
  return { ok: true };
}
