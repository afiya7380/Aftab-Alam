import type { Card, CardColor, HouseRules, RankTier } from './types.ts';

export function normalizeRules(rules: Partial<HouseRules> | undefined): HouseRules {
  if (!rules || rules.classicMode !== false) {
    return {
      classicMode: true,
      stackDraw2: false,
      stackWild4: false,
      drawUntilPlayable: false,
      jumpIn: false,
      sevenO: false,
      forcePlay: false,
      startingHandSize: rules?.startingHandSize ?? 7,
      turnTimerSeconds: rules?.turnTimerSeconds ?? 30,
    };
  }
  return {
    classicMode: false,
    stackDraw2: Boolean(rules.stackDraw2),
    stackWild4: Boolean(rules.stackWild4),
    drawUntilPlayable: Boolean(rules.drawUntilPlayable),
    jumpIn: Boolean(rules.jumpIn),
    sevenO: Boolean(rules.sevenO),
    forcePlay: Boolean(rules.forcePlay),
    startingHandSize: rules.startingHandSize === 5 || rules.startingHandSize === 9 ? rules.startingHandSize : 7,
    turnTimerSeconds:
      rules.turnTimerSeconds === 0 ||
      rules.turnTimerSeconds === 15 ||
      rules.turnTimerSeconds === 30 ||
      rules.turnTimerSeconds === 45 ||
      rules.turnTimerSeconds === 60
        ? rules.turnTimerSeconds
        : 30,
  };
}

/**
 * Checks whether a card can legally be played on the current turn.
 */
export function isCardPlayable(params: {
  card: Card;
  topCard: Card | null;
  activeColor: CardColor;
  pendingDrawCount: number;
  rules: HouseRules;
}): boolean {
  const { card, topCard, activeColor, pendingDrawCount, rules } = params;
  if (!topCard) return true;

  // When a draw penalty stack is pending (optional house rules only)
  if (pendingDrawCount > 0) {
    if (rules.classicMode) return false;
    if (topCard.value === 'draw2') {
      if (rules.stackDraw2 && card.value === 'draw2') return true;
      if (rules.stackWild4 && card.value === 'wild4') return true;
      return false;
    }
    if (topCard.value === 'wild4') {
      if (rules.stackWild4 && card.value === 'wild4') return true;
      return false;
    }
    return false;
  }

  // Wild and Wild Draw Four are always playable on an eligible turn
  // (Official +4 legality check only triggers if challenged; players may bluff!)
  if (card.color === 'wild') return true;

  if (card.color === activeColor) return true;
  if (card.value === topCard.value) return true;

  return false;
}

/**
 * Checks if a card qualifies for an out-of-turn Jump-In (exact same color & value).
 */
export function isJumpInEligible(card: Card, topCard: Card | null): boolean {
  if (!topCard) return false;
  if (card.color === 'wild' || topCard.color === 'wild') return false;
  return card.color === topCard.color && card.value === topCard.value;
}

/**
 * Checks if the player who played Wild Draw Four illegally held a card matching the previous active color.
 */
export function didPlayerHaveMatchingColor(hand: readonly Card[], previousColor: CardColor): boolean {
  return hand.some((c) => c.color === previousColor);
}

export function getNextPlayerIndex(
  currentIndex: number,
  direction: 1 | -1,
  playerCount: number,
  steps = 1
): number {
  if (playerCount <= 0) return 0;
  return (((currentIndex + direction * steps) % playerCount) + playerCount) % playerCount;
}

export function getRankTier(rating: number): RankTier {
  if (rating >= 2200) return 'Master';
  if (rating >= 1850) return 'Diamond';
  if (rating >= 1550) return 'Platinum';
  if (rating >= 1300) return 'Gold';
  if (rating >= 1100) return 'Silver';
  return 'Bronze';
}

export function getXpForLevel(level: number): number {
  return 150 + (level - 1) * 75;
}
