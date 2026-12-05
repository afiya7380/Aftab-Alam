import crypto from 'crypto';
import express from 'express';
import { COSMETICS } from '../shared/catalog.ts';
import {
  clearSessionCookie,
  createGuestUser,
  deleteSession,
  getBearerToken,
  getCookieSessionToken,
  isAcceptedAvatarId,
  isSafeUploadedAvatarDataUrl,
  loginEmailUser,
  registerEmailUser,
  requireAuth,
  sanitizeUsername,
  setSessionCookie,
  verifySessionToken,
  type AuthedRequest,
} from './auth.ts';
import {
  db,
  ensureUserMissions,
  getLeaderboard,
  getUserMatchHistory,
  getUserProfileById,
  getUserRowById,
  grantXpAndCoins,
  MISSION_TEMPLATES,
  purchaseCosmeticItem,
  recordMatchCompletion,
} from './db.ts';
import type { GameManager } from './gameManager.ts';
import type { CardColor, FriendRecord } from '../shared/types.ts';

export function createApiRouter(gameManager: GameManager) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true, stats: gameManager.getOnlineStats() });
  });

  // Auth: Guest login
  router.post('/auth/guest', (req, res) => {
    const { username, avatarId } = req.body ?? {};
    if (typeof avatarId === 'string' && avatarId.startsWith('data:') && !isSafeUploadedAvatarDataUrl(avatarId)) {
      res.status(400).json({ error: 'Invalid profile image. Please choose a JPG, PNG, or WebP photo.' });
      return;
    }
    const { token, userId } = createGuestUser(
      typeof username === 'string' ? username : undefined,
      typeof avatarId === 'string' ? avatarId : undefined
    );
    setSessionCookie(req, res, token);
    const user = getUserProfileById(userId, gameManager.getOnlineUserIds());
    res.json({ token, user });
  });

  // Auth: Register
  router.post('/auth/register', (req, res) => {
    const { username, email, password, avatarId, upgradeGuestToken } = req.body ?? {};
    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Username, email, and password are required.' });
      return;
    }
    if (typeof avatarId === 'string' && avatarId.startsWith('data:') && !isSafeUploadedAvatarDataUrl(avatarId)) {
      res.status(400).json({ error: 'Invalid profile image. Please choose a JPG, PNG, or WebP photo.' });
      return;
    }

    let upgradeUserId: string | undefined;
    if (typeof upgradeGuestToken === 'string') {
      const row = db
        .prepare('SELECT user_id FROM sessions WHERE token = ? AND expires_at > ?')
        .get(upgradeGuestToken, Date.now()) as { user_id: string } | undefined;
      upgradeUserId = row?.user_id;
    }

    const result = registerEmailUser({
      username,
      email,
      password,
      avatarId: typeof avatarId === 'string' ? avatarId : undefined,
      upgradeGuestUserId: upgradeUserId,
    });

    if (!result.ok || !result.token || !result.userId) {
      res.status(400).json({ error: result.error ?? 'Registration failed.' });
      return;
    }

    setSessionCookie(req, res, result.token);
    const user = getUserProfileById(result.userId, gameManager.getOnlineUserIds());
    res.json({ token: result.token, user });
  });

  // Auth: Login
  router.post('/auth/login', (req, res) => {
    const { identifier, password } = req.body ?? {};
    if (typeof identifier !== 'string' || typeof password !== 'string') {
      res.status(400).json({ error: 'Credentials are required.' });
      return;
    }
    const result = loginEmailUser(identifier, password);
    if (!result.ok || !result.token || !result.userId) {
      res.status(401).json({ error: result.error ?? 'Invalid credentials.' });
      return;
    }
    setSessionCookie(req, res, result.token);
    const user = getUserProfileById(result.userId, gameManager.getOnlineUserIds());
    res.json({ token: result.token, user });
  });

  // Auth: Restore existing session from HttpOnly cookie (or Bearer) across page refresh
  router.get('/auth/session', (req, res) => {
    const bearer = getBearerToken(req);
    const cookieTok = getCookieSessionToken(req.headers.cookie);
    const token = bearer ?? cookieTok;
    const userId = verifySessionToken(token);
    if (!token || !userId) {
      if (cookieTok) clearSessionCookie(req, res);
      res.json({ authenticated: false, user: null });
      return;
    }
    const user = getUserProfileById(userId, gameManager.getOnlineUserIds());
    if (!user) {
      clearSessionCookie(req, res);
      res.json({ authenticated: false, user: null });
      return;
    }
    const activeGameState = gameManager.getStateForUser(userId);
    res.json({ authenticated: true, token, user, activeGameState });
  });

  // Auth: Logout
  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.authToken) deleteSession(req.authToken);
    clearSessionCookie(req, res);
    if (req.userId) {
      gameManager.leaveQueue(req.userId);
      gameManager.leaveCurrentRoom(req.userId);
    }
    res.json({ ok: true });
  });

  // Profile: Get current user
  router.get('/profile/me', requireAuth, (req: AuthedRequest, res) => {
    const user = getUserProfileById(req.userId!, gameManager.getOnlineUserIds());
    if (!user) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    res.json({ user });
  });

  // Profile: Update username / avatar / equipped cosmetics
  router.patch('/profile/me', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const row = getUserRowById(userId);
    if (!row) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const { username, avatarId, avatarFrame, cardBack, tableTheme } = req.body ?? {};
    const liveUpdates: { username?: string; avatarId?: string; avatarFrame?: string; cardBack?: string } = {};

    if (typeof username === 'string') {
      const clean = sanitizeUsername(username);
      if (clean.length < 2) {
        res.status(400).json({ error: 'Username must be at least 2 characters.' });
        return;
      }
      const conflict = db
        .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?')
        .get(clean, userId);
      if (conflict) {
        res.status(400).json({ error: 'That username is already taken.' });
        return;
      }
      db.prepare('UPDATE users SET username = ? WHERE id = ?').run(clean, userId);
      liveUpdates.username = clean;
    }

    if (avatarId !== undefined) {
      if (typeof avatarId !== 'string' || !isAcceptedAvatarId(avatarId)) {
        res.status(400).json({
          error: 'Invalid avatar selection or unsupported image format (use JPG, PNG, or WebP).',
        });
        return;
      }
      db.prepare('UPDATE users SET avatar_id = ? WHERE id = ?').run(avatarId, userId);
      liveUpdates.avatarId = avatarId;
    }

    let unlocked: string[] = ['classic_obsidian', 'none', 'emerald_felt'];
    try {
      unlocked = JSON.parse(row.unlocked_cosmetics);
    } catch {
      // default
    }

    if (typeof avatarFrame === 'string' && unlocked.includes(avatarFrame)) {
      db.prepare('UPDATE users SET avatar_frame = ? WHERE id = ?').run(avatarFrame, userId);
      liveUpdates.avatarFrame = avatarFrame;
    }
    if (typeof cardBack === 'string' && unlocked.includes(cardBack)) {
      db.prepare('UPDATE users SET card_back = ? WHERE id = ?').run(cardBack, userId);
      liveUpdates.cardBack = cardBack;
    }
    if (typeof tableTheme === 'string' && unlocked.includes(tableTheme)) {
      db.prepare('UPDATE users SET table_theme = ? WHERE id = ?').run(tableTheme, userId);
    }

    if (Object.keys(liveUpdates).length > 0) {
      gameManager.updateUserProfileCosmetics(userId, liveUpdates);
    }

    const user = getUserProfileById(userId, gameManager.getOnlineUserIds());
    res.json({ user });
  });

  // Cosmetics shop purchase
  router.post('/shop/purchase', requireAuth, (req: AuthedRequest, res) => {
    const { cosmeticId } = req.body ?? {};
    if (typeof cosmeticId !== 'string' || !COSMETICS.some((c) => c.id === cosmeticId)) {
      res.status(400).json({ error: 'Invalid cosmetic ID.' });
      return;
    }
    const result = purchaseCosmeticItem(req.userId!, cosmeticId);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    const user = getUserProfileById(req.userId!, gameManager.getOnlineUserIds());
    res.json({ user });
  });

  // Daily Login Reward
  router.post('/rewards/daily', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const row = getUserRowById(userId);
    if (!row) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    if (row.daily_last_claim === today) {
      res.status(400).json({ error: 'Daily reward already claimed today.' });
      return;
    }

    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const nextStreak = row.daily_last_claim === yesterday ? (row.daily_streak % 7) + 1 : 1;
    const coinRewards = [75, 100, 125, 160, 200, 250, 400];
    const xpRewards = [50, 65, 80, 100, 120, 150, 250];
    const baseCoins = coinRewards[nextStreak - 1] ?? 100;
    const xp = xpRewards[nextStreak - 1] ?? 60;
    const previousCoins = row.coins;

    let unlocked: string[] = ['classic_obsidian', 'none', 'emerald_felt'];
    try {
      unlocked = JSON.parse(row.unlocked_cosmetics);
    } catch {
      // default
    }

    const lockedPool = COSMETICS.filter((c) => c.cost > 0 && !unlocked.includes(c.id));
    let unlockedCosmetic: {
      id: string;
      category: 'card_back' | 'avatar_frame' | 'table_theme';
      name: string;
      description: string;
      previewClass: string;
    } | null = null;
    let bonusCoins = 0;

    if (lockedPool.length > 0) {
      const shouldDrop = nextStreak === 7 || crypto.randomInt(0, 100) < 40;
      if (shouldDrop) {
        const picked = lockedPool[crypto.randomInt(0, lockedPool.length)];
        unlocked.push(picked.id);
        unlockedCosmetic = {
          id: picked.id,
          category: picked.category,
          name: picked.name,
          description: picked.description,
          previewClass: picked.previewClass,
        };
      }
    } else if (nextStreak === 7) {
      bonusCoins = 100;
    }

    const totalCoins = baseCoins + bonusCoins;

    db.prepare(
      'UPDATE users SET daily_last_claim = ?, daily_streak = ?, unlocked_cosmetics = ? WHERE id = ?'
    ).run(today, nextStreak, JSON.stringify(unlocked), userId);
    grantXpAndCoins(userId, xp, totalCoins);

    const user = getUserProfileById(userId, gameManager.getOnlineUserIds());
    res.json({
      user,
      claimed: {
        day: nextStreak,
        coins: totalCoins,
        xp,
        previousCoins,
        newCoins: user?.coins ?? previousCoins + totalCoins,
        unlockedCosmetic,
      },
    });
  });

  // Missions
  router.get('/missions', requireAuth, (req: AuthedRequest, res) => {
    const missions = ensureUserMissions(req.userId!);
    res.json({ missions });
  });

  router.post('/missions/claim', requireAuth, (req: AuthedRequest, res) => {
    const { missionId } = req.body ?? {};
    if (typeof missionId !== 'string') {
      res.status(400).json({ error: 'Invalid mission ID.' });
      return;
    }
    const missions = ensureUserMissions(req.userId!);
    const target = missions.find((m) => m.id === missionId);
    if (!target) {
      res.status(404).json({ error: 'Mission not found.' });
      return;
    }
    if (target.claimed) {
      res.status(400).json({ error: 'Mission already claimed.' });
      return;
    }
    if (target.progress < target.target) {
      res.status(400).json({ error: 'Mission not yet completed.' });
      return;
    }

    const tpl = MISSION_TEMPLATES.find((t) => t.id === missionId)!;
    const now = new Date();
    const dailyKey = now.toISOString().slice(0, 10);
    const startOfYear = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
    const days = Math.floor((now.getTime() - startOfYear.getTime()) / 86400000);
    const weekNum = Math.ceil((days + startOfYear.getUTCDay() + 1) / 7);
    const weeklyKey = `${now.getUTCFullYear()}-W${weekNum}`;
    const resetKey = tpl.period === 'daily' ? dailyKey : weeklyKey;

    db.prepare(
      'UPDATE user_missions SET claimed = 1 WHERE user_id = ? AND mission_id = ? AND reset_key = ?'
    ).run(req.userId!, missionId, resetKey);

    grantXpAndCoins(req.userId!, tpl.rewardXp, tpl.rewardCoins);
    const user = getUserProfileById(req.userId!, gameManager.getOnlineUserIds());
    const updatedMissions = ensureUserMissions(req.userId!);
    res.json({ user, missions: updatedMissions });
  });

  // Record Local Pass & Play / Offline AI completion cleanly & idempotently
  router.post('/matches/local-complete', requireAuth, (req: AuthedRequest, res) => {
    const {
      matchId,
      winnerName,
      isHumanWinner: rawIsHumanWinner,
      playerCount,
      durationSec,
      cardsPlayed,
      wildsPlayed,
      favoriteColor,
      colorPlays: rawColorPlays,
      calledUnoAndWon,
      peakCardsHeld,
      cardsRemaining,
    } = req.body ?? {};
    const userId = req.userId!;
    const row = getUserRowById(userId);
    if (!row) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const safeMatchId =
      typeof matchId === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(matchId)
        ? matchId
        : `m_loc_${crypto.randomUUID()}`;

    const existingMatch = db
      .prepare('SELECT id FROM match_history WHERE id = ?')
      .get(safeMatchId) as { id: string } | undefined;
    if (existingMatch) {
      const user = getUserProfileById(userId, gameManager.getOnlineUserIds());
      res.json({ user, newlyUnlocked: [], alreadySynced: true });
      return;
    }

    const isHumanWinner =
      typeof rawIsHumanWinner === 'boolean' ? rawIsHumanWinner : winnerName === row.username;

    const colorPlays: Record<CardColor, number> = { red: 0, blue: 0, green: 0, yellow: 0 };
    if (rawColorPlays && typeof rawColorPlays === 'object') {
      for (const c of ['red', 'blue', 'green', 'yellow'] as const) {
        const val = Number((rawColorPlays as Record<string, unknown>)[c]);
        if (Number.isFinite(val) && val > 0) {
          colorPlays[c] = Math.min(200, Math.floor(val));
        }
      }
    } else if (favoriteColor && favoriteColor in colorPlays) {
      colorPlays[favoriteColor as CardColor] = Math.max(1, Math.min(200, Number(cardsPlayed) || 1));
    }

    const totalParticipants = Math.max(2, Math.min(4, Number(playerCount) || 2));
    const safeCardsRemaining = isHumanWinner
      ? 0
      : Math.max(1, Math.min(40, Number(cardsRemaining) || 3));
    const safePeak = Math.max(7, Math.min(40, Number(peakCardsHeld) || 7));

    const participants = [
      {
        userId,
        username: row.username,
        isBot: false,
        isWinner: isHumanWinner,
        cardsRemaining: safeCardsRemaining,
        cardsPlayed: Math.max(1, Math.min(200, Number(cardsPlayed) || 8)),
        wildsPlayed: Math.max(0, Math.min(30, Number(wildsPlayed) || 0)),
        colorPlays,
        ratingDelta: 0,
        xpEarned: isHumanWinner ? 60 : 25,
        coinsEarned: isHumanWinner ? 50 : 15,
        calledUnoAndWon: Boolean(isHumanWinner && calledUnoAndWon),
        peakCardsHeld: safePeak,
      },
      ...Array.from({ length: totalParticipants - 1 }).map((_, idx) => ({
        userId: `local_opp_${idx + 1}`,
        username:
          !isHumanWinner && idx === 0 && typeof winnerName === 'string'
            ? winnerName.slice(0, 24)
            : `Local Opponent ${idx + 1}`,
        isBot: true,
        isWinner: !isHumanWinner && idx === 0,
        cardsRemaining: !isHumanWinner && idx === 0 ? 0 : 4,
        cardsPlayed: 6,
        wildsPlayed: 1,
        colorPlays: { red: 1, blue: 1, green: 1, yellow: 1 },
        ratingDelta: 0,
        xpEarned: 0,
        coinsEarned: 0,
        calledUnoAndWon: false,
        peakCardsHeld: 7,
      })),
    ];

    const unlocked = recordMatchCompletion({
      matchId: safeMatchId,
      mode: 'local',
      winnerId: isHumanWinner ? userId : 'local_opp_1',
      winnerName: typeof winnerName === 'string' ? winnerName.slice(0, 24) : 'Local Player',
      durationSec: Math.max(5, Math.min(3600, Number(durationSec) || 60)),
      participants,
    });

    const user = getUserProfileById(userId, gameManager.getOnlineUserIds());
    res.json({ user, newlyUnlocked: unlocked[userId] ?? [] });
  });

  // Leaderboard
  router.get('/leaderboard', requireAuth, (req: AuthedRequest, res) => {
    const scope = req.query.scope === 'friends' ? 'friends' : 'global';
    const timeframe =
      req.query.timeframe === 'weekly' || req.query.timeframe === 'monthly'
        ? req.query.timeframe
        : 'all';
    const entries = getLeaderboard({ scope, timeframe, userId: req.userId });
    res.json({ entries });
  });

  // Match History
  router.get('/matches/history', requireAuth, (req: AuthedRequest, res) => {
    const history = getUserMatchHistory(req.userId!);
    res.json({ history });
  });

  // Friends System
  router.get('/friends', requireAuth, (req: AuthedRequest, res) => {
    const userId = req.userId!;
    const onlineIds = gameManager.getOnlineUserIds();

    const rows = db
      .prepare('SELECT user_id, friend_id, status FROM friends WHERE user_id = ? OR friend_id = ?')
      .all(userId, userId) as { user_id: string; friend_id: string; status: string }[];

    const friends: FriendRecord[] = [];
    for (const r of rows) {
      const otherId = r.user_id === userId ? r.friend_id : r.user_id;
      const other = getUserProfileById(otherId, onlineIds);
      if (!other) continue;

      let mappedStatus: FriendRecord['status'];
      if (r.status === 'accepted') {
        mappedStatus = 'accepted';
      } else if (r.status === 'blocked') {
        if (r.user_id !== userId) continue; // Hide blocks placed by others
        mappedStatus = 'blocked';
      } else if (r.status === 'pending') {
        mappedStatus = r.user_id === userId ? 'pending_outgoing' : 'pending_incoming';
      } else {
        continue;
      }

      friends.push({
        id: other.id,
        username: other.username,
        avatarId: other.avatarId,
        avatarFrame: other.avatarFrame,
        level: other.level,
        rating: other.rating,
        rankTier: other.rankTier,
        status: mappedStatus,
        isOnline: Boolean(other.isOnline),
        currentRoomCode: other.isOnline ? gameManager.getUserCurrentRoomCode(other.id) : null,
      });
    }

    // Also include pending room invites for this user
    const invites = db
      .prepare(
        `SELECT ri.id, ri.from_user_id, ri.room_code, ri.created_at, u.username, u.avatar_id
         FROM room_invites ri
         JOIN users u ON u.id = ri.from_user_id
         WHERE ri.to_user_id = ? AND ri.created_at > ?
         ORDER BY ri.created_at DESC LIMIT 10`
      )
      .all(userId, Date.now() - 1000 * 60 * 30) as {
      id: string;
      from_user_id: string;
      room_code: string;
      created_at: number;
      username: string;
      avatar_id: string;
    }[];

    res.json({
      friends,
      invites: invites.map((i) => ({
        id: i.id,
        fromUserId: i.from_user_id,
        fromUsername: i.username,
        fromAvatarId: i.avatar_id,
        roomCode: i.room_code,
        createdAt: i.created_at,
      })),
    });
  });

  router.get('/players/search', requireAuth, (req: AuthedRequest, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      res.json({ players: [] });
      return;
    }
    const onlineIds = gameManager.getOnlineUserIds();
    const rows = db
      .prepare(
        'SELECT id, username, avatar_id, avatar_frame, level, rating FROM users WHERE LOWER(username) LIKE LOWER(?) AND id != ? LIMIT 15'
      )
      .all(`%${q}%`, req.userId!) as {
      id: string;
      username: string;
      avatar_id: string;
      avatar_frame: string;
      level: number;
      rating: number;
    }[];

    res.json({
      players: rows.map((r) => ({
        id: r.id,
        username: r.username,
        avatarId: r.avatar_id,
        avatarFrame: r.avatar_frame,
        level: r.level,
        rating: r.rating,
        isOnline: onlineIds.has(r.id),
      })),
    });
  });

  router.post('/friends/request', requireAuth, (req: AuthedRequest, res) => {
    const { targetId } = req.body ?? {};
    const userId = req.userId!;
    if (typeof targetId !== 'string' || targetId === userId) {
      res.status(400).json({ error: 'Invalid target player.' });
      return;
    }
    const target = getUserRowById(targetId);
    if (!target) {
      res.status(404).json({ error: 'Player not found.' });
      return;
    }

    const existing = db
      .prepare(
        'SELECT * FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)'
      )
      .get(userId, targetId, targetId, userId);

    if (existing) {
      res.status(400).json({ error: 'Friend request or relationship already exists.' });
      return;
    }

    db.prepare(
      'INSERT INTO friends (user_id, friend_id, status, created_at) VALUES (?, ?, ?, ?)'
    ).run(userId, targetId, 'pending', Date.now());

    const sender = getUserRowById(userId);
    if (sender) {
      gameManager.pushNotificationToUser(targetId, {
        type: 'notification',
        title: 'Friend Request',
        message: `${sender.username} sent you a friend request.`,
      });
    }

    res.json({ ok: true });
  });

  router.post('/friends/respond', requireAuth, (req: AuthedRequest, res) => {
    const { targetId, action } = req.body ?? {};
    const userId = req.userId!;
    if (typeof targetId !== 'string' || (action !== 'accept' && action !== 'reject')) {
      res.status(400).json({ error: 'Invalid request.' });
      return;
    }

    if (action === 'accept') {
      db.prepare(
        "UPDATE friends SET status = 'accepted' WHERE user_id = ? AND friend_id = ? AND status = 'pending'"
      ).run(targetId, userId);
    } else {
      db.prepare(
        'DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)'
      ).run(targetId, userId, userId, targetId);
    }
    res.json({ ok: true });
  });

  router.post('/friends/block', requireAuth, (req: AuthedRequest, res) => {
    const { targetId, unblock } = req.body ?? {};
    const userId = req.userId!;
    if (typeof targetId !== 'string' || targetId === userId) {
      res.status(400).json({ error: 'Invalid player.' });
      return;
    }

    db.prepare(
      'DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)'
    ).run(userId, targetId, targetId, userId);

    if (!unblock) {
      db.prepare(
        'INSERT INTO friends (user_id, friend_id, status, created_at) VALUES (?, ?, ?, ?)'
      ).run(userId, targetId, 'blocked', Date.now());
    }
    res.json({ ok: true });
  });

  router.post('/friends/invite', requireAuth, (req: AuthedRequest, res) => {
    const { targetId, roomCode } = req.body ?? {};
    const userId = req.userId!;
    if (typeof targetId !== 'string' || typeof roomCode !== 'string') {
      res.status(400).json({ error: 'Missing invite target or room code.' });
      return;
    }
    const sender = getUserRowById(userId);
    if (!sender) {
      res.status(404).json({ error: 'Sender not found.' });
      return;
    }

    const inviteId = `inv_${crypto.randomUUID()}`;
    const cleanCode = roomCode.trim().toUpperCase().slice(0, 8);
    db.prepare(
      'INSERT INTO room_invites (id, from_user_id, to_user_id, room_code, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(inviteId, userId, targetId, cleanCode, Date.now());

    gameManager.pushNotificationToUser(targetId, {
      type: 'room_invite',
      invite: {
        id: inviteId,
        fromUserId: sender.id,
        fromUsername: sender.username,
        fromAvatarId: sender.avatar_id,
        roomCode: cleanCode,
        createdAt: Date.now(),
      },
    });
    res.json({ ok: true });
  });

  router.post('/reports', requireAuth, (req: AuthedRequest, res) => {
    const { targetId, reason, roomId } = req.body ?? {};
    if (typeof targetId !== 'string' || typeof reason !== 'string' || reason.trim().length < 3) {
      res.status(400).json({ error: 'Please provide a valid report reason.' });
      return;
    }
    db.prepare(
      'INSERT INTO reports (id, reporter_id, target_id, reason, room_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      `rep_${crypto.randomUUID()}`,
      req.userId!,
      targetId,
      reason.trim().slice(0, 300),
      typeof roomId === 'string' ? roomId : null,
      Date.now()
    );
    res.json({ ok: true });
  });

  return router;
}
