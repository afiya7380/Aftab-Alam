import crypto from 'crypto';
import type { WebSocket } from 'ws';
import { CARD_COLORS, createStandardDeck, getCardDisplayName, getCardPoints, shuffleDeck } from '../shared/deck.ts';
import {
  didPlayerHaveMatchingColor,
  getNextPlayerIndex,
  getRankTier,
  isCardPlayable,
  isJumpInEligible,
  normalizeRules,
} from '../shared/rules.ts';
import { EMOTES_LIST, QUICK_CHAT_MESSAGES } from '../shared/catalog.ts';
import type {
  BotDifficulty,
  Card,
  CardColor,
  ChatMessage,
  ClientGameState,
  EmoteEvent,
  GameEventSummary,
  HouseRules,
  PublicPendingAction,
  PublicPlayer,
  RoomMode,
  RoundSummary,
  SpectatorInfo,
} from '../shared/types.ts';
import {
  decideBotDrawnCardPlay,
  decideBotMove,
  decideBotSevenSwapTarget,
  decideBotWd4Challenge,
} from './botAI.ts';
import { db, getUserRowById, recordMatchCompletion } from './db.ts';

interface ServerPlayer {
  id: string;
  username: string;
  avatarId: string;
  avatarFrame: string;
  cardBack: string;
  level: number;
  rating: number;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  autoPlay: boolean;
  connected: boolean;
  ready: boolean;
  hand: Card[];
  declaredUno: boolean;
  unoVulnerable: boolean;
  cardsPlayed: number;
  wildsPlayed: number;
  colorPlays: Record<CardColor, number>;
  peakCardsHeld: number;
  calledUnoAndWon: boolean;
}

type ServerPendingAction =
  | {
      type: 'challenge_wd4';
      offenderId: string;
      offenderName: string;
      challengerId: string;
      challengerName: string;
      previousColor: CardColor;
      chosenColor: CardColor;
      offenderHadMatchingColor: boolean;
    }
  | {
      type: 'drawn_card_decision';
      playerId: string;
      card: Card;
    }
  | {
      type: 'seven_swap';
      playerId: string;
    };

interface ServerRoom {
  roomId: string;
  roomCode: string;
  mode: RoomMode;
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  maxPlayers: number;
  rules: HouseRules;
  players: ServerPlayer[];
  spectators: SpectatorInfo[];
  drawPile: Card[];
  discardPile: Card[];
  currentTurnIndex: number;
  direction: 1 | -1;
  activeColor: CardColor;
  pendingDrawCount: number;
  pendingAction: ServerPendingAction | null;
  turnDeadline: number | null;
  turnNumber: number;
  winnerId: string | null;
  roundSummary: RoundSummary | null;
  lastEvent: GameEventSummary | null;
  matchStartedAt: number | null;
  turnTimer?: ReturnType<typeof setTimeout>;
  botTimer?: ReturnType<typeof setTimeout>;
  cleanupTimer?: ReturnType<typeof setTimeout>;
}

interface QueueEntry {
  userId: string;
  maxPlayers: number;
  joinedAt: number;
}

const BOT_NAMES: Record<BotDifficulty, string[]> = {
  easy: ['Pip', 'Sunny', 'clover_ai'],
  medium: ['Vanguard', 'Atlas', 'Kestrel'],
  hard: ['Sovereign', 'Valkyrie', 'Cipher_Bot'],
  expert: ['Grandmaster_X', 'Oracle', 'Apex_Zero'],
};

const BOT_AVATARS = ['cipher', 'phoenix', 'emerald', 'tactician', 'lion', 'wolf', 'panther', 'falcon', 'lotus', 'joker'];

export class GameManager {
  private rooms = new Map<string, ServerRoom>();
  private codeToRoomId = new Map<string, string>();
  private userSockets = new Map<string, Set<WebSocket>>();
  private socketToUser = new Map<WebSocket, string>();
  private userToRoom = new Map<string, string>();
  private spectatorToRoom = new Map<string, string>();
  private matchmakingQueue: QueueEntry[] = [];
  private chatRateLimits = new Map<string, number>();
  private spectatorDisconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

  public getOnlineUserIds(): Set<string> {
    return new Set(this.userSockets.keys());
  }

  public getOnlineStats() {
    let activeMatches = 0;
    for (const r of this.rooms.values()) {
      if (r.status === 'playing') activeMatches++;
    }
    return {
      onlinePlayers: this.userSockets.size,
      activeMatches,
      queueCount: this.matchmakingQueue.length,
    };
  }

  public getUserCurrentRoomCode(userId: string): string | null {
    const roomId = this.userToRoom.get(userId);
    if (!roomId) return null;
    return this.rooms.get(roomId)?.roomCode ?? null;
  }

  public updateUserProfileCosmetics(
    userId: string,
    updates: { username?: string; avatarId?: string; avatarFrame?: string; cardBack?: string }
  ): void {
    const roomId = this.userToRoom.get(userId) ?? this.spectatorToRoom.get(userId);
    if (!roomId) return;
    const room = this.rooms.get(roomId);
    if (!room) return;

    let changed = false;
    const player = room.players.find((p) => p.id === userId);
    if (player) {
      if (updates.username !== undefined) player.username = updates.username;
      if (updates.avatarId !== undefined) player.avatarId = updates.avatarId;
      if (updates.avatarFrame !== undefined) player.avatarFrame = updates.avatarFrame;
      if (updates.cardBack !== undefined) player.cardBack = updates.cardBack;
      changed = true;
    }
    const spectator = room.spectators.find((s) => s.id === userId);
    if (spectator) {
      if (updates.username !== undefined) spectator.username = updates.username;
      if (updates.avatarId !== undefined) spectator.avatarId = updates.avatarId;
      changed = true;
    }
    if (changed) {
      this.broadcastRoomState(room);
    }
  }

  public registerSocket(ws: WebSocket, userId: string): void {
    this.socketToUser.set(ws, userId);
    let set = this.userSockets.get(userId);
    if (!set) {
      set = new Set();
      this.userSockets.set(userId, set);
    }
    set.add(ws);

    // Cancel any pending spectator disconnect cleanup on refresh/reconnect
    const pendingSpecTimer = this.spectatorDisconnectTimers.get(userId);
    if (pendingSpecTimer) {
      clearTimeout(pendingSpecTimer);
      this.spectatorDisconnectTimers.delete(userId);
    }

    // Reconnect to any active room
    const existingRoomId = this.userToRoom.get(userId);
    if (existingRoomId) {
      const room = this.rooms.get(existingRoomId);
      if (room) {
        const player = room.players.find((p) => p.id === userId);
        if (player) {
          player.connected = true;
          this.broadcastRoomState(room);
        }
      } else {
        this.userToRoom.delete(userId);
      }
    }

    this.sendToSocket(ws, {
      type: 'connected',
      onlineStats: this.getOnlineStats(),
    });
    this.broadcastOnlineStats();
  }

  public unregisterSocket(ws: WebSocket): void {
    const userId = this.socketToUser.get(ws);
    this.socketToUser.delete(ws);
    if (!userId) return;

    const set = this.userSockets.get(userId);
    if (set) {
      set.delete(ws);
      if (set.size === 0) {
        this.userSockets.delete(userId);
        // Remove from matchmaking queue
        this.leaveQueue(userId);

        // Mark player disconnected in room
        const roomId = this.userToRoom.get(userId);
        if (roomId) {
          const room = this.rooms.get(roomId);
          if (room) {
            const p = room.players.find((pl) => pl.id === userId);
            if (p) {
              p.connected = false;
              if (room.status === 'lobby' && room.mode !== 'local') {
                // In lobby, give 10s grace or keep until leave
              }
              this.broadcastRoomState(room);
            }
          }
        }
        // Grace period for spectators refreshing the page
        const specRoomId = this.spectatorToRoom.get(userId);
        if (specRoomId) {
          const existingTimer = this.spectatorDisconnectTimers.get(userId);
          if (existingTimer) clearTimeout(existingTimer);
          const timer = setTimeout(() => {
            this.spectatorDisconnectTimers.delete(userId);
            if (this.userSockets.has(userId)) return;
            const currentSpecRoomId = this.spectatorToRoom.get(userId);
            if (!currentSpecRoomId) return;
            const room = this.rooms.get(currentSpecRoomId);
            if (room) {
              room.spectators = room.spectators.filter((s) => s.id !== userId);
              this.broadcastRoomState(room);
            }
            this.spectatorToRoom.delete(userId);
          }, 15000);
          this.spectatorDisconnectTimers.set(userId, timer);
        }
        this.broadcastOnlineStats();
      }
    }
  }

  private sendToUser(userId: string, payload: unknown): void {
    const sockets = this.userSockets.get(userId);
    if (!sockets) return;
    const raw = JSON.stringify(payload);
    for (const ws of sockets) {
      if (ws.readyState === 1) {
        ws.send(raw);
      }
    }
  }

  private sendToSocket(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(payload));
    }
  }

  public pushNotificationToUser(userId: string, notification: unknown): void {
    this.sendToUser(userId, notification);
  }

  private broadcastOnlineStats(): void {
    const stats = this.getOnlineStats();
    const raw = JSON.stringify({ type: 'online_stats', onlineStats: stats });
    for (const sockets of this.userSockets.values()) {
      for (const ws of sockets) {
        if (ws.readyState === 1) ws.send(raw);
      }
    }
  }

  private generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += chars[crypto.randomInt(0, chars.length)];
      }
      if (!this.codeToRoomId.has(code)) return code;
    }
    return `KR${crypto.randomInt(1000, 9999)}`;
  }

  private createPlayerFromUser(userId: string): ServerPlayer | null {
    const row = getUserRowById(userId);
    if (!row) return null;
    return {
      id: row.id,
      username: row.username,
      avatarId: row.avatar_id,
      avatarFrame: row.avatar_frame,
      cardBack: row.card_back,
      level: row.level,
      rating: row.rating,
      isBot: false,
      autoPlay: false,
      connected: this.userSockets.has(row.id),
      ready: false,
      hand: [],
      declaredUno: false,
      unoVulnerable: false,
      cardsPlayed: 0,
      wildsPlayed: 0,
      colorPlays: { red: 0, blue: 0, green: 0, yellow: 0 },
      peakCardsHeld: 7,
      calledUnoAndWon: false,
    };
  }

  private createBotPlayer(index: number, difficulty: BotDifficulty): ServerPlayer {
    const names = BOT_NAMES[difficulty];
    const name = names[index % names.length];
    return {
      id: `bot_${crypto.randomUUID().slice(0, 8)}`,
      username: `${name} (${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)})`,
      avatarId: BOT_AVATARS[index % BOT_AVATARS.length],
      avatarFrame: difficulty === 'expert' ? 'grandmaster_prism' : difficulty === 'hard' ? 'brass_ring' : 'none',
      cardBack: 'classic_obsidian',
      level: difficulty === 'expert' ? 25 : difficulty === 'hard' ? 15 : difficulty === 'medium' ? 8 : 3,
      rating: difficulty === 'expert' ? 1900 : difficulty === 'hard' ? 1450 : difficulty === 'medium' ? 1150 : 950,
      isBot: true,
      botDifficulty: difficulty,
      autoPlay: false,
      connected: true,
      ready: true,
      hand: [],
      declaredUno: false,
      unoVulnerable: false,
      cardsPlayed: 0,
      wildsPlayed: 0,
      colorPlays: { red: 0, blue: 0, green: 0, yellow: 0 },
      peakCardsHeld: 7,
      calledUnoAndWon: false,
    };
  }

  public createPrivateRoom(params: {
    hostId: string;
    maxPlayers: number;
    rules?: Partial<HouseRules>;
  }): { ok: boolean; roomCode?: string; error?: string } {
    this.leaveCurrentRoom(params.hostId);
    const hostPlayer = this.createPlayerFromUser(params.hostId);
    if (!hostPlayer) return { ok: false, error: 'User account not found.' };
    hostPlayer.ready = true;

    const maxPlayers = Math.min(4, Math.max(2, params.maxPlayers || 4));
    const roomId = `rm_${crypto.randomUUID()}`;
    const roomCode = this.generateRoomCode();

    const room: ServerRoom = {
      roomId,
      roomCode,
      mode: 'private',
      status: 'lobby',
      hostId: params.hostId,
      maxPlayers,
      rules: normalizeRules(params.rules),
      players: [hostPlayer],
      spectators: [],
      drawPile: [],
      discardPile: [],
      currentTurnIndex: 0,
      direction: 1,
      activeColor: 'red',
      pendingDrawCount: 0,
      pendingAction: null,
      turnDeadline: null,
      turnNumber: 0,
      winnerId: null,
      roundSummary: null,
      lastEvent: null,
      matchStartedAt: null,
    };

    this.rooms.set(roomId, room);
    this.codeToRoomId.set(roomCode, roomId);
    this.userToRoom.set(params.hostId, roomId);
    this.broadcastRoomState(room);
    return { ok: true, roomCode };
  }

  public joinRoomByCode(params: {
    userId: string;
    roomCode: string;
    asSpectator?: boolean;
  }): { ok: boolean; error?: string } {
    const code = params.roomCode.trim().toUpperCase();
    const roomId = this.codeToRoomId.get(code);
    if (!roomId) return { ok: false, error: 'Room code not found.' };
    const room = this.rooms.get(roomId);
    if (!room) return { ok: false, error: 'Room no longer exists.' };

    // Already in this room?
    const existingPlayer = room.players.find((p) => p.id === params.userId);
    if (existingPlayer) {
      existingPlayer.connected = true;
      this.userToRoom.set(params.userId, roomId);
      this.broadcastRoomState(room);
      return { ok: true };
    }

    if (params.asSpectator || room.status === 'playing') {
      if (room.mode === 'local') {
        return { ok: false, error: 'Cannot spectate local matches.' };
      }
      const row = getUserRowById(params.userId);
      if (!row) return { ok: false, error: 'User not found.' };
      this.leaveCurrentRoom(params.userId);
      if (!room.spectators.some((s) => s.id === params.userId)) {
        room.spectators.push({ id: row.id, username: row.username, avatarId: row.avatar_id });
      }
      this.spectatorToRoom.set(params.userId, roomId);
      this.broadcastRoomState(room);
      return { ok: true };
    }

    if (room.players.length >= room.maxPlayers) {
      return { ok: false, error: 'Room is full.' };
    }

    this.leaveCurrentRoom(params.userId);
    const player = this.createPlayerFromUser(params.userId);
    if (!player) return { ok: false, error: 'User account not found.' };

    room.players.push(player);
    this.userToRoom.set(params.userId, roomId);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public startBotOrPracticeMatch(params: {
    userId: string;
    mode: 'bots' | 'practice';
    botCount: number;
    difficulty: BotDifficulty;
    rules?: Partial<HouseRules>;
  }): { ok: boolean; error?: string } {
    this.leaveCurrentRoom(params.userId);
    const human = this.createPlayerFromUser(params.userId);
    if (!human) return { ok: false, error: 'User not found.' };
    human.ready = true;

    const count = Math.min(3, Math.max(1, params.botCount || 3));
    const players: ServerPlayer[] = [human];
    for (let i = 0; i < count; i++) {
      players.push(this.createBotPlayer(i, params.difficulty));
    }

    const roomId = `rm_${crypto.randomUUID()}`;
    const roomCode = this.generateRoomCode();

    const room: ServerRoom = {
      roomId,
      roomCode,
      mode: params.mode,
      status: 'lobby',
      hostId: params.userId,
      maxPlayers: players.length,
      rules: normalizeRules(params.rules),
      players,
      spectators: [],
      drawPile: [],
      discardPile: [],
      currentTurnIndex: 0,
      direction: 1,
      activeColor: 'red',
      pendingDrawCount: 0,
      pendingAction: null,
      turnDeadline: null,
      turnNumber: 0,
      winnerId: null,
      roundSummary: null,
      lastEvent: null,
      matchStartedAt: null,
    };

    this.rooms.set(roomId, room);
    this.codeToRoomId.set(roomCode, roomId);
    for (const p of players) {
      this.userToRoom.set(p.id, roomId);
    }
    this.beginRound(room);
    return { ok: true };
  }

  public joinQuickMatchQueue(userId: string, maxPlayers: number): void {
    this.leaveQueue(userId);
    this.leaveCurrentRoom(userId);
    const targetSize = Math.min(4, Math.max(2, maxPlayers || 4));
    this.matchmakingQueue.push({ userId, maxPlayers: targetSize, joinedAt: Date.now() });
    this.broadcastQueueStatus();

    const eligible = this.matchmakingQueue.filter((q) => q.maxPlayers === targetSize);
    if (eligible.length >= targetSize) {
      const matched = eligible.slice(0, targetSize);
      const matchedIds = new Set(matched.map((m) => m.userId));
      this.matchmakingQueue = this.matchmakingQueue.filter((q) => !matchedIds.has(q.userId));

      const players: ServerPlayer[] = [];
      for (const m of matched) {
        const p = this.createPlayerFromUser(m.userId);
        if (p) {
          p.ready = true;
          players.push(p);
        }
      }

      if (players.length >= 2) {
        const roomId = `rm_${crypto.randomUUID()}`;
        const roomCode = this.generateRoomCode();
        const room: ServerRoom = {
          roomId,
          roomCode,
          mode: 'quick',
          status: 'lobby',
          hostId: players[0].id,
          maxPlayers: targetSize,
          rules: normalizeRules({ classicMode: true }),
          players,
          spectators: [],
          drawPile: [],
          discardPile: [],
          currentTurnIndex: 0,
          direction: 1,
          activeColor: 'red',
          pendingDrawCount: 0,
          pendingAction: null,
          turnDeadline: null,
          turnNumber: 0,
          winnerId: null,
          roundSummary: null,
          lastEvent: null,
          matchStartedAt: null,
        };
        this.rooms.set(roomId, room);
        this.codeToRoomId.set(roomCode, roomId);
        for (const p of players) {
          this.userToRoom.set(p.id, roomId);
        }
        this.beginRound(room);
      }
      this.broadcastQueueStatus();
    }
  }

  public leaveQueue(userId: string): void {
    const prevLen = this.matchmakingQueue.length;
    this.matchmakingQueue = this.matchmakingQueue.filter((q) => q.userId !== userId);
    if (this.matchmakingQueue.length !== prevLen) {
      this.sendToUser(userId, { type: 'queue_status', inQueue: false, queueSize: 0, targetSize: 0 });
      this.broadcastQueueStatus();
    }
  }

  private broadcastQueueStatus(): void {
    for (const entry of this.matchmakingQueue) {
      const matchingCount = this.matchmakingQueue.filter((q) => q.maxPlayers === entry.maxPlayers).length;
      this.sendToUser(entry.userId, {
        type: 'queue_status',
        inQueue: true,
        queueSize: matchingCount,
        targetSize: entry.maxPlayers,
      });
    }
    this.broadcastOnlineStats();
  }

  public leaveCurrentRoom(userId: string): void {
    const specRoomId = this.spectatorToRoom.get(userId);
    if (specRoomId) {
      this.spectatorToRoom.delete(userId);
      const room = this.rooms.get(specRoomId);
      if (room) {
        room.spectators = room.spectators.filter((s) => s.id !== userId);
        this.broadcastRoomState(room);
      }
      this.sendToUser(userId, { type: 'room_left' });
    }

    const roomId = this.userToRoom.get(userId);
    if (!roomId) return;
    this.userToRoom.delete(userId);
    this.sendToUser(userId, { type: 'room_left' });

    const room = this.rooms.get(roomId);
    if (!room) return;

    if (room.status === 'lobby' || room.mode === 'bots' || room.mode === 'practice') {
      if (room.mode === 'bots' || room.mode === 'practice') {
        this.destroyRoom(room);
        return;
      }
      room.players = room.players.filter((p) => p.id !== userId);
      if (room.players.filter((p) => !p.isBot).length === 0) {
        this.destroyRoom(room);
        return;
      }
      if (room.hostId === userId) {
        room.hostId = room.players[0].id;
        room.players[0].ready = true;
      }
      this.broadcastRoomState(room);
    } else if (room.status === 'playing') {
      const player = room.players.find((p) => p.id === userId);
      if (player) {
        // Convert disconnected leaver to temporary bot with a fresh bot ID so the user can join other rooms
        const botId = `bot_${crypto.randomUUID().slice(0, 8)}`;
        player.id = botId;
        player.isBot = true;
        player.botDifficulty = 'medium';
        player.autoPlay = false;
        player.connected = false;
        player.username = `${player.username} (Auto)`;
        this.userToRoom.set(botId, roomId);
        const anyHumanLeft = room.players.some((p) => !p.isBot);
        if (!anyHumanLeft) {
          this.destroyRoom(room);
          return;
        }
        this.broadcastRoomState(room);
        this.scheduleBotIfNeeded(room);
      }
    } else if (room.status === 'finished') {
      room.players = room.players.filter((p) => p.id !== userId);
      if (room.players.filter((p) => !p.isBot).length === 0) {
        this.destroyRoom(room);
      } else {
        if (room.hostId === userId) {
          room.hostId = room.players.find((p) => !p.isBot)?.id ?? room.players[0].id;
        }
        this.broadcastRoomState(room);
      }
    }
  }

  private destroyRoom(room: ServerRoom): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.botTimer) clearTimeout(room.botTimer);
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);

    for (const p of room.players) {
      if (this.userToRoom.get(p.id) === room.roomId) {
        this.userToRoom.delete(p.id);
      }
    }
    for (const s of room.spectators) {
      if (this.spectatorToRoom.get(s.id) === room.roomId) {
        this.spectatorToRoom.delete(s.id);
      }
    }
    this.codeToRoomId.delete(room.roomCode);
    this.rooms.delete(room.roomId);
    this.broadcastOnlineStats();
  }

  public toggleReady(userId: string): void {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'lobby') return;
    const player = room.players.find((p) => p.id === userId);
    if (!player || room.hostId === userId) return;
    player.ready = !player.ready;
    this.broadcastRoomState(room);
  }

  public updateLobbyRules(userId: string, rules: Partial<HouseRules>, maxPlayers?: number): void {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'lobby' || room.hostId !== userId) return;
    room.rules = normalizeRules(rules);
    if (maxPlayers && maxPlayers >= Math.max(2, room.players.length) && maxPlayers <= 4) {
      room.maxPlayers = maxPlayers;
    }
    this.broadcastRoomState(room);
  }

  public kickPlayer(hostId: string, targetId: string): void {
    const room = this.getRoomForUser(hostId);
    if (!room || room.status !== 'lobby' || room.hostId !== hostId || hostId === targetId) return;
    const exists = room.players.some((p) => p.id === targetId);
    if (!exists) return;
    this.leaveCurrentRoom(targetId);
    this.sendToUser(targetId, { type: 'error', message: 'You were removed from the room by the host.' });
  }

  public startPrivateGame(hostId: string): { ok: boolean; error?: string } {
    const room = this.getRoomForUser(hostId);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.hostId !== hostId) return { ok: false, error: 'Only the host can start the match.' };
    if (room.players.length < 2) return { ok: false, error: 'At least 2 players are required to start.' };
    const unready = room.players.find((p) => !p.isBot && p.id !== hostId && !p.ready);
    if (unready) return { ok: false, error: `${unready.username} is not ready yet.` };

    this.beginRound(room);
    return { ok: true };
  }

  public requestRematch(userId: string): void {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'finished') return;
    if (room.mode === 'private' && room.hostId !== userId) {
      const player = room.players.find((p) => p.id === userId);
      if (player) {
        player.ready = true;
        this.broadcastRoomState(room);
      }
      return;
    }
    this.beginRound(room);
  }

  private beginRound(room: ServerRoom): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.botTimer) clearTimeout(room.botTimer);

    let deck = shuffleDeck(createStandardDeck());
    const handSize = room.rules.startingHandSize;

    for (const p of room.players) {
      p.hand = deck.splice(0, handSize);
      p.declaredUno = false;
      p.unoVulnerable = false;
      p.cardsPlayed = 0;
      p.wildsPlayed = 0;
      p.colorPlays = { red: 0, blue: 0, green: 0, yellow: 0 };
      p.peakCardsHeld = p.hand.length;
      p.calledUnoAndWon = false;
    }

    // Flip first card (cannot start on Wild Draw Four)
    let firstCard = deck.shift()!;
    while (firstCard.value === 'wild4') {
      deck.push(firstCard);
      deck = shuffleDeck(deck);
      firstCard = deck.shift()!;
    }

    room.drawPile = deck;
    room.discardPile = [firstCard];
    room.status = 'playing';
    room.direction = 1;
    room.currentTurnIndex = 0;
    room.pendingDrawCount = 0;
    room.pendingAction = null;
    room.turnNumber = 1;
    room.winnerId = null;
    room.roundSummary = null;
    room.matchStartedAt = Date.now();
    room.activeColor =
      firstCard.color === 'wild'
        ? CARD_COLORS[crypto.randomInt(0, CARD_COLORS.length)]
        : firstCard.color;

    let startMsg = `Match started! Opening card: ${getCardDisplayName(firstCard)}.`;

    // Apply standard opening action card rules
    if (firstCard.value === 'skip') {
      startMsg = `Opening Skip! ${room.players[0].username} is skipped.`;
      room.currentTurnIndex = getNextPlayerIndex(0, room.direction, room.players.length, 1);
    } else if (firstCard.value === 'reverse') {
      room.direction = -1;
      if (room.players.length === 2) {
        room.currentTurnIndex = 1;
      } else {
        room.currentTurnIndex = room.players.length - 1;
      }
      startMsg = `Opening Reverse! Play goes to ${room.players[room.currentTurnIndex].username}.`;
    } else if (firstCard.value === 'draw2') {
      const victim = room.players[0];
      const drawn = this.drawCards(room, 2);
      victim.hand.push(...drawn);
      victim.peakCardsHeld = Math.max(victim.peakCardsHeld, victim.hand.length);
      room.currentTurnIndex = getNextPlayerIndex(0, room.direction, room.players.length, 1);
      startMsg = `Opening +2! ${victim.username} draws 2 cards and is skipped.`;
    }

    room.lastEvent = {
      id: `evt_${crypto.randomUUID()}`,
      type: 'game_start',
      card: firstCard,
      color: room.activeColor,
      message: startMsg,
      timestamp: Date.now(),
    };

    this.startTurnTimer(room);
    this.broadcastRoomState(room);
    this.broadcastOnlineStats();
    this.scheduleBotIfNeeded(room);
  }

  private drawCards(room: ServerRoom, count: number): Card[] {
    const result: Card[] = [];
    for (let i = 0; i < count; i++) {
      if (room.drawPile.length === 0) {
        if (room.discardPile.length <= 1) break;
        const top = room.discardPile.pop()!;
        room.drawPile = shuffleDeck(room.discardPile);
        room.discardPile = [top];
        room.lastEvent = {
          id: `evt_${crypto.randomUUID()}`,
          type: 'deck_reshuffled',
          message: 'Discard pile reshuffled into draw pile.',
          timestamp: Date.now(),
        };
      }
      const next = room.drawPile.shift();
      if (next) result.push(next);
    }
    return result;
  }

  private clearUnoVulnerabilities(room: ServerRoom, exceptPlayerId?: string): void {
    for (const p of room.players) {
      if (p.id !== exceptPlayerId) {
        p.unoVulnerable = false;
      }
    }
  }

  public handlePlayCard(params: {
    userId: string;
    cardId: string;
    chosenColor?: CardColor;
  }): { ok: boolean; error?: string } {
    const room = this.getRoomForUser(params.userId);
    if (!room || room.status !== 'playing') return { ok: false, error: 'No active match.' };

    const playerIdx = room.players.findIndex((p) => p.id === params.userId);
    if (playerIdx === -1) return { ok: false, error: 'Not a player in this room.' };
    const player = room.players[playerIdx];

    if (room.pendingAction) {
      if (
        room.pendingAction.type === 'drawn_card_decision' &&
        room.pendingAction.playerId === params.userId &&
        room.pendingAction.card.id === params.cardId
      ) {
        room.pendingAction = null;
      } else {
        return { ok: false, error: 'Resolve the pending table action first.' };
      }
    }

    const cardIdx = player.hand.findIndex((c) => c.id === params.cardId);
    if (cardIdx === -1) return { ok: false, error: 'Card not in hand.' };
    const card = player.hand[cardIdx];
    const topCard = room.discardPile[room.discardPile.length - 1] ?? null;

    const isTurn = room.currentTurnIndex === playerIdx;
    let isJumpIn = false;

    if (!isTurn) {
      if (!room.rules.classicMode && room.rules.jumpIn && room.pendingDrawCount === 0) {
        if (isJumpInEligible(card, topCard)) {
          isJumpIn = true;
          room.currentTurnIndex = playerIdx;
        } else {
          return { ok: false, error: 'Not your turn.' };
        }
      } else {
        return { ok: false, error: 'Wait for your turn.' };
      }
    } else {
      const legal = isCardPlayable({
        card,
        topCard,
        activeColor: room.activeColor,
        pendingDrawCount: room.pendingDrawCount,
        rules: room.rules,
      });
      if (!legal) return { ok: false, error: 'This card cannot be played right now.' };
    }

    if (card.color === 'wild') {
      if (!params.chosenColor || !CARD_COLORS.includes(params.chosenColor)) {
        return { ok: false, error: 'Choose a valid color for your Wild card.' };
      }
    }

    // Next player has begun their turn -> previous UNO catch windows close
    this.clearUnoVulnerabilities(room, player.id);

    const previousColor = room.activeColor;
    const handBeforePlay = [...player.hand];
    player.hand.splice(cardIdx, 1);
    room.discardPile.push(card);
    room.turnNumber += 1;

    player.cardsPlayed += 1;
    if (card.color === 'wild') {
      player.wildsPlayed += 1;
    } else {
      player.colorPlays[card.color] += 1;
    }

    // Check immediate win
    if (player.hand.length === 0) {
      if (player.declaredUno) player.calledUnoAndWon = true;
      room.activeColor = card.color === 'wild' ? params.chosenColor! : card.color;
      this.finishMatch(room, player);
      return { ok: true };
    }

    // Check UNO vulnerability at 1 card
    if (player.hand.length === 1) {
      if ((player.isBot || player.autoPlay) && !player.declaredUno) {
        const callRate = player.autoPlay
          ? 1
          : player.botDifficulty === 'expert'
            ? 0.98
            : player.botDifficulty === 'hard'
              ? 0.9
              : player.botDifficulty === 'medium'
                ? 0.72
                : 0.5;
        if (Math.random() < callRate) {
          player.declaredUno = true;
        }
      }
      if (!player.declaredUno) {
        player.unoVulnerable = true;
      }
    } else {
      player.declaredUno = false;
      player.unoVulnerable = false;
    }

    // Apply card effects
    const count = room.players.length;
    if (card.color !== 'wild') {
      room.activeColor = card.color;
    } else {
      room.activeColor = params.chosenColor!;
    }

    if (card.value === 'skip') {
      const skippedIdx = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
      const skippedName = room.players[skippedIdx].username;
      room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 2);
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'turn_skipped',
        actorId: player.id,
        actorName: player.username,
        targetId: room.players[skippedIdx].id,
        targetName: skippedName,
        card,
        message: `${player.username} played Skip! ${skippedName} loses their turn.`,
        timestamp: Date.now(),
      };
    } else if (card.value === 'reverse') {
      room.direction = room.direction === 1 ? -1 : 1;
      if (count === 2) {
        // In 2-player UNO, Reverse acts like Skip!
        room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 2);
      } else {
        room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
      }
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'direction_reversed',
        actorId: player.id,
        actorName: player.username,
        card,
        message:
          count === 2
            ? `${player.username} played Reverse (acts as Skip in 2-player)!`
            : `${player.username} reversed play direction!`,
        timestamp: Date.now(),
      };
    } else if (card.value === 'draw2') {
      if (!room.rules.classicMode && room.rules.stackDraw2) {
        room.pendingDrawCount += 2;
        room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
        room.lastEvent = {
          id: `evt_${crypto.randomUUID()}`,
          type: 'draw_penalty',
          actorId: player.id,
          actorName: player.username,
          card,
          count: room.pendingDrawCount,
          message: `${player.username} stacked +2 (Total pending: +${room.pendingDrawCount})!`,
          timestamp: Date.now(),
        };
      } else {
        const victimIdx = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
        const victim = room.players[victimIdx];
        const drawn = this.drawCards(room, 2);
        victim.hand.push(...drawn);
        victim.declaredUno = false;
        victim.unoVulnerable = false;
        victim.peakCardsHeld = Math.max(victim.peakCardsHeld, victim.hand.length);
        room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 2);
        room.lastEvent = {
          id: `evt_${crypto.randomUUID()}`,
          type: 'draw_penalty',
          actorId: player.id,
          actorName: player.username,
          targetId: victim.id,
          targetName: victim.username,
          card,
          count: 2,
          message: `${player.username} played +2! ${victim.username} draws 2 and is skipped.`,
          timestamp: Date.now(),
        };
      }
    } else if (card.value === 'wild') {
      room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'wild_color',
        actorId: player.id,
        actorName: player.username,
        card,
        color: room.activeColor,
        message: `${player.username} played Wild and selected ${room.activeColor.toUpperCase()}!`,
        timestamp: Date.now(),
      };
    } else if (card.value === 'wild4') {
      if (!room.rules.classicMode && room.rules.stackWild4) {
        room.pendingDrawCount += 4;
        room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
        room.lastEvent = {
          id: `evt_${crypto.randomUUID()}`,
          type: 'draw_penalty',
          actorId: player.id,
          actorName: player.username,
          card,
          color: room.activeColor,
          count: room.pendingDrawCount,
          message: `${player.username} stacked Wild +4 -> ${room.activeColor.toUpperCase()} (Pending: +${room.pendingDrawCount})!`,
          timestamp: Date.now(),
        };
      } else {
        const challengerIdx = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
        const challenger = room.players[challengerIdx];
        const hadMatching = didPlayerHaveMatchingColor(
          handBeforePlay.filter((c) => c.id !== card.id),
          previousColor
        );
        room.currentTurnIndex = challengerIdx;
        room.pendingAction = {
          type: 'challenge_wd4',
          offenderId: player.id,
          offenderName: player.username,
          challengerId: challenger.id,
          challengerName: challenger.username,
          previousColor,
          chosenColor: room.activeColor,
          offenderHadMatchingColor: hadMatching,
        };
        room.lastEvent = {
          id: `evt_${crypto.randomUUID()}`,
          type: 'wild_color',
          actorId: player.id,
          actorName: player.username,
          targetId: challenger.id,
          targetName: challenger.username,
          card,
          color: room.activeColor,
          message: `${player.username} played Wild +4 (${room.activeColor.toUpperCase()})! ${challenger.username} may Accept or Challenge.`,
          timestamp: Date.now(),
        };
      }
    } else if (!room.rules.classicMode && room.rules.sevenO && card.value === '7' && count >= 2) {
      room.pendingAction = { type: 'seven_swap', playerId: player.id };
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'card_played',
        actorId: player.id,
        actorName: player.username,
        card,
        message: `${player.username} played a 7! Choosing a player to swap hands with...`,
        timestamp: Date.now(),
      };
    } else if (!room.rules.classicMode && room.rules.sevenO && card.value === '0' && count >= 2) {
      // Rotate all hands in play direction
      const hands = room.players.map((p) => p.hand);
      for (let i = 0; i < count; i++) {
        const fromIdx = (((i - room.direction) % count) + count) % count;
        room.players[i].hand = hands[fromIdx];
        room.players[i].declaredUno = room.players[i].hand.length === 1;
        room.players[i].unoVulnerable = false;
        room.players[i].peakCardsHeld = Math.max(room.players[i].peakCardsHeld, room.players[i].hand.length);
      }
      room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'zero_rotate',
        actorId: player.id,
        actorName: player.username,
        card,
        message: `${player.username} played a 0! All hands rotated!`,
        timestamp: Date.now(),
      };
    } else {
      room.currentTurnIndex = getNextPlayerIndex(room.currentTurnIndex, room.direction, count, 1);
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: isJumpIn ? 'jump_in' : 'card_played',
        actorId: player.id,
        actorName: player.username,
        card,
        message: isJumpIn
          ? `${player.username} Jumped In with ${getCardDisplayName(card)}!`
          : `${player.username} played ${getCardDisplayName(card)}.`,
        timestamp: Date.now(),
      };
    }

    this.startTurnTimer(room);
    this.broadcastRoomState(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handleDrawCard(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'playing') return { ok: false, error: 'No active match.' };
    if (room.pendingAction) return { ok: false, error: 'Resolve the pending action first.' };

    const currentPlayer = room.players[room.currentTurnIndex];
    if (!currentPlayer || currentPlayer.id !== userId) {
      return { ok: false, error: 'Wait for your turn.' };
    }

    this.clearUnoVulnerabilities(room, currentPlayer.id);

    // If accepting a stacked draw penalty
    if (room.pendingDrawCount > 0) {
      const amt = room.pendingDrawCount;
      const drawn = this.drawCards(room, amt);
      currentPlayer.hand.push(...drawn);
      currentPlayer.declaredUno = false;
      currentPlayer.unoVulnerable = false;
      currentPlayer.peakCardsHeld = Math.max(currentPlayer.peakCardsHeld, currentPlayer.hand.length);
      room.pendingDrawCount = 0;
      room.turnNumber += 1;
      room.currentTurnIndex = getNextPlayerIndex(
        room.currentTurnIndex,
        room.direction,
        room.players.length,
        1
      );
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'draw_penalty',
        actorId: currentPlayer.id,
        actorName: currentPlayer.username,
        count: drawn.length,
        message: `${currentPlayer.username} drew ${drawn.length} penalty cards.`,
        timestamp: Date.now(),
      };
      this.startTurnTimer(room);
      this.broadcastRoomState(room);
      this.scheduleBotIfNeeded(room);
      return { ok: true };
    }

    const topCard = room.discardPile[room.discardPile.length - 1] ?? null;

    // Optional house rule: Draw Until Playable
    if (!room.rules.classicMode && room.rules.drawUntilPlayable) {
      const drawnAll: Card[] = [];
      let playableCard: Card | null = null;
      for (let i = 0; i < 12; i++) {
        const [card] = this.drawCards(room, 1);
        if (!card) break;
        drawnAll.push(card);
        currentPlayer.hand.push(card);
        if (
          isCardPlayable({
            card,
            topCard,
            activeColor: room.activeColor,
            pendingDrawCount: 0,
            rules: room.rules,
          })
        ) {
          playableCard = card;
          break;
        }
      }
      currentPlayer.declaredUno = false;
      currentPlayer.unoVulnerable = false;
      currentPlayer.peakCardsHeld = Math.max(currentPlayer.peakCardsHeld, currentPlayer.hand.length);
      room.turnNumber += 1;

      if (playableCard) {
        if (room.rules.forcePlay) {
          const autoColor =
            playableCard.color === 'wild'
              ? CARD_COLORS[crypto.randomInt(0, CARD_COLORS.length)]
              : undefined;
          return this.handlePlayCard({
            userId: currentPlayer.id,
            cardId: playableCard.id,
            chosenColor: autoColor,
          });
        }
        room.pendingAction = {
          type: 'drawn_card_decision',
          playerId: currentPlayer.id,
          card: playableCard,
        };
        room.lastEvent = {
          id: `evt_${crypto.randomUUID()}`,
          type: 'card_drawn',
          actorId: currentPlayer.id,
          actorName: currentPlayer.username,
          count: drawnAll.length,
          message: `${currentPlayer.username} drew ${drawnAll.length} card${drawnAll.length > 1 ? 's' : ''} and found a playable card.`,
          timestamp: Date.now(),
        };
      } else {
        room.currentTurnIndex = getNextPlayerIndex(
          room.currentTurnIndex,
          room.direction,
          room.players.length,
          1
        );
        room.lastEvent = {
          id: `evt_${crypto.randomUUID()}`,
          type: 'card_drawn',
          actorId: currentPlayer.id,
          actorName: currentPlayer.username,
          count: drawnAll.length,
          message: `${currentPlayer.username} drew ${drawnAll.length} cards and passed.`,
          timestamp: Date.now(),
        };
      }
      this.startTurnTimer(room);
      this.broadcastRoomState(room);
      this.scheduleBotIfNeeded(room);
      return { ok: true };
    }

    // Classic single-card draw
    const [drawn] = this.drawCards(room, 1);
    if (!drawn) {
      room.currentTurnIndex = getNextPlayerIndex(
        room.currentTurnIndex,
        room.direction,
        room.players.length,
        1
      );
      this.startTurnTimer(room);
      this.broadcastRoomState(room);
      this.scheduleBotIfNeeded(room);
      return { ok: true };
    }

    currentPlayer.hand.push(drawn);
    currentPlayer.declaredUno = false;
    currentPlayer.unoVulnerable = false;
    currentPlayer.peakCardsHeld = Math.max(currentPlayer.peakCardsHeld, currentPlayer.hand.length);
    room.turnNumber += 1;

    const drawnIsPlayable = isCardPlayable({
      card: drawn,
      topCard,
      activeColor: room.activeColor,
      pendingDrawCount: 0,
      rules: room.rules,
    });

    if (drawnIsPlayable) {
      if (!room.rules.classicMode && room.rules.forcePlay) {
        const autoColor =
          drawn.color === 'wild' ? CARD_COLORS[crypto.randomInt(0, CARD_COLORS.length)] : undefined;
        return this.handlePlayCard({
          userId: currentPlayer.id,
          cardId: drawn.id,
          chosenColor: autoColor,
        });
      }
      room.pendingAction = {
        type: 'drawn_card_decision',
        playerId: currentPlayer.id,
        card: drawn,
      };
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'card_drawn',
        actorId: currentPlayer.id,
        actorName: currentPlayer.username,
        count: 1,
        message: `${currentPlayer.username} drew a playable card.`,
        timestamp: Date.now(),
      };
    } else {
      room.currentTurnIndex = getNextPlayerIndex(
        room.currentTurnIndex,
        room.direction,
        room.players.length,
        1
      );
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'card_drawn',
        actorId: currentPlayer.id,
        actorName: currentPlayer.username,
        count: 1,
        message: `${currentPlayer.username} drew 1 card.`,
        timestamp: Date.now(),
      };
    }

    this.startTurnTimer(room);
    this.broadcastRoomState(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handleKeepDrawnCard(userId: string): { ok: boolean; error?: string } {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'playing') return { ok: false, error: 'No active match.' };
    if (
      room.pendingAction?.type !== 'drawn_card_decision' ||
      room.pendingAction.playerId !== userId
    ) {
      return { ok: false, error: 'No drawn card decision pending.' };
    }

    const player = room.players[room.currentTurnIndex];
    room.pendingAction = null;
    room.currentTurnIndex = getNextPlayerIndex(
      room.currentTurnIndex,
      room.direction,
      room.players.length,
      1
    );
    room.lastEvent = {
      id: `evt_${crypto.randomUUID()}`,
      type: 'card_drawn',
      actorId: player.id,
      actorName: player.username,
      message: `${player.username} kept the drawn card and passed.`,
      timestamp: Date.now(),
    };

    this.startTurnTimer(room);
    this.broadcastRoomState(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handleChallengeWd4(userId: string, challenge: boolean): { ok: boolean; error?: string } {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'playing') return { ok: false, error: 'No active match.' };
    if (room.pendingAction?.type !== 'challenge_wd4' || room.pendingAction.challengerId !== userId) {
      return { ok: false, error: 'No Wild +4 challenge pending for you.' };
    }

    const pending = room.pendingAction;
    const offender = room.players.find((p) => p.id === pending.offenderId);
    const challenger = room.players.find((p) => p.id === pending.challengerId);
    room.pendingAction = null;

    if (!challenger || !offender) return { ok: false, error: 'Player missing.' };

    if (!challenge) {
      const drawn = this.drawCards(room, 4);
      challenger.hand.push(...drawn);
      challenger.declaredUno = false;
      challenger.unoVulnerable = false;
      challenger.peakCardsHeld = Math.max(challenger.peakCardsHeld, challenger.hand.length);
      room.currentTurnIndex = getNextPlayerIndex(
        room.currentTurnIndex,
        room.direction,
        room.players.length,
        1
      );
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'draw_penalty',
        actorId: challenger.id,
        actorName: challenger.username,
        count: 4,
        message: `${challenger.username} accepted Wild +4 and drew 4 cards.`,
        timestamp: Date.now(),
      };
    } else if (pending.offenderHadMatchingColor) {
      // Challenge succeeded! Offender cheated -> offender draws 4, challenger plays!
      const drawn = this.drawCards(room, 4);
      offender.hand.push(...drawn);
      offender.declaredUno = false;
      offender.unoVulnerable = false;
      offender.peakCardsHeld = Math.max(offender.peakCardsHeld, offender.hand.length);
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'wd4_challenge_won',
        actorId: challenger.id,
        actorName: challenger.username,
        targetId: offender.id,
        targetName: offender.username,
        count: 4,
        message: `Challenge WON! ${offender.username} held a ${pending.previousColor} card and draws 4!`,
        timestamp: Date.now(),
      };
    } else {
      // Challenge failed! Offender was legal -> challenger draws 6 and loses turn!
      const drawn = this.drawCards(room, 6);
      challenger.hand.push(...drawn);
      challenger.declaredUno = false;
      challenger.unoVulnerable = false;
      challenger.peakCardsHeld = Math.max(challenger.peakCardsHeld, challenger.hand.length);
      room.currentTurnIndex = getNextPlayerIndex(
        room.currentTurnIndex,
        room.direction,
        room.players.length,
        1
      );
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'wd4_challenge_lost',
        actorId: challenger.id,
        actorName: challenger.username,
        targetId: offender.id,
        targetName: offender.username,
        count: 6,
        message: `Challenge FAILED! Wild +4 was legal — ${challenger.username} draws 6 cards!`,
        timestamp: Date.now(),
      };
    }

    this.startTurnTimer(room);
    this.broadcastRoomState(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handleSevenSwap(userId: string, targetId: string): { ok: boolean; error?: string } {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'playing') return { ok: false, error: 'No active match.' };
    if (room.pendingAction?.type !== 'seven_swap' || room.pendingAction.playerId !== userId) {
      return { ok: false, error: 'No Seven-Swap pending.' };
    }

    const player = room.players.find((p) => p.id === userId);
    const target = room.players.find((p) => p.id === targetId && p.id !== userId);
    if (!player || !target) return { ok: false, error: 'Invalid swap target.' };

    const temp = player.hand;
    player.hand = target.hand;
    target.hand = temp;
    player.declaredUno = player.hand.length === 1;
    player.unoVulnerable = false;
    target.declaredUno = target.hand.length === 1;
    target.unoVulnerable = false;

    room.pendingAction = null;
    room.currentTurnIndex = getNextPlayerIndex(
      room.currentTurnIndex,
      room.direction,
      room.players.length,
      1
    );
    room.lastEvent = {
      id: `evt_${crypto.randomUUID()}`,
      type: 'seven_swap',
      actorId: player.id,
      actorName: player.username,
      targetId: target.id,
      targetName: target.username,
      message: `${player.username} swapped hands with ${target.username}!`,
      timestamp: Date.now(),
    };

    this.startTurnTimer(room);
    this.broadcastRoomState(room);
    this.scheduleBotIfNeeded(room);
    return { ok: true };
  }

  public handleCallUno(userId: string): void {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'playing') return;
    const player = room.players.find((p) => p.id === userId);
    if (!player || player.hand.length > 2) return;

    player.declaredUno = true;
    player.unoVulnerable = false;
    room.lastEvent = {
      id: `evt_${crypto.randomUUID()}`,
      type: 'uno_called',
      actorId: player.id,
      actorName: player.username,
      message: `${player.username} called UNO!`,
      timestamp: Date.now(),
    };
    this.broadcastRoomState(room);
  }

  public handleCatchUno(catcherId: string, targetId: string): void {
    const room = this.getRoomForUser(catcherId);
    if (!room || room.status !== 'playing') return;
    if (catcherId === targetId) return;
    const catcher = room.players.find((p) => p.id === catcherId);
    const target = room.players.find((p) => p.id === targetId);
    if (!catcher || !target) return;

    if (target.hand.length === 1 && target.unoVulnerable && !target.declaredUno) {
      const drawn = this.drawCards(room, 2);
      target.hand.push(...drawn);
      target.unoVulnerable = false;
      target.declaredUno = false;
      target.peakCardsHeld = Math.max(target.peakCardsHeld, target.hand.length);
      room.lastEvent = {
        id: `evt_${crypto.randomUUID()}`,
        type: 'uno_caught',
        actorId: catcher.id,
        actorName: catcher.username,
        targetId: target.id,
        targetName: target.username,
        count: 2,
        message: `${catcher.username} CAUGHT ${target.username} not calling UNO! +2 penalty cards!`,
        timestamp: Date.now(),
      };
      this.broadcastRoomState(room);
    }
  }

  public handleChat(userId: string, text: string, isQuickChat: boolean): void {
    const room = this.getRoomForUser(userId);
    if (!room) return;
    const now = Date.now();
    const last = this.chatRateLimits.get(userId) ?? 0;
    if (now - last < 700) return;
    this.chatRateLimits.set(userId, now);

    const player = room.players.find((p) => p.id === userId);
    if (!player) return;

    let cleanText = text.trim().slice(0, 160);
    if (!cleanText) return;
    if (room.mode === 'quick' && !isQuickChat && !QUICK_CHAT_MESSAGES.includes(cleanText)) {
      return; // Quick match uses quick chat for moderation safety
    }

    const msg: ChatMessage = {
      id: `msg_${crypto.randomUUID()}`,
      roomId: room.roomId,
      senderId: player.id,
      senderName: player.username,
      senderAvatarId: player.avatarId,
      text: cleanText,
      isQuickChat,
      timestamp: now,
    };

    for (const p of room.players) {
      if (!p.isBot) this.sendToUser(p.id, { type: 'chat_message', message: msg });
    }
    for (const s of room.spectators) {
      this.sendToUser(s.id, { type: 'chat_message', message: msg });
    }
  }

  public handleEmote(userId: string, emoteId: string): void {
    const room = this.getRoomForUser(userId);
    if (!room) return;
    const now = Date.now();
    const last = this.chatRateLimits.get(userId) ?? 0;
    if (now - last < 700) return;
    this.chatRateLimits.set(userId, now);

    const player = room.players.find((p) => p.id === userId);
    const emoteDef = EMOTES_LIST.find((e) => e.id === emoteId);
    if (!player || !emoteDef) return;

    const event: EmoteEvent = {
      id: `emo_${crypto.randomUUID()}`,
      roomId: room.roomId,
      senderId: player.id,
      senderName: player.username,
      emoteId: emoteDef.id,
      label: emoteDef.label,
      timestamp: now,
    };

    for (const p of room.players) {
      if (!p.isBot) this.sendToUser(p.id, { type: 'emote_event', emote: event });
    }
    for (const s of room.spectators) {
      this.sendToUser(s.id, { type: 'emote_event', emote: event });
    }
  }

  private finishMatch(room: ServerRoom, winner: ServerPlayer): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.botTimer) clearTimeout(room.botTimer);

    room.status = 'finished';
    room.winnerId = winner.id;
    room.pendingAction = null;
    room.turnDeadline = null;

    const durationSec = Math.max(
      1,
      Math.round((Date.now() - (room.matchStartedAt ?? Date.now())) / 1000)
    );

    let totalPoints = 0;
    for (const p of room.players) {
      if (p.id !== winner.id) {
        totalPoints += p.hand.reduce((acc, c) => acc + getCardPoints(c), 0);
      }
    }

    const isOnline = room.mode === 'quick' || room.mode === 'private';
    const isPractice = room.mode === 'practice';

    const participants = room.players.map((p) => {
      const isWinner = p.id === winner.id;
      const pointsContributed = isWinner ? 0 : p.hand.reduce((acc, c) => acc + getCardPoints(c), 0);
      const ratingDelta = isPractice
        ? 0
        : isWinner
          ? isOnline
            ? 28
            : 14
          : isOnline
            ? -12
            : -4;
      const xpEarned = isPractice ? 20 : isWinner ? (isOnline ? 140 : 90) : isOnline ? 45 : 30;
      const coinsEarned = isPractice ? 10 : isWinner ? (isOnline ? 120 : 75) : isOnline ? 30 : 20;

      return {
        userId: p.id,
        username: p.username,
        avatarId: p.avatarId,
        isBot: p.isBot,
        isWinner,
        cardsRemaining: p.hand.length,
        pointsContributed,
        cardsPlayed: p.cardsPlayed,
        wildsPlayed: p.wildsPlayed,
        colorPlays: p.colorPlays,
        ratingDelta,
        xpEarned,
        coinsEarned,
        calledUnoAndWon: p.calledUnoAndWon,
        peakCardsHeld: p.peakCardsHeld,
        currentRating: p.rating,
      };
    });

    const newlyUnlockedByUser = recordMatchCompletion({
      matchId: `m_${crypto.randomUUID()}`,
      mode: room.mode,
      winnerId: winner.id,
      winnerName: winner.username,
      durationSec,
      participants,
    });

    // Update in-memory ratings on room players for UI summary
    const results = participants.map((p) => {
      const updated = p.isBot ? null : getUserRowById(p.userId);
      const newRating = updated ? updated.rating : Math.max(400, p.currentRating + p.ratingDelta);
      return {
        id: p.userId,
        username: p.username,
        avatarId: p.avatarId,
        isWinner: p.isWinner,
        cardsRemaining: p.cardsRemaining,
        pointsContributed: p.pointsContributed,
        xpEarned: p.xpEarned,
        coinsEarned: p.coinsEarned,
        ratingDelta: p.ratingDelta,
        newRating,
        rankTier: getRankTier(newRating),
      };
    });

    const firstHumanUnlocked =
      Object.values(newlyUnlockedByUser).find((arr) => arr.length > 0) ?? [];

    room.roundSummary = {
      winnerId: winner.id,
      winnerName: winner.username,
      winnerAvatarId: winner.avatarId,
      totalPoints,
      durationSec,
      totalTurns: room.turnNumber,
      results,
      newlyUnlockedAchievements: firstHumanUnlocked,
    };

    room.lastEvent = {
      id: `evt_${crypto.randomUUID()}`,
      type: 'player_won',
      actorId: winner.id,
      actorName: winner.username,
      message: `${winner.username} wins the round with ${totalPoints} points!`,
      timestamp: Date.now(),
    };

    this.broadcastRoomState(room);
    this.broadcastOnlineStats();
  }

  public toggleAutoPlay(userId: string): void {
    const room = this.getRoomForUser(userId);
    if (!room || room.status !== 'playing') return;
    const player = room.players.find((p) => p.id === userId && !p.isBot);
    if (!player) return;
    player.autoPlay = !player.autoPlay;
    this.broadcastRoomState(room);
    if (player.autoPlay) {
      this.scheduleBotIfNeeded(room);
    }
  }

  private executeAutoMove(room: ServerRoom, playerId: string): void {
    if (room.status !== 'playing') return;
    const actor = room.players.find((p) => p.id === playerId);
    if (!actor) return;

    if (actor.isBot) {
      for (const pl of room.players) {
        if (pl.id !== actor.id && pl.hand.length === 1 && pl.unoVulnerable && !pl.declaredUno) {
          if (actor.botDifficulty === 'expert' || actor.botDifficulty === 'hard' || Math.random() < 0.45) {
            this.handleCatchUno(actor.id, pl.id);
          }
        }
      }
    }

    if (room.pendingAction?.type === 'challenge_wd4' && room.pendingAction.challengerId === actor.id) {
      const offender = room.players.find(
        (p) => p.id === (room.pendingAction as { offenderId: string }).offenderId
      );
      const shouldChallenge = actor.isBot
        ? decideBotWd4Challenge(actor.botDifficulty ?? 'medium', offender?.hand.length ?? 4)
        : false;
      this.handleChallengeWd4(actor.id, shouldChallenge);
      return;
    }

    if (room.pendingAction?.type === 'seven_swap' && room.pendingAction.playerId === actor.id) {
      const targetId = decideBotSevenSwapTarget(
        room.players.map((p) => ({ id: p.id, cardCount: p.hand.length })),
        actor.id
      );
      this.handleSevenSwap(actor.id, targetId);
      return;
    }

    if (
      room.pendingAction?.type === 'drawn_card_decision' &&
      room.pendingAction.playerId === actor.id
    ) {
      const drawnCard = room.pendingAction.card;
      const drawnDecision = decideBotDrawnCardPlay({
        difficulty: actor.botDifficulty ?? 'medium',
        hand: actor.hand,
        drawnCard,
        rules: room.rules,
        allOpponentCardCounts: room.players.filter((p) => p.id !== actor.id).map((p) => p.hand.length),
        discardHistory: room.discardPile,
      });
      if (drawnDecision.play) {
        this.handlePlayCard({
          userId: actor.id,
          cardId: drawnCard.id,
          chosenColor: drawnDecision.chosenColor,
        });
      } else {
        this.handleKeepDrawnCard(actor.id);
      }
      return;
    }

    if (room.players[room.currentTurnIndex]?.id !== actor.id) return;

    const nextIdx = getNextPlayerIndex(room.currentTurnIndex, room.direction, room.players.length, 1);
    const prevIdx = getNextPlayerIndex(room.currentTurnIndex, room.direction, room.players.length, -1);
    const nextCount = room.players[nextIdx]?.hand.length ?? 7;
    const prevCount = room.players[prevIdx]?.hand.length ?? nextCount;
    const decision = decideBotMove({
      difficulty: actor.botDifficulty ?? 'medium',
      hand: actor.hand,
      topCard: room.discardPile[room.discardPile.length - 1] ?? null,
      activeColor: room.activeColor,
      pendingDrawCount: room.pendingDrawCount,
      rules: room.rules,
      playerCount: room.players.length,
      nextPlayerCardCount: nextCount,
      prevPlayerCardCount: prevCount,
      direction: room.direction,
      allOpponentCardCounts: room.players.filter((p) => p.id !== actor.id).map((p) => p.hand.length),
      discardHistory: room.discardPile,
    });

    if (decision.action === 'play' && decision.cardId) {
      const res = this.handlePlayCard({
        userId: actor.id,
        cardId: decision.cardId,
        chosenColor: decision.chosenColor,
      });
      if (!res.ok) {
        this.handleDrawCard(actor.id);
      }
    } else {
      this.handleDrawCard(actor.id);
    }
  }

  private startTurnTimer(room: ServerRoom): void {
    if (room.turnTimer) clearTimeout(room.turnTimer);
    if (room.status !== 'playing' || room.rules.turnTimerSeconds === 0) {
      room.turnDeadline = null;
      return;
    }

    const seconds = room.rules.turnTimerSeconds;
    room.turnDeadline = Date.now() + seconds * 1000;
    const expectedTurn = room.turnNumber;

    room.turnTimer = setTimeout(() => {
      if (room.status !== 'playing' || room.turnNumber !== expectedTurn) return;
      const activePlayer = room.players[room.currentTurnIndex];
      if (!activePlayer) return;

      if (room.pendingAction?.type === 'challenge_wd4') {
        this.handleChallengeWd4(room.pendingAction.challengerId, false);
        return;
      }
      if (room.pendingAction?.type === 'drawn_card_decision') {
        this.handleKeepDrawnCard(room.pendingAction.playerId);
        return;
      }
      if (room.pendingAction?.type === 'seven_swap') {
        const targetId = decideBotSevenSwapTarget(
          room.players.map((p) => ({ id: p.id, cardCount: p.hand.length })),
          room.pendingAction.playerId
        );
        this.handleSevenSwap(room.pendingAction.playerId, targetId);
        return;
      }

      this.executeAutoMove(room, activePlayer.id);
    }, seconds * 1000);
  }

  private scheduleBotIfNeeded(room: ServerRoom): void {
    if (room.botTimer) clearTimeout(room.botTimer);
    if (room.status !== 'playing') return;

    const activePlayer = room.players[room.currentTurnIndex];
    if (!activePlayer) return;

    let actorToAutomate: ServerPlayer | undefined;
    if (room.pendingAction?.type === 'challenge_wd4') {
      const challengerId = room.pendingAction.challengerId;
      const challenger = room.players.find((pl) => pl.id === challengerId);
      if (challenger && (challenger.isBot || challenger.autoPlay)) actorToAutomate = challenger;
    } else if (room.pendingAction?.type === 'seven_swap') {
      const swapper = room.players.find(
        (pl) => pl.id === (room.pendingAction as { playerId: string }).playerId
      );
      if (swapper && (swapper.isBot || swapper.autoPlay)) actorToAutomate = swapper;
    } else if (room.pendingAction?.type === 'drawn_card_decision') {
      const drawer = room.players.find(
        (pl) => pl.id === (room.pendingAction as { playerId: string }).playerId
      );
      if (drawer && (drawer.isBot || drawer.autoPlay)) actorToAutomate = drawer;
    } else if (activePlayer.isBot || activePlayer.autoPlay) {
      actorToAutomate = activePlayer;
    }

    if (!actorToAutomate) return;

    const delay = actorToAutomate.autoPlay ? 550 : 650 + crypto.randomInt(0, 450);
    const actorId = actorToAutomate.id;

    room.botTimer = setTimeout(() => {
      if (room.status !== 'playing') return;
      const actor = room.players.find((p) => p.id === actorId);
      if (!actor || (!actor.isBot && !actor.autoPlay)) return;
      this.executeAutoMove(room, actor.id);
    }, delay);
  }

  public getRoomForUser(userId: string): ServerRoom | null {
    const roomId = this.userToRoom.get(userId);
    if (!roomId) return null;
    return this.rooms.get(roomId) ?? null;
  }

  public sanitizeStateForViewer(room: ServerRoom, viewerId: string): ClientGameState {
    const isSpectator = !room.players.some((p) => p.id === viewerId);

    const publicPlayers: PublicPlayer[] = room.players.map((p) => ({
      id: p.id,
      username: p.username,
      avatarId: p.avatarId,
      avatarFrame: p.avatarFrame,
      cardBack: p.cardBack,
      level: p.level,
      rating: p.rating,
      rankTier: getRankTier(p.rating),
      isBot: p.isBot,
      botDifficulty: p.botDifficulty,
      autoPlay: p.autoPlay,
      connected: p.connected,
      ready: p.ready,
      cardCount: p.hand.length,
      declaredUno: p.declaredUno,
      unoVulnerable: p.unoVulnerable,
      // STRICT HIDDEN-CARD PRIVACY: only expose hand to its own owner!
      hand: p.id === viewerId ? p.hand : undefined,
    }));

    let publicPending: PublicPendingAction | null = null;
    if (room.pendingAction?.type === 'challenge_wd4') {
      publicPending = {
        type: 'challenge_wd4',
        offenderId: room.pendingAction.offenderId,
        offenderName: room.pendingAction.offenderName,
        challengerId: room.pendingAction.challengerId,
        challengerName: room.pendingAction.challengerName,
        previousColor: room.pendingAction.previousColor,
        chosenColor: room.pendingAction.chosenColor,
        // Notice: offenderHadMatchingColor is NEVER leaked to clients!
      };
    } else if (room.pendingAction?.type === 'drawn_card_decision') {
      publicPending = {
        type: 'drawn_card_decision',
        playerId: room.pendingAction.playerId,
        card: room.pendingAction.playerId === viewerId ? room.pendingAction.card : undefined,
      };
    } else if (room.pendingAction?.type === 'seven_swap') {
      publicPending = {
        type: 'seven_swap',
        playerId: room.pendingAction.playerId,
      };
    }

    return {
      roomId: room.roomId,
      roomCode: room.roomCode,
      mode: room.mode,
      status: room.status,
      hostId: room.hostId,
      maxPlayers: room.maxPlayers,
      rules: room.rules,
      players: publicPlayers,
      spectators: room.spectators,
      currentTurnIndex: room.currentTurnIndex,
      direction: room.direction,
      topCard: room.discardPile[room.discardPile.length - 1] ?? null,
      activeColor: room.activeColor,
      drawPileCount: room.drawPile.length,
      discardPileCount: room.discardPile.length,
      pendingDrawCount: room.pendingDrawCount,
      pendingAction: publicPending,
      turnDeadline: room.turnDeadline,
      turnNumber: room.turnNumber,
      winnerId: room.winnerId,
      roundSummary: room.roundSummary,
      lastEvent: room.lastEvent,
      matchStartedAt: room.matchStartedAt,
      isSpectator,
    };
  }

  public getStateForUser(userId: string): ClientGameState | null {
    const roomId = this.userToRoom.get(userId) ?? this.spectatorToRoom.get(userId);
    if (!roomId) return null;
    const room = this.rooms.get(roomId);
    if (!room) return null;
    return this.sanitizeStateForViewer(room, userId);
  }

  private broadcastRoomState(room: ServerRoom): void {
    for (const p of room.players) {
      if (!p.isBot) {
        this.sendToUser(p.id, {
          type: 'game_state',
          state: this.sanitizeStateForViewer(room, p.id),
        });
      }
    }
    for (const s of room.spectators) {
      this.sendToUser(s.id, {
        type: 'game_state',
        state: this.sanitizeStateForViewer(room, s.id),
      });
    }
  }
}
