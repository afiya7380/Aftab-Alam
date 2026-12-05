export type CardColor = 'red' | 'blue' | 'green' | 'yellow';
export type AnyCardColor = CardColor | 'wild';

export type NumberValue = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';
export type ActionValue = 'skip' | 'reverse' | 'draw2';
export type WildValue = 'wild' | 'wild4';
export type CardValue = NumberValue | ActionValue | WildValue;

export interface Card {
  id: string;
  color: AnyCardColor;
  value: CardValue;
}

export type BotDifficulty = 'easy' | 'medium' | 'hard' | 'expert';
export type RoomMode = 'quick' | 'private' | 'bots' | 'practice' | 'local';
export type RankTier = 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Diamond' | 'Master';

export interface HouseRules {
  classicMode: boolean;
  stackDraw2: boolean;
  stackWild4: boolean;
  drawUntilPlayable: boolean;
  jumpIn: boolean;
  sevenO: boolean;
  forcePlay: boolean;
  startingHandSize: 5 | 7 | 9;
  turnTimerSeconds: 0 | 15 | 30 | 45 | 60;
}

export const CLASSIC_RULES: HouseRules = {
  classicMode: true,
  stackDraw2: false,
  stackWild4: false,
  drawUntilPlayable: false,
  jumpIn: false,
  sevenO: false,
  forcePlay: false,
  startingHandSize: 7,
  turnTimerSeconds: 30,
};

export interface PublicPlayer {
  id: string;
  username: string;
  avatarId: string;
  avatarFrame: string;
  cardBack: string;
  level: number;
  rating: number;
  rankTier: RankTier;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  autoPlay?: boolean;
  connected: boolean;
  ready: boolean;
  cardCount: number;
  declaredUno: boolean;
  unoVulnerable: boolean;
  hand?: Card[];
}

export interface SpectatorInfo {
  id: string;
  username: string;
  avatarId: string;
}

export type PublicPendingAction =
  | {
      type: 'challenge_wd4';
      offenderId: string;
      offenderName: string;
      challengerId: string;
      challengerName: string;
      previousColor: CardColor;
      chosenColor: CardColor;
    }
  | {
      type: 'drawn_card_decision';
      playerId: string;
      card?: Card;
    }
  | {
      type: 'seven_swap';
      playerId: string;
    };

export interface PlayerRoundResult {
  id: string;
  username: string;
  avatarId: string;
  isWinner: boolean;
  cardsRemaining: number;
  pointsContributed: number;
  xpEarned: number;
  coinsEarned: number;
  ratingDelta: number;
  newRating: number;
  rankTier: RankTier;
}

export interface RoundSummary {
  winnerId: string;
  winnerName: string;
  winnerAvatarId: string;
  totalPoints: number;
  durationSec: number;
  totalTurns: number;
  results: PlayerRoundResult[];
  newlyUnlockedAchievements: string[];
}

export interface GameEventSummary {
  id: string;
  type:
    | 'game_start'
    | 'card_played'
    | 'card_drawn'
    | 'turn_skipped'
    | 'direction_reversed'
    | 'draw_penalty'
    | 'wild_color'
    | 'uno_called'
    | 'uno_caught'
    | 'wd4_challenge_won'
    | 'wd4_challenge_lost'
    | 'seven_swap'
    | 'zero_rotate'
    | 'jump_in'
    | 'deck_reshuffled'
    | 'player_won';
  actorId?: string;
  actorName?: string;
  targetId?: string;
  targetName?: string;
  card?: Card;
  color?: CardColor;
  count?: number;
  message: string;
  timestamp: number;
}

export interface ClientGameState {
  roomId: string;
  roomCode: string;
  mode: RoomMode;
  status: 'lobby' | 'playing' | 'finished';
  hostId: string;
  maxPlayers: number;
  rules: HouseRules;
  players: PublicPlayer[];
  spectators: SpectatorInfo[];
  currentTurnIndex: number;
  direction: 1 | -1;
  topCard: Card | null;
  activeColor: CardColor;
  drawPileCount: number;
  discardPileCount: number;
  pendingDrawCount: number;
  pendingAction: PublicPendingAction | null;
  turnDeadline: number | null;
  turnNumber: number;
  winnerId: string | null;
  roundSummary: RoundSummary | null;
  lastEvent: GameEventSummary | null;
  matchStartedAt: number | null;
  isSpectator: boolean;
}

export interface UserProfile {
  id: string;
  username: string;
  email: string | null;
  isGuest: boolean;
  avatarId: string;
  avatarFrame: string;
  cardBack: string;
  tableTheme: string;
  level: number;
  xp: number;
  xpToNextLevel: number;
  coins: number;
  rating: number;
  rankTier: RankTier;
  gamesPlayed: number;
  gamesWon: number;
  gamesLost: number;
  winRate: number;
  totalCardsPlayed: number;
  favoriteColor: CardColor;
  currentStreak: number;
  bestStreak: number;
  dailyLastClaim: string | null;
  dailyStreak: number;
  unlockedCosmetics: string[];
  achievements: { id: string; unlockedAt: number }[];
  isOnline?: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  avatarId: string;
  avatarFrame: string;
  level: number;
  rating: number;
  rankTier: RankTier;
  gamesWon: number;
  gamesPlayed: number;
  winRate: number;
}

export interface FriendRecord {
  id: string;
  username: string;
  avatarId: string;
  avatarFrame: string;
  level: number;
  rating: number;
  rankTier: RankTier;
  status: 'accepted' | 'pending_incoming' | 'pending_outgoing' | 'blocked';
  isOnline: boolean;
  currentRoomCode?: string | null;
}

export interface MatchHistoryRecord {
  id: string;
  mode: RoomMode;
  winnerId: string;
  winnerName: string;
  players: { id: string; username: string; cardsRemaining: number; isWinner: boolean }[];
  durationSec: number;
  createdAt: number;
}

export interface MissionRecord {
  id: string;
  title: string;
  description: string;
  period: 'daily' | 'weekly';
  progress: number;
  target: number;
  rewardXp: number;
  rewardCoins: number;
  claimed: boolean;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatarId: string;
  text: string;
  isQuickChat: boolean;
  timestamp: number;
}

export interface EmoteEvent {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  emoteId: string;
  label: string;
  timestamp: number;
}

export interface RoomInvite {
  id: string;
  fromUserId: string;
  fromUsername: string;
  fromAvatarId: string;
  roomCode: string;
  createdAt: number;
}

export interface GameSettings {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  musicEnabled: boolean;
  soundVolume: number;
  voiceVolume: number;
  musicVolume: number;
  vibrationEnabled: boolean;
  animationIntensity: 'full' | 'subtle' | 'minimal';
  reducedMotion: boolean;
  language: 'en' | 'es' | 'fr';
  showPlayableHints: boolean;
  allowFriendInvites: boolean;
  showOnlineStatus: boolean;
}

export interface DailyRewardClaimResult {
  day: number;
  coins: number;
  xp: number;
  previousCoins: number;
  newCoins: number;
  unlockedCosmetic: {
    id: string;
    category: 'card_back' | 'avatar_frame' | 'table_theme';
    name: string;
    description: string;
    previewClass: string;
  } | null;
}

