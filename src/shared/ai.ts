import { CARD_COLORS, getCardPoints } from './deck.ts';
import { didPlayerHaveMatchingColor, isCardPlayable } from './rules.ts';
import type { BotDifficulty, Card, CardColor, HouseRules } from './types.ts';

export interface AiDecisionContext {
  difficulty: BotDifficulty;
  hand: Card[];
  topCard: Card | null;
  activeColor: CardColor;
  pendingDrawCount: number;
  rules: HouseRules;
  playerCount: number;
  nextPlayerCardCount: number;
  prevPlayerCardCount?: number;
  direction?: 1 | -1;
  allOpponentCardCounts: number[];
  discardHistory?: Card[];
}

export interface AiMoveDecision {
  action: 'play' | 'draw';
  cardId?: string;
  chosenColor?: CardColor;
  score?: number;
}

export function getColorCounts(hand: readonly Card[], excludeCardId?: string): Record<CardColor, number> {
  const counts: Record<CardColor, number> = { red: 0, blue: 0, green: 0, yellow: 0 };
  for (const c of hand) {
    if (c.id === excludeCardId) continue;
    if (c.color !== 'wild') {
      counts[c.color] += 1;
    }
  }
  return counts;
}

export function pickBestWildColor(
  hand: readonly Card[],
  excludeCardId?: string,
  difficulty: BotDifficulty = 'hard',
  discardHistory?: readonly Card[]
): CardColor {
  const scores: Record<CardColor, number> = { red: 0, blue: 0, green: 0, yellow: 0 };

  for (const c of hand) {
    if (c.id === excludeCardId || c.color === 'wild') continue;
    scores[c.color] += 10;
    if (c.value === 'draw2' || c.value === 'skip' || c.value === 'reverse') {
      scores[c.color] += 3;
    } else {
      scores[c.color] += Math.min(2, Number(c.value) * 0.15);
    }
  }

  // Expert tie-breaker: slightly prefer colors with fewer already-discarded cards (more live cards left)
  if (difficulty === 'expert' && discardHistory && discardHistory.length > 0) {
    for (const d of discardHistory) {
      if (d.color !== 'wild') {
        scores[d.color] -= 0.15;
      }
    }
  }

  const sorted = [...CARD_COLORS].sort((a, b) => scores[b] - scores[a]);
  return sorted[0] ?? 'red';
}

export function scorePlayableCard(card: Card, ctx: AiDecisionContext): number {
  const remainingHand = ctx.hand.filter((c) => c.id !== card.id);
  const remainingCount = remainingHand.length;

  // Immediate win is always optimal
  if (remainingCount === 0) {
    return 10000;
  }

  const colorCounts = getColorCounts(ctx.hand, card.id);
  const allOpp = ctx.allOpponentCardCounts.length > 0 ? ctx.allOpponentCardCounts : [7];
  const minOppCards = Math.min(...allOpp);
  const nextCount = ctx.nextPlayerCardCount;
  const prevCount = ctx.prevPlayerCardCount ?? nextCount;

  const nextCritical = nextCount <= 1;
  const nextDanger = nextCount <= 2;
  const nextLow = nextCount <= 3;
  const anyDanger = minOppCards <= 2;

  let score = 0;

  // Penultimate card lookahead (hand.length === 2 -> leaving 1 card)
  if (remainingCount === 1) {
    const lastCard = remainingHand[0];
    if (lastCard.color === 'wild') {
      score += 48;
    } else if (card.color === lastCard.color) {
      score += 36;
    } else if (card.value === lastCard.value) {
      score += 28;
    }
    if (ctx.playerCount === 2 && (card.value === 'skip' || card.value === 'reverse')) {
      score += 55;
    }
  }

  // Stacking defense when a draw penalty is active
  if (ctx.pendingDrawCount > 0) {
    if (card.value === 'draw2') score += 80;
    if (card.value === 'wild4') score += 40; // Save +4 if +2 can pass the stack
    return score + (card.color !== 'wild' ? colorCounts[card.color] * 5 : 0);
  }

  // Color matching & number/symbol matching synergy
  if (card.color !== 'wild') {
    const remainingSameColor = colorCounts[card.color];
    const activeColorCount = colorCounts[ctx.activeColor];
    const isColorMatch = card.color === ctx.activeColor;
    const isValueMatch = Boolean(ctx.topCard && card.value === ctx.topCard.value);

    // Base reward for holding follow-up cards of the played color
    score += remainingSameColor * 7;

    if (isColorMatch) {
      // Keep running our active color if we have follow-up cards
      score += remainingSameColor > 0 ? 12 : 4;
    }

    if (isValueMatch && !isColorMatch) {
      // Strategic color pivot via number/symbol matching!
      const colorAdvantage = remainingSameColor - activeColorCount;
      if (colorAdvantage > 0) {
        score += colorAdvantage * 14 + 14;
      } else if (activeColorCount === 0) {
        score += 18;
      } else {
        score -= 6; // Avoid abandoning a stronger active color unnecessarily
      }
    }

    // Number shedding & duplicate flexibility
    const isNumberCard = card.value >= '0' && card.value <= '9';
    if (isNumberCard) {
      const numVal = Number(card.value);
      score += numVal * 1.25; // Shed higher point numbers first
      const sameValueCount = remainingHand.filter((h) => h.value === card.value).length;
      if (sameValueCount > 0) {
        score += 7; // Keep flexibility across colors when shedding duplicates
      }
    }
  } else {
    // Wild & Wild Draw Four
    const bestColor = pickBestWildColor(ctx.hand, card.id, ctx.difficulty, ctx.discardHistory);
    const bestColorCount = colorCounts[bestColor];
    const activeColorCount = colorCounts[ctx.activeColor];

    if (card.value === 'wild') {
      if (activeColorCount === 0 && bestColorCount >= 2) {
        score += 22; // Great pivot out of a dead color
      } else {
        score -= ctx.difficulty === 'expert' ? 32 : 24; // Conserve Wild for emergencies
      }
    }

    if (card.value === 'wild4') {
      const hasActiveMatch = didPlayerHaveMatchingColor(remainingHand, ctx.activeColor);
      const hasNonBluffStop = remainingHand.some(
        (c) =>
          (c.value === 'draw2' || c.value === 'skip' || (ctx.playerCount === 2 && c.value === 'reverse')) &&
          isCardPlayable({
            card: c,
            topCard: ctx.topCard,
            activeColor: ctx.activeColor,
            pendingDrawCount: 0,
            rules: ctx.rules,
          })
      );

      // Strong strategic incentive when next player or opponents have low cards
      if (nextCritical) {
        score += hasActiveMatch && hasNonBluffStop ? 40 : 150;
      } else if (nextDanger) {
        score += 110;
      } else if (anyDanger) {
        score += 72;
      } else if (nextLow) {
        score += 52;
      } else {
        // Opponents have plenty of cards: save Wild +4 for when opponents are low
        score -= ctx.difficulty === 'expert' ? 60 : 48;
      }

      // Penalty for risky illegal bluffing unless desperate against a 1-card opponent
      if (hasActiveMatch && !nextCritical) {
        score -= ctx.difficulty === 'expert' || ctx.difficulty === 'hard' ? 48 : 24;
      }
    }
  }

  // Strategic action cards: Draw 2, Skip, Reverse
  if (card.value === 'draw2') {
    if (nextCritical) score += 140;
    else if (nextDanger) score += 105;
    else if (nextLow) score += 55;
    else if (minOppCards >= 5) score -= 12; // Hold +2 for defense/low-card stops
  } else if (card.value === 'skip') {
    if (nextCritical) score += 130;
    else if (nextDanger) score += 92;
    else if (nextLow) score += 45;
    if (ctx.playerCount === 2) {
      const followUps = card.color !== 'wild' ? colorCounts[card.color] : 0;
      score += 26 + followUps * 5;
    }
  } else if (card.value === 'reverse') {
    if (ctx.playerCount === 2) {
      // Acts as Skip in 2-player mode
      if (nextCritical) score += 130;
      else if (nextDanger) score += 92;
      else if (nextLow) score += 45;
      const followUps = card.color !== 'wild' ? colorCounts[card.color] : 0;
      score += 26 + followUps * 5;
    } else {
      if (nextDanger && prevCount > nextCount) {
        score += 78; // Deflect turn away from dangerous next player
      } else if (prevCount <= 2 && prevCount < nextCount) {
        score -= 72; // Avoid sending turn right back to a 1-2 card opponent
      } else if (nextLow && prevCount >= nextCount + 2) {
        score += 36;
      }
    }
  }

  // Seven-O house rules awareness
  if (!ctx.rules.classicMode && ctx.rules.sevenO) {
    if (card.value === '7') {
      if (remainingCount - minOppCards >= 2) {
        score += 75; // Swap our big hand for a low-card opponent's hand!
      } else if (remainingCount <= minOppCards) {
        score -= 85; // Never hand away a smaller hand
      }
    } else if (card.value === '0') {
      const incomingCount = ctx.direction === -1 ? nextCount : prevCount;
      if (incomingCount + 2 <= remainingCount) {
        score += 55;
      } else if (incomingCount > remainingCount) {
        score -= 60;
      }
    }
  }

  // Tie-break slightly by card point value so higher-point cards shed earlier when otherwise equal
  if (card.color !== 'wild') {
    score += getCardPoints(card) * 0.25;
  }

  return score;
}

export function decideAiMove(ctx: AiDecisionContext): AiMoveDecision {
  const playable = ctx.hand.filter((card) =>
    isCardPlayable({
      card,
      topCard: ctx.topCard,
      activeColor: ctx.activeColor,
      pendingDrawCount: ctx.pendingDrawCount,
      rules: ctx.rules,
    })
  );

  if (playable.length === 0) {
    return { action: 'draw' };
  }

  if (ctx.difficulty === 'easy') {
    const card = playable[Math.floor(Math.random() * playable.length)];
    return {
      action: 'play',
      cardId: card.id,
      chosenColor:
        card.color === 'wild' ? CARD_COLORS[Math.floor(Math.random() * CARD_COLORS.length)] : undefined,
    };
  }

  let bestCard = playable[0];
  let bestScore = -Infinity;

  for (const card of playable) {
    let score = scorePlayableCard(card, ctx);
    if (ctx.difficulty === 'medium') {
      score += Math.random() * 14 - 7;
    } else if (ctx.difficulty === 'hard') {
      score += Math.random() * 4 - 2;
    }

    if (score > bestScore) {
      bestScore = score;
      bestCard = card;
    }
  }

  return {
    action: 'play',
    cardId: bestCard.id,
    chosenColor:
      bestCard.color === 'wild'
        ? pickBestWildColor(ctx.hand, bestCard.id, ctx.difficulty, ctx.discardHistory)
        : undefined,
    score: bestScore,
  };
}

export function decideAiDrawnCardPlay(params: {
  difficulty: BotDifficulty;
  hand: Card[];
  drawnCard: Card;
  rules: HouseRules;
  allOpponentCardCounts: number[];
  discardHistory?: Card[];
}): { play: boolean; chosenColor?: CardColor } {
  const { difficulty, hand, drawnCard, rules, allOpponentCardCounts, discardHistory } = params;

  if (difficulty === 'easy') {
    return {
      play: Math.random() < 0.78,
      chosenColor:
        drawnCard.color === 'wild'
          ? CARD_COLORS[Math.floor(Math.random() * CARD_COLORS.length)]
          : undefined,
    };
  }

  // In Seven-O, avoid playing a drawn 7 if we'd give away a tiny hand
  if (!rules.classicMode && rules.sevenO && drawnCard.value === '7' && hand.length > 1) {
    const minOpp = allOpponentCardCounts.length > 0 ? Math.min(...allOpponentCardCounts) : 7;
    if (hand.length - 1 < minOpp) {
      return { play: false };
    }
  }

  return {
    play: true,
    chosenColor:
      drawnCard.color === 'wild'
        ? pickBestWildColor(hand, drawnCard.id, difficulty, discardHistory)
        : undefined,
  };
}

export function decideAiWd4Challenge(difficulty: BotDifficulty, offenderCardCount: number): boolean {
  if (difficulty === 'easy') return Math.random() < 0.2;
  if (difficulty === 'medium') return Math.random() < 0.35;
  if (difficulty === 'hard') return offenderCardCount <= 3 ? Math.random() < 0.5 : Math.random() < 0.3;
  // Expert: challenges more often when offender held lots of cards (higher chance of illegal bluff)
  return offenderCardCount >= 5 ? Math.random() < 0.62 : Math.random() < 0.22;
}

export function decideAiSevenSwapTarget(
  players: readonly { id: string; cardCount: number }[],
  actorId: string
): string {
  const opponents = players.filter((p) => p.id !== actorId);
  opponents.sort((a, b) => a.cardCount - b.cardCount);
  return opponents[0]?.id ?? actorId;
}
