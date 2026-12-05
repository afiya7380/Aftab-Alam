import type { Card, CardColor, CardValue, NumberValue, ActionValue } from './types.ts';

export const CARD_COLORS: readonly CardColor[] = ['red', 'blue', 'green', 'yellow'];
const NUMBERS_1_TO_9: readonly NumberValue[] = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
const ACTION_VALUES: readonly ActionValue[] = ['skip', 'reverse', 'draw2'];

/**
 * Generates the exact 108-card classic deck:
 * - Four colors (red, blue, green, yellow)
 * - One 0 per color (4)
 * - Two 1-9 per color (72)
 * - Two Skip per color (8)
 * - Two Reverse per color (8)
 * - Two Draw Two (+2) per color (8)
 * - Four Wild cards (4)
 * - Four Wild Draw Four (+4) cards (4)
 * Total: 108 cards.
 */
export function createStandardDeck(): Card[] {
  const deck: Card[] = [];
  let seq = 1;

  for (const color of CARD_COLORS) {
    deck.push({
      id: `c_${seq++}_${color}_0`,
      color,
      value: '0',
    });

    for (const num of NUMBERS_1_TO_9) {
      deck.push({ id: `c_${seq++}_${color}_${num}_a`, color, value: num });
      deck.push({ id: `c_${seq++}_${color}_${num}_b`, color, value: num });
    }

    for (const action of ACTION_VALUES) {
      deck.push({ id: `c_${seq++}_${color}_${action}_a`, color, value: action });
      deck.push({ id: `c_${seq++}_${color}_${action}_b`, color, value: action });
    }
  }

  for (let i = 0; i < 4; i++) {
    deck.push({ id: `c_${seq++}_wild_${i}`, color: 'wild', value: 'wild' });
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ id: `c_${seq++}_wild4_${i}`, color: 'wild', value: 'wild4' });
  }

  return deck;
}

export function shuffleDeck<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getCardPoints(card: Card): number {
  if (card.value === 'wild' || card.value === 'wild4') return 50;
  if (card.value === 'skip' || card.value === 'reverse' || card.value === 'draw2') return 20;
  return parseInt(card.value, 10) || 0;
}

export function getCardDisplayName(card: Card): string {
  const colorLabel =
    card.color === 'wild' ? '' : card.color.charAt(0).toUpperCase() + card.color.slice(1) + ' ';
  const valueMap: Record<CardValue, string> = {
    '0': '0',
    '1': '1',
    '2': '2',
    '3': '3',
    '4': '4',
    '5': '5',
    '6': '6',
    '7': '7',
    '8': '8',
    '9': '9',
    skip: 'Skip',
    reverse: 'Reverse',
    draw2: 'Draw +2',
    wild: 'Wild',
    wild4: 'Wild +4',
  };
  return `${colorLabel}${valueMap[card.value]}`;
}
