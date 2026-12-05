import {
  decideAiDrawnCardPlay,
  decideAiMove,
  decideAiSevenSwapTarget,
  decideAiWd4Challenge,
  pickBestWildColor,
  scorePlayableCard,
  type AiMoveDecision,
} from '../shared/ai.ts';
import { CARD_COLORS, createStandardDeck, getCardDisplayName, getCardPoints, shuffleDeck } from '../shared/deck.ts';
import {
  didPlayerHaveMatchingColor,
  getNextPlayerIndex,
  isCardPlayable,
  isJumpInEligible,
  normalizeRules,
} from '../shared/rules.ts';
import type {
  BotDifficulty,
  Card,
  CardColor,
  ClientGameState,
  HouseRules,
  PublicPlayer,
  RoundSummary,
  UserProfile,
} from '../shared/types.ts';

export interface LocalPlayerInternal extends PublicPlayer {
  hand: Card[];
  cardsPlayed: number;
  wildsPlayed: number;
  colorPlays: Record<CardColor, number>;
  peakCardsHeld: number;
  calledUnoAndWon: boolean;
}

export interface LocalPlayerConfig {
  name: string;
  isBot?: boolean;
  botDifficulty?: BotDifficulty;
}

export interface LocalGameSession {
  matchId: string;
  syncedToServer: boolean;
  state: ClientGameState;
  drawPile: Card[];
  discardPile: Card[];
  players: LocalPlayerInternal[];
  wd4OffenderHadMatch: boolean;
  privacyCurtainOpen: boolean; // true only when passing device between >= 2 human players
}

export interface LocalMatchSyncPayload {
  matchId: string;
  winnerName: string;
  isHumanWinner: boolean;
  playerCount: number;
  durationSec: number;
  cardsPlayed: number;
  wildsPlayed: number;
  favoriteColor: CardColor;
  colorPlays: Record<CardColor, number>;
  calledUnoAndWon: boolean;
  peakCardsHeld: number;
  cardsRemaining: number;
}

export { pickBestWildColor, scorePlayableCard };

function createMatchId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `m_loc_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `m_loc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function drawFromLocal(session: LocalGameSession, count: number): Card[] {
  const out: Card[] = [];
  for (let i = 0; i < count; i++) {
    if (session.drawPile.length === 0) {
      if (session.discardPile.length <= 1) break;
      const top = session.discardPile.pop()!;
      session.drawPile = shuffleDeck(session.discardPile);
      session.discardPile = [top];
    }
    const c = session.drawPile.shift();
    if (c) out.push(c);
  }
  return out;
}

function updatePeakHeld(player: LocalPlayerInternal): void {
  if (player.hand.length > player.peakCardsHeld) {
    player.peakCardsHeld = player.hand.length;
  }
}

function shouldOpenPrivacyCurtain(
  session: LocalGameSession,
  prevTurnIndex: number,
  nextTurnIndex: number
): boolean {
  if (session.state.status !== 'playing') return false;
  const humanPlayers = session.players.filter((p) => !p.isBot);
  if (humanPlayers.length < 2) return false;
  const nextPlayer = session.players[nextTurnIndex];
  if (!nextPlayer || nextPlayer.isBot || nextPlayer.autoPlay) return false;
  return nextTurnIndex !== prevTurnIndex;
}

export function createLocalMatch(params: {
  playerNames: string[];
  playerConfigs?: LocalPlayerConfig[];
  rules: Partial<HouseRules>;
  hostAvatarId: string;
}): LocalGameSession {
  const rules = normalizeRules(params.rules);
  let deck = shuffleDeck(createStandardDeck());
  const avatars = ['tactician', 'phoenix', 'cipher', 'emerald', 'lion', 'wolf', 'panther', 'falcon', 'lotus', 'joker'];
  const configs: LocalPlayerConfig[] =
    params.playerConfigs && params.playerConfigs.length > 0
      ? params.playerConfigs
      : params.playerNames.map((name) => ({ name, isBot: false }));

  const players: LocalPlayerInternal[] = configs.map((cfg, idx) => {
    const hand = deck.splice(0, rules.startingHandSize);
    const isBot = Boolean(cfg.isBot && idx > 0);
    return {
      id: isBot ? `local_bot_${idx}` : `local_${idx}`,
      username: cfg.name.trim() || (isBot ? `Bot ${idx}` : `Player ${idx + 1}`),
      avatarId: idx === 0 ? params.hostAvatarId : avatars[idx % avatars.length],
      avatarFrame: 'none',
      cardBack: 'classic_obsidian',
      level: isBot ? (cfg.botDifficulty === 'expert' ? 20 : cfg.botDifficulty === 'hard' ? 12 : 5) : 1,
      rating: 1000,
      rankTier: 'Bronze',
      isBot,
      botDifficulty: isBot ? cfg.botDifficulty ?? 'medium' : undefined,
      autoPlay: false,
      connected: true,
      ready: true,
      cardCount: hand.length,
      declaredUno: false,
      unoVulnerable: false,
      hand,
      cardsPlayed: 0,
      wildsPlayed: 0,
      colorPlays: { red: 0, blue: 0, green: 0, yellow: 0 },
      peakCardsHeld: hand.length,
      calledUnoAndWon: false,
    };
  });

  let firstCard = deck.shift()!;
  while (firstCard.value === 'wild4') {
    deck.push(firstCard);
    deck = shuffleDeck(deck);
    firstCard = deck.shift()!;
  }

  let currentTurnIndex = 0;
  let direction: 1 | -1 = 1;
  const activeColor: CardColor =
    firstCard.color === 'wild' ? CARD_COLORS[Math.floor(Math.random() * 4)] : firstCard.color;

  const humanCount = players.filter((p) => !p.isBot).length;

  const session: LocalGameSession = {
    matchId: createMatchId(),
    syncedToServer: false,
    drawPile: deck,
    discardPile: [firstCard],
    players,
    wd4OffenderHadMatch: false,
    privacyCurtainOpen: humanCount >= 2,
    state: {
      roomId: 'local_session',
      roomCode: 'LOCAL',
      mode: 'local',
      status: 'playing',
      hostId: players[0].id,
      maxPlayers: players.length,
      rules,
      players,
      spectators: [],
      currentTurnIndex,
      direction,
      topCard: firstCard,
      activeColor,
      drawPileCount: deck.length,
      discardPileCount: 1,
      pendingDrawCount: 0,
      pendingAction: null,
      turnDeadline: null,
      turnNumber: 1,
      winnerId: null,
      roundSummary: null,
      lastEvent: {
        id: `evt_${Date.now()}`,
        type: 'game_start',
        card: firstCard,
        color: activeColor,
        message: `Local match started! Opening card: ${getCardDisplayName(firstCard)}.`,
        timestamp: Date.now(),
      },
      matchStartedAt: Date.now(),
      isSpectator: false,
    },
  };

  if (firstCard.value === 'skip') {
    currentTurnIndex = getNextPlayerIndex(0, direction, players.length, 1);
  } else if (firstCard.value === 'reverse') {
    direction = -1;
    currentTurnIndex = players.length === 2 ? 1 : players.length - 1;
  } else if (firstCard.value === 'draw2') {
    const drawn = drawFromLocal(session, 2);
    players[0].hand.push(...drawn);
    updatePeakHeld(players[0]);
    players[0].cardCount = players[0].hand.length;
    currentTurnIndex = getNextPlayerIndex(0, direction, players.length, 1);
  }

  session.state.currentTurnIndex = currentTurnIndex;
  session.state.direction = direction;
  if (players[currentTurnIndex]?.isBot) {
    session.privacyCurtainOpen = false;
  }
  syncPublicPlayers(session);
  return session;
}

function syncPublicPlayers(session: LocalGameSession) {
  session.state.players = session.players.map((p) => ({
    ...p,
    cardCount: p.hand.length,
    hand: p.hand,
  }));
  session.state.topCard = session.discardPile[session.discardPile.length - 1] ?? null;
  session.state.drawPileCount = session.drawPile.length;
  session.state.discardPileCount = session.discardPile.length;
}

export function localToggleAutoPlay(session: LocalGameSession, playerId: string): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  if (s.state.status !== 'playing') return session;
  const player = s.players.find((p) => p.id === playerId && !p.isBot);
  if (!player) return session;
  player.autoPlay = !player.autoPlay;
  if (player.autoPlay) {
    s.privacyCurtainOpen = false;
  }
  syncPublicPlayers(s);
  return s;
}

export function localCallUno(session: LocalGameSession, playerId: string): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  if (s.state.status !== 'playing') return session;
  const player = s.players.find((p) => p.id === playerId);
  if (!player || player.hand.length > 2) return session;

  player.declaredUno = true;
  player.unoVulnerable = false;
  s.state.lastEvent = {
    id: `evt_${Date.now()}`,
    type: 'uno_called',
    actorId: player.id,
    actorName: player.username,
    message: `${player.username} called UNO!`,
    timestamp: Date.now(),
  };
  syncPublicPlayers(s);
  return s;
}

export function localCatchUno(
  session: LocalGameSession,
  catcherId: string,
  targetId: string
): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  if (s.state.status !== 'playing' || catcherId === targetId) return session;
  const catcher = s.players.find((p) => p.id === catcherId);
  const target = s.players.find((p) => p.id === targetId);
  if (!catcher || !target) return session;

  if (target.hand.length === 1 && target.unoVulnerable && !target.declaredUno) {
    target.hand.push(...drawFromLocal(s, 2));
    updatePeakHeld(target);
    target.unoVulnerable = false;
    target.declaredUno = false;
    s.state.lastEvent = {
      id: `evt_${Date.now()}`,
      type: 'uno_caught',
      actorId: catcher.id,
      actorName: catcher.username,
      targetId: target.id,
      targetName: target.username,
      count: 2,
      message: `${catcher.username} CAUGHT ${target.username} not calling UNO! +2 penalty cards!`,
      timestamp: Date.now(),
    };
    syncPublicPlayers(s);
    return s;
  }
  return session;
}

export function localPlayCard(
  session: LocalGameSession,
  playerId: string,
  cardId: string,
  chosenColor?: CardColor
): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  const idx = s.players.findIndex((p) => p.id === playerId);
  if (idx === -1 || s.state.status !== 'playing') return session;

  const player = s.players[idx];
  if (s.state.pendingAction) {
    if (
      s.state.pendingAction.type === 'drawn_card_decision' &&
      s.state.pendingAction.playerId === playerId &&
      s.state.pendingAction.card?.id === cardId
    ) {
      s.state.pendingAction = null;
    } else {
      return session;
    }
  }

  const cardIdx = player.hand.findIndex((c) => c.id === cardId);
  if (cardIdx === -1) return session;
  const card = player.hand[cardIdx];

  const isTurn = s.state.currentTurnIndex === idx;
  if (!isTurn) {
    if (!s.state.rules.classicMode && s.state.rules.jumpIn && s.state.pendingDrawCount === 0) {
      if (!isJumpInEligible(card, s.state.topCard)) return session;
      s.state.currentTurnIndex = idx;
    } else {
      return session;
    }
  } else {
    if (
      !isCardPlayable({
        card,
        topCard: s.state.topCard,
        activeColor: s.state.activeColor,
        pendingDrawCount: s.state.pendingDrawCount,
        rules: s.state.rules,
      })
    ) {
      return session;
    }
  }

  for (const p of s.players) {
    if (p.id !== playerId) p.unoVulnerable = false;
  }

  const prevColor = s.state.activeColor;
  const handBefore = [...player.hand];
  player.hand.splice(cardIdx, 1);
  player.cardsPlayed += 1;
  if (card.color === 'wild') {
    player.wildsPlayed += 1;
  } else {
    player.colorPlays[card.color] += 1;
  }
  s.discardPile.push(card);
  s.state.pendingAction = null;
  s.state.turnNumber += 1;
  s.state.activeColor =
    card.color === 'wild' ? chosenColor ?? pickBestWildColor(player.hand, undefined, player.botDifficulty) : card.color;

  if (player.hand.length === 0) {
    if (player.declaredUno) player.calledUnoAndWon = true;
    s.state.status = 'finished';
    s.state.winnerId = player.id;
    let totalPoints = 0;
    const results = s.players.map((pl) => {
      const pts = pl.id === player.id ? 0 : pl.hand.reduce((a, c) => a + getCardPoints(c), 0);
      totalPoints += pts;
      return {
        id: pl.id,
        username: pl.username,
        avatarId: pl.avatarId,
        isWinner: pl.id === player.id,
        cardsRemaining: pl.hand.length,
        pointsContributed: pts,
        xpEarned: pl.id === player.id ? 60 : 25,
        coinsEarned: pl.id === player.id ? 50 : 15,
        ratingDelta: 0,
        newRating: 1000,
        rankTier: 'Bronze' as const,
      };
    });
    const summary: RoundSummary = {
      winnerId: player.id,
      winnerName: player.username,
      winnerAvatarId: player.avatarId,
      totalPoints,
      durationSec: Math.max(5, Math.round((Date.now() - (s.state.matchStartedAt ?? Date.now())) / 1000)),
      totalTurns: s.state.turnNumber,
      results,
      newlyUnlockedAchievements: [],
    };
    s.state.roundSummary = summary;
    s.state.lastEvent = {
      id: `evt_${Date.now()}`,
      type: 'player_won',
      actorId: player.id,
      actorName: player.username,
      message: `${player.username} wins the round with ${totalPoints} points!`,
      timestamp: Date.now(),
    };
    s.privacyCurtainOpen = false;
    syncPublicPlayers(s);
    return s;
  }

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

  const count = s.players.length;
  const prevTurn = s.state.currentTurnIndex;
  let eventType: LocalGameSession['state']['lastEvent'] extends infer E
    ? E extends { type: infer T }
      ? T
      : never
    : never = 'card_played';
  let eventTargetId: string | undefined;
  let eventTargetName: string | undefined;
  let eventCount: number | undefined;
  let eventColor: CardColor | undefined;
  let eventMessage = `${player.username} played ${getCardDisplayName(card)}.`;

  if (card.value === 'skip') {
    const skipped = s.players[getNextPlayerIndex(prevTurn, s.state.direction, count, 1)];
    s.state.currentTurnIndex = getNextPlayerIndex(prevTurn, s.state.direction, count, 2);
    eventType = 'turn_skipped';
    eventTargetId = skipped?.id;
    eventTargetName = skipped?.username;
    eventMessage = `${player.username} played Skip! ${skipped?.username ?? 'Next player'} loses their turn.`;
  } else if (card.value === 'reverse') {
    s.state.direction = s.state.direction === 1 ? -1 : 1;
    s.state.currentTurnIndex = getNextPlayerIndex(
      prevTurn,
      s.state.direction,
      count,
      count === 2 ? 2 : 1
    );
    eventType = 'direction_reversed';
    eventMessage =
      count === 2
        ? `${player.username} played Reverse (acts as Skip in 2-player)!`
        : `${player.username} reversed play direction!`;
  } else if (card.value === 'draw2') {
    if (!s.state.rules.classicMode && s.state.rules.stackDraw2) {
      s.state.pendingDrawCount += 2;
      s.state.currentTurnIndex = getNextPlayerIndex(prevTurn, s.state.direction, count, 1);
      eventType = 'draw_penalty';
      eventCount = s.state.pendingDrawCount;
      eventMessage = `${player.username} stacked +2 (Pending: +${s.state.pendingDrawCount})!`;
    } else {
      const victim = s.players[getNextPlayerIndex(prevTurn, s.state.direction, count, 1)];
      victim.hand.push(...drawFromLocal(s, 2));
      updatePeakHeld(victim);
      victim.declaredUno = false;
      victim.unoVulnerable = false;
      s.state.currentTurnIndex = getNextPlayerIndex(prevTurn, s.state.direction, count, 2);
      eventType = 'draw_penalty';
      eventTargetId = victim.id;
      eventTargetName = victim.username;
      eventCount = 2;
      eventMessage = `${player.username} played +2! ${victim.username} draws 2 and is skipped.`;
    }
  } else if (card.value === 'wild') {
    s.state.currentTurnIndex = getNextPlayerIndex(prevTurn, s.state.direction, count, 1);
    eventType = 'wild_color';
    eventColor = s.state.activeColor;
    eventMessage = `${player.username} played Wild and chose ${s.state.activeColor.toUpperCase()}!`;
  } else if (card.value === 'wild4') {
    if (!s.state.rules.classicMode && s.state.rules.stackWild4) {
      s.state.pendingDrawCount += 4;
      s.state.currentTurnIndex = getNextPlayerIndex(prevTurn, s.state.direction, count, 1);
      eventType = 'draw_penalty';
      eventColor = s.state.activeColor;
      eventCount = s.state.pendingDrawCount;
      eventMessage = `${player.username} stacked Wild +4 -> ${s.state.activeColor.toUpperCase()} (Pending: +${s.state.pendingDrawCount})!`;
    } else {
      const challengerIdx = getNextPlayerIndex(prevTurn, s.state.direction, count, 1);
      const challenger = s.players[challengerIdx];
      s.wd4OffenderHadMatch = didPlayerHaveMatchingColor(
        handBefore.filter((c) => c.id !== card.id),
        prevColor
      );
      s.state.currentTurnIndex = challengerIdx;
      s.state.pendingAction = {
        type: 'challenge_wd4',
        offenderId: player.id,
        offenderName: player.username,
        challengerId: challenger.id,
        challengerName: challenger.username,
        previousColor: prevColor,
        chosenColor: s.state.activeColor,
      };
      eventType = 'wild_color';
      eventTargetId = challenger.id;
      eventTargetName = challenger.username;
      eventColor = s.state.activeColor;
      eventMessage = `${player.username} played Wild +4 (${s.state.activeColor.toUpperCase()})!`;
    }
  } else if (!s.state.rules.classicMode && s.state.rules.sevenO && card.value === '7') {
    s.state.pendingAction = { type: 'seven_swap', playerId: player.id };
  } else if (!s.state.rules.classicMode && s.state.rules.sevenO && card.value === '0') {
    const hands = s.players.map((p) => p.hand);
    for (let i = 0; i < count; i++) {
      const fromIdx = (((i - s.state.direction) % count) + count) % count;
      s.players[i].hand = hands[fromIdx];
      updatePeakHeld(s.players[i]);
      s.players[i].declaredUno = s.players[i].hand.length === 1;
      s.players[i].unoVulnerable = false;
    }
    s.state.currentTurnIndex = getNextPlayerIndex(prevTurn, s.state.direction, count, 1);
    eventType = 'zero_rotate';
    eventMessage = `${player.username} played a 0! All hands rotated!`;
  } else {
    s.state.currentTurnIndex = getNextPlayerIndex(prevTurn, s.state.direction, count, 1);
  }

  s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
  s.state.lastEvent = {
    id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: eventType,
    actorId: player.id,
    actorName: player.username,
    targetId: eventTargetId,
    targetName: eventTargetName,
    card,
    color: eventColor,
    count: eventCount,
    message: eventMessage,
    timestamp: Date.now(),
  };

  syncPublicPlayers(s);
  return s;
}

export function localDrawCard(session: LocalGameSession): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  if (s.state.status !== 'playing' || s.state.pendingAction) return session;
  const prevTurn = s.state.currentTurnIndex;
  const player = s.players[prevTurn];

  for (const p of s.players) {
    if (p.id !== player.id) p.unoVulnerable = false;
  }

  if (s.state.pendingDrawCount > 0) {
    const count = s.state.pendingDrawCount;
    player.hand.push(...drawFromLocal(s, count));
    updatePeakHeld(player);
    player.declaredUno = false;
    s.state.pendingDrawCount = 0;
    s.state.turnNumber += 1;
    s.state.currentTurnIndex = getNextPlayerIndex(
      prevTurn,
      s.state.direction,
      s.players.length,
      1
    );
    s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
    s.state.lastEvent = {
      id: `evt_${Date.now()}`,
      type: 'draw_penalty',
      actorId: player.id,
      actorName: player.username,
      count,
      message: `${player.username} drew ${count} penalty cards.`,
      timestamp: Date.now(),
    };
    syncPublicPlayers(s);
    return s;
  }

  const drawBatch: Card[] = [];
  if (!s.state.rules.classicMode && s.state.rules.drawUntilPlayable) {
    for (let guard = 0; guard < 24; guard++) {
      const [c] = drawFromLocal(s, 1);
      if (!c) break;
      drawBatch.push(c);
      if (
        isCardPlayable({
          card: c,
          topCard: s.state.topCard,
          activeColor: s.state.activeColor,
          pendingDrawCount: 0,
          rules: s.state.rules,
        })
      ) {
        break;
      }
    }
  } else {
    const [c] = drawFromLocal(s, 1);
    if (c) drawBatch.push(c);
  }

  if (drawBatch.length === 0) {
    s.state.turnNumber += 1;
    s.state.currentTurnIndex = getNextPlayerIndex(
      prevTurn,
      s.state.direction,
      s.players.length,
      1
    );
    s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
    syncPublicPlayers(s);
    return s;
  }

  player.hand.push(...drawBatch);
  updatePeakHeld(player);
  player.declaredUno = false;
  const lastDrawn = drawBatch[drawBatch.length - 1];

  if (
    isCardPlayable({
      card: lastDrawn,
      topCard: s.state.topCard,
      activeColor: s.state.activeColor,
      pendingDrawCount: 0,
      rules: s.state.rules,
    })
  ) {
    if (!s.state.rules.classicMode && s.state.rules.forcePlay) {
      syncPublicPlayers(s);
      const forcedColor =
        lastDrawn.color === 'wild'
          ? pickBestWildColor(player.hand, lastDrawn.id, player.botDifficulty ?? 'hard', s.discardPile)
          : undefined;
      return localPlayCard(s, player.id, lastDrawn.id, forcedColor);
    }
    s.state.pendingAction = { type: 'drawn_card_decision', playerId: player.id, card: lastDrawn };
    s.state.lastEvent = {
      id: `evt_${Date.now()}`,
      type: 'card_drawn',
      actorId: player.id,
      actorName: player.username,
      count: drawBatch.length,
      message: `${player.username} drew a playable card.`,
      timestamp: Date.now(),
    };
  } else {
    s.state.turnNumber += 1;
    s.state.currentTurnIndex = getNextPlayerIndex(
      prevTurn,
      s.state.direction,
      s.players.length,
      1
    );
    s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
    s.state.lastEvent = {
      id: `evt_${Date.now()}`,
      type: 'card_drawn',
      actorId: player.id,
      actorName: player.username,
      count: drawBatch.length,
      message: `${player.username} drew ${drawBatch.length} card${drawBatch.length > 1 ? 's' : ''}.`,
      timestamp: Date.now(),
    };
  }

  syncPublicPlayers(s);
  return s;
}

export function localKeepDrawn(session: LocalGameSession): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  const prevTurn = s.state.currentTurnIndex;
  const player = s.players[prevTurn];
  s.state.pendingAction = null;
  s.state.turnNumber += 1;
  s.state.currentTurnIndex = getNextPlayerIndex(
    prevTurn,
    s.state.direction,
    s.players.length,
    1
  );
  s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
  if (player) {
    s.state.lastEvent = {
      id: `evt_${Date.now()}`,
      type: 'card_drawn',
      actorId: player.id,
      actorName: player.username,
      count: 1,
      message: `${player.username} drew a card and passed.`,
      timestamp: Date.now(),
    };
  }
  syncPublicPlayers(s);
  return s;
}

export function localChallengeWd4(session: LocalGameSession, challenge: boolean): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  if (s.state.pendingAction?.type !== 'challenge_wd4') return session;
  const prevTurn = s.state.currentTurnIndex;
  const offender = s.players.find((p) => p.id === (s.state.pendingAction as { offenderId: string }).offenderId)!;
  const challenger = s.players.find(
    (p) => p.id === (s.state.pendingAction as { challengerId: string }).challengerId
  )!;
  s.state.pendingAction = null;

  if (!challenge) {
    challenger.hand.push(...drawFromLocal(s, 4));
    updatePeakHeld(challenger);
    challenger.declaredUno = false;
    s.state.turnNumber += 1;
    s.state.currentTurnIndex = getNextPlayerIndex(
      prevTurn,
      s.state.direction,
      s.players.length,
      1
    );
    s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
    s.state.lastEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'draw_penalty',
      actorId: challenger.id,
      actorName: challenger.username,
      targetId: challenger.id,
      targetName: challenger.username,
      count: 4,
      message: `${challenger.username} accepted the +4 penalty and drew 4 cards.`,
      timestamp: Date.now(),
    };
  } else if (s.wd4OffenderHadMatch) {
    offender.hand.push(...drawFromLocal(s, 4));
    updatePeakHeld(offender);
    offender.declaredUno = false;
    s.privacyCurtainOpen = false;
    s.state.lastEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'wd4_challenge_won',
      actorId: challenger.id,
      actorName: challenger.username,
      targetId: offender.id,
      targetName: offender.username,
      count: 4,
      message: `Challenge won! ${offender.username} draws 4.`,
      timestamp: Date.now(),
    };
  } else {
    challenger.hand.push(...drawFromLocal(s, 6));
    updatePeakHeld(challenger);
    challenger.declaredUno = false;
    s.state.turnNumber += 1;
    s.state.currentTurnIndex = getNextPlayerIndex(
      prevTurn,
      s.state.direction,
      s.players.length,
      1
    );
    s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
    s.state.lastEvent = {
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: 'wd4_challenge_lost',
      actorId: challenger.id,
      actorName: challenger.username,
      targetId: challenger.id,
      targetName: challenger.username,
      count: 6,
      message: `Challenge failed! ${challenger.username} draws 6.`,
      timestamp: Date.now(),
    };
  }

  syncPublicPlayers(s);
  return s;
}

export function localSevenSwap(session: LocalGameSession, targetId: string): LocalGameSession {
  const s = structuredClone(session) as LocalGameSession;
  if (s.state.pendingAction?.type !== 'seven_swap') return session;
  const prevTurn = s.state.currentTurnIndex;
  const p1 = s.players.find((p) => p.id === (s.state.pendingAction as { playerId: string }).playerId);
  const p2 = s.players.find((p) => p.id === targetId);
  if (p1 && p2) {
    const tmp = p1.hand;
    p1.hand = p2.hand;
    p2.hand = tmp;
    updatePeakHeld(p1);
    updatePeakHeld(p2);
    p1.declaredUno = p1.hand.length === 1;
    p2.declaredUno = p2.hand.length === 1;
    p1.unoVulnerable = false;
    p2.unoVulnerable = false;
  }
  s.state.pendingAction = null;
  s.state.turnNumber += 1;
  s.state.currentTurnIndex = getNextPlayerIndex(
    prevTurn,
    s.state.direction,
    s.players.length,
    1
  );
  s.privacyCurtainOpen = shouldOpenPrivacyCurtain(s, prevTurn, s.state.currentTurnIndex);
  syncPublicPlayers(s);
  return s;
}

/**
 * Evaluates the current local game state and computes the best strategic AI move
 * using color matching, number matching, low-card opponent Wild +4/action pressure,
 * and direction-aware Reverse/Skip scoring.
 */
export function decideLocalAiMove(session: LocalGameSession, playerId: string): AiMoveDecision {
  const idx = session.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return { action: 'draw' };
  const actor = session.players[idx];

  const nextIdx = getNextPlayerIndex(idx, session.state.direction, session.players.length, 1);
  const prevIdx = getNextPlayerIndex(idx, session.state.direction, session.players.length, -1);

  return decideAiMove({
    difficulty: actor.botDifficulty ?? 'hard',
    hand: actor.hand,
    topCard: session.discardPile[session.discardPile.length - 1] ?? null,
    activeColor: session.state.activeColor,
    pendingDrawCount: session.state.pendingDrawCount,
    rules: session.state.rules,
    playerCount: session.players.length,
    nextPlayerCardCount: session.players[nextIdx]?.hand.length ?? 7,
    prevPlayerCardCount: session.players[prevIdx]?.hand.length ?? 7,
    direction: session.state.direction,
    allOpponentCardCounts: session.players.filter((p) => p.id !== actor.id).map((p) => p.hand.length),
    discardHistory: session.discardPile,
  });
}

/**
 * Returns the player ID whose turn or pending action is currently automated (bot or autoPlay).
 */
export function getAutomatedLocalActorId(session: LocalGameSession): string | null {
  if (session.state.status !== 'playing') return null;

  const pending = session.state.pendingAction;
  if (pending?.type === 'challenge_wd4') {
    const challenger = session.players.find((p) => p.id === pending.challengerId);
    return challenger && (challenger.isBot || challenger.autoPlay) ? challenger.id : null;
  }
  if (pending?.type === 'seven_swap' || pending?.type === 'drawn_card_decision') {
    const actor = session.players.find((p) => p.id === pending.playerId);
    return actor && (actor.isBot || actor.autoPlay) ? actor.id : null;
  }

  const active = session.players[session.state.currentTurnIndex];
  return active && (active.isBot || active.autoPlay) ? active.id : null;
}

/**
 * Advances one AI decision step in a local match (handling UNO catches, pending actions,
 * strategic card selection, or drawing).
 */
export function stepLocalAiTurn(session: LocalGameSession): LocalGameSession {
  if (session.state.status !== 'playing') return session;
  const actorId = getAutomatedLocalActorId(session);
  if (!actorId) return session;

  let current = session;
  const actor = current.players.find((p) => p.id === actorId);
  if (!actor) return session;

  // Catch any opponent who forgot to declare UNO
  if (actor.isBot) {
    for (const pl of current.players) {
      if (pl.id !== actor.id && pl.hand.length === 1 && pl.unoVulnerable && !pl.declaredUno) {
        if (actor.botDifficulty === 'expert' || actor.botDifficulty === 'hard' || Math.random() < 0.45) {
          current = localCatchUno(current, actor.id, pl.id);
        }
      }
    }
  }

  if (current.state.pendingAction?.type === 'challenge_wd4') {
    const offender = current.players.find(
      (p) => p.id === (current.state.pendingAction as { offenderId: string }).offenderId
    );
    const shouldChallenge = actor.isBot
      ? decideAiWd4Challenge(actor.botDifficulty ?? 'medium', offender?.hand.length ?? 4)
      : false;
    return localChallengeWd4(current, shouldChallenge);
  }

  if (current.state.pendingAction?.type === 'seven_swap') {
    const targetId = decideAiSevenSwapTarget(
      current.players.map((p) => ({ id: p.id, cardCount: p.hand.length })),
      actor.id
    );
    return localSevenSwap(current, targetId);
  }

  if (current.state.pendingAction?.type === 'drawn_card_decision' && current.state.pendingAction.card) {
    const drawnCard = current.state.pendingAction.card;
    const drawnDecision = decideAiDrawnCardPlay({
      difficulty: actor.botDifficulty ?? 'hard',
      hand: actor.hand,
      drawnCard,
      rules: current.state.rules,
      allOpponentCardCounts: current.players.filter((p) => p.id !== actor.id).map((p) => p.hand.length),
      discardHistory: current.discardPile,
    });
    if (drawnDecision.play) {
      return localPlayCard(current, actor.id, drawnCard.id, drawnDecision.chosenColor);
    }
    return localKeepDrawn(current);
  }

  const decision = decideLocalAiMove(current, actor.id);
  if (decision.action === 'play' && decision.cardId) {
    const played = localPlayCard(current, actor.id, decision.cardId, decision.chosenColor);
    if (played !== current) return played;
  }
  return localDrawCard(current);
}

export function buildLocalCompletionSyncPayload(
  session: LocalGameSession,
  primaryUsername?: string
): LocalMatchSyncPayload | null {
  if (session.state.status !== 'finished' || !session.state.roundSummary) return null;
  const summary = session.state.roundSummary;
  const p0 =
    session.players.find((p) => primaryUsername && p.username === primaryUsername) ?? session.players[0];
  if (!p0) return null;

  let favoriteColor: CardColor = session.state.activeColor;
  let bestCount = -1;
  for (const c of CARD_COLORS) {
    if (p0.colorPlays[c] > bestCount) {
      bestCount = p0.colorPlays[c];
      favoriteColor = c;
    }
  }

  return {
    matchId: session.matchId,
    winnerName: summary.winnerName,
    isHumanWinner: summary.winnerId === p0.id,
    playerCount: session.players.length,
    durationSec: summary.durationSec,
    cardsPlayed: Math.max(1, p0.cardsPlayed),
    wildsPlayed: p0.wildsPlayed,
    favoriteColor,
    colorPlays: p0.colorPlays,
    calledUnoAndWon: p0.calledUnoAndWon,
    peakCardsHeld: Math.max(7, p0.peakCardsHeld),
    cardsRemaining: p0.hand.length,
  };
}

export async function syncLocalMatchWithServer(
  session: LocalGameSession,
  token: string,
  primaryUsername?: string
): Promise<{
  ok: boolean;
  user?: UserProfile;
  newlyUnlocked?: string[];
  alreadySynced?: boolean;
}> {
  const payload = buildLocalCompletionSyncPayload(session, primaryUsername);
  if (!payload || !token) return { ok: false };

  try {
    const res = await fetch('/api/matches/local-complete', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'DuplicateUNO',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    return {
      ok: true,
      user: data.user,
      newlyUnlocked: Array.isArray(data.newlyUnlocked) ? data.newlyUnlocked : [],
      alreadySynced: Boolean(data.alreadySynced),
    };
  } catch {
    return { ok: false };
  }
}

/**
 * Reconciles a local session with authoritative server game state so active
 * online/bot server rooms always take precedence without clobbering finished syncs.
 */
export function reconcileLocalWithServerState(
  localSession: LocalGameSession | null,
  serverState: ClientGameState | null
): LocalGameSession | null {
  if (serverState && serverState.mode !== 'local') {
    return null;
  }
  return localSession;
}
