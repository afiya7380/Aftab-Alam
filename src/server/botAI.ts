import {
  decideAiDrawnCardPlay,
  decideAiMove,
  decideAiSevenSwapTarget,
  decideAiWd4Challenge,
  pickBestWildColor,
} from '../shared/ai.ts';
import type { BotDifficulty, Card, CardColor, HouseRules } from '../shared/types.ts';

export interface BotContext {
  difficulty: BotDifficulty;
  hand: Card[];
  topCard: Card | null;
  activeColor: CardColor;
  pendingDrawCount: number;
  rules: HouseRules;
  playerCount?: number;
  nextPlayerCardCount: number;
  prevPlayerCardCount?: number;
  direction?: 1 | -1;
  allOpponentCardCounts: number[];
  discardHistory?: Card[];
}

export interface BotMoveDecision {
  action: 'play' | 'draw';
  cardId?: string;
  chosenColor?: CardColor;
}

export { pickBestWildColor };

export function decideBotMove(ctx: BotContext): BotMoveDecision {
  return decideAiMove({
    difficulty: ctx.difficulty,
    hand: ctx.hand,
    topCard: ctx.topCard,
    activeColor: ctx.activeColor,
    pendingDrawCount: ctx.pendingDrawCount,
    rules: ctx.rules,
    playerCount: ctx.playerCount ?? ctx.allOpponentCardCounts.length + 1,
    nextPlayerCardCount: ctx.nextPlayerCardCount,
    prevPlayerCardCount: ctx.prevPlayerCardCount ?? ctx.nextPlayerCardCount,
    direction: ctx.direction ?? 1,
    allOpponentCardCounts: ctx.allOpponentCardCounts,
    discardHistory: ctx.discardHistory,
  });
}

export function decideBotDrawnCardPlay(params: {
  difficulty: BotDifficulty;
  hand: Card[];
  drawnCard: Card;
  rules: HouseRules;
  allOpponentCardCounts: number[];
  discardHistory?: Card[];
}): { play: boolean; chosenColor?: CardColor } {
  return decideAiDrawnCardPlay(params);
}

export function decideBotWd4Challenge(difficulty: BotDifficulty, offenderCardCount: number): boolean {
  return decideAiWd4Challenge(difficulty, offenderCardCount);
}

export function decideBotSevenSwapTarget(
  players: { id: string; cardCount: number }[],
  botId: string
): string {
  return decideAiSevenSwapTarget(players, botId);
}
