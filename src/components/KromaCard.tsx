import { useId, type DragEvent } from 'react';
import { motion } from 'motion/react';
import type { AnyCardColor, Card, CardColor } from '../shared/types.ts';

interface KromaCardProps {
  card: Card;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  playable?: boolean;
  dimmed?: boolean;
  selected?: boolean;
  draggable?: boolean;
  onClick?: () => void;
  onDragStart?: (e: DragEvent<HTMLButtonElement>) => void;
  activeColorOverride?: CardColor;
  reducedMotion?: boolean;
}

const COLOR_STYLES: Record<
  AnyCardColor,
  {
    bg: string;
    flatBg: string;
    cardHex: string;
    cardDarkHex: string;
    border: string;
    label: string;
  }
> = {
  red: {
    bg: 'from-[#EF233C] via-[#D90429] to-[#9B071F]',
    flatBg: 'bg-[#D90429]',
    cardHex: '#E11D48',
    cardDarkHex: '#9F1239',
    border: 'border-rose-200/35',
    label: 'Red',
  },
  blue: {
    bg: 'from-[#2589FF] via-[#0B5ED7] to-[#083B8A]',
    flatBg: 'bg-[#0B5ED7]',
    cardHex: '#2563EB',
    cardDarkHex: '#1D4ED8',
    border: 'border-sky-200/35',
    label: 'Blue',
  },
  green: {
    bg: 'from-[#20B866] via-[#128A48] to-[#0A592E]',
    flatBg: 'bg-[#128A48]',
    cardHex: '#16A34A',
    cardDarkHex: '#15803D',
    border: 'border-emerald-200/35',
    label: 'Green',
  },
  yellow: {
    bg: 'from-[#FFCC1A] via-[#F2A900] to-[#C67B00]',
    flatBg: 'bg-[#F2A900]',
    cardHex: '#F59E0B',
    cardDarkHex: '#D97706',
    border: 'border-amber-100/45',
    label: 'Yellow',
  },
  wild: {
    bg: 'from-[#222733] via-[#11151E] to-[#05070B]',
    flatBg: 'bg-[#11151E]',
    cardHex: '#1E293B',
    cardDarkHex: '#0F172A',
    border: 'border-white/20',
    label: 'Wild',
  },
};

const SIZE_CLASSES = {
  xs: 'w-11 h-16 rounded-[9px] p-[3px] shrink-0',
  sm: 'w-14 h-20 rounded-[11px] p-[3.5px] shrink-0',
  md: 'w-[76px] h-[112px] sm:w-[88px] sm:h-[130px] rounded-[13px] p-[4px] sm:p-[5px] shrink-0',
  lg: 'w-[84px] h-[124px] sm:w-[108px] sm:h-[158px] rounded-[15px] sm:rounded-[17px] p-[5px] sm:p-[6px] shrink-0',
};

function getCornerLabel(card: Card): string {
  if (card.value === 'draw2') return '+2';
  if (card.value === 'wild4') return '+4';
  if (card.value === 'wild') return 'W';
  if (card.value === 'skip') return '⊘';
  if (card.value === 'reverse') return '⇄';
  return card.value;
}

function SkipSymbol({ size }: { size: 'xs' | 'sm' | 'md' | 'lg' }) {
  const cls =
    size === 'xs'
      ? 'w-5 h-5'
      : size === 'sm'
        ? 'w-6 h-6'
        : size === 'lg'
          ? 'w-12 h-12 sm:w-14 sm:h-14'
          : 'w-10 h-10 sm:w-11 sm:h-11';
  return (
    <svg viewBox="0 0 64 64" className={`${cls} drop-shadow-[0_3px_4px_rgba(0,0,0,0.45)]`} aria-hidden="true">
      <circle cx="32" cy="32" r="22" fill="none" stroke="rgba(0,0,0,0.38)" strokeWidth="10" transform="translate(1.5,2.5)" />
      <line x1="16" y1="48" x2="48" y2="16" stroke="rgba(0,0,0,0.38)" strokeWidth="10" strokeLinecap="round" transform="translate(1.5,2.5)" />
      <circle cx="32" cy="32" r="22" fill="none" stroke="#FFFFFF" strokeWidth="8.5" />
      <line x1="16" y1="48" x2="48" y2="16" stroke="#FFFFFF" strokeWidth="8.5" strokeLinecap="round" />
    </svg>
  );
}

function ReverseSymbol({ size }: { size: 'xs' | 'sm' | 'md' | 'lg' }) {
  const cls =
    size === 'xs'
      ? 'w-5 h-5'
      : size === 'sm'
        ? 'w-6 h-6'
        : size === 'lg'
          ? 'w-12 h-12 sm:w-14 sm:h-14'
          : 'w-10 h-10 sm:w-11 sm:h-11';
  return (
    <svg viewBox="0 0 64 64" className={`${cls} drop-shadow-[0_3px_4px_rgba(0,0,0,0.45)]`} aria-hidden="true">
      {/* Shadow pass */}
      <g transform="translate(1.5,2.5)" fill="rgba(0,0,0,0.4)">
        <path d="M18 30 L34 14 L34 22 C43 22 49 26 52 34 C46 30 40 30 34 30 L34 38 Z" />
        <path d="M46 34 L30 50 L30 42 C21 42 15 38 12 30 C18 34 24 34 30 34 L30 26 Z" />
      </g>
      {/* Crisp white arrows */}
      <g fill="#FFFFFF">
        <path d="M18 30 L34 14 L34 22 C43 22 49 26 52 34 C46 30 40 30 34 30 L34 38 Z" />
        <path d="M46 34 L30 50 L30 42 C21 42 15 38 12 30 C18 34 24 34 30 34 L30 26 Z" />
      </g>
    </svg>
  );
}

function DrawTwoSymbol({
  size,
  fillHex,
}: {
  size: 'xs' | 'sm' | 'md' | 'lg';
  fillHex: string;
}) {
  const cls =
    size === 'xs'
      ? 'w-5 h-6'
      : size === 'sm'
        ? 'w-7 h-8'
        : size === 'lg'
          ? 'w-12 h-14 sm:w-14 sm:h-16'
          : 'w-10 h-12 sm:w-12 sm:h-14';
  return (
    <svg viewBox="0 0 64 72" className={`${cls} drop-shadow-[0_3px_5px_rgba(0,0,0,0.5)]`} aria-hidden="true">
      {/* Back mini-card */}
      <g transform="translate(12,24) rotate(-8)">
        <rect x="0" y="0" width="26" height="36" rx="4.5" fill="#FFFFFF" />
        <rect x="2.8" y="2.8" width="20.4" height="30.4" rx="2.5" fill={fillHex} />
      </g>
      {/* Front overlapping mini-card */}
      <g transform="translate(26,10) rotate(8)">
        <rect x="0" y="0" width="26" height="36" rx="4.5" fill="#FFFFFF" stroke="rgba(0,0,0,0.22)" strokeWidth="1" />
        <rect x="2.8" y="2.8" width="20.4" height="30.4" rx="2.5" fill={fillHex} />
      </g>
    </svg>
  );
}

function WildOvalSymbol({ size }: { size: 'xs' | 'sm' | 'md' | 'lg' }) {
  const clipId = useId();
  const cls =
    size === 'xs'
      ? 'w-7 h-10'
      : size === 'sm'
        ? 'w-9 h-13'
        : size === 'lg'
          ? 'w-14 h-20 sm:w-[74px] sm:h-[106px]'
          : 'w-12 h-18 sm:w-14 sm:h-20';
  return (
    <svg viewBox="0 0 80 112" className={`${cls} drop-shadow-[0_3px_6px_rgba(0,0,0,0.5)]`} aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <ellipse cx="40" cy="56" rx="31" ry="46" transform="rotate(18 40 56)" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="40" height="56" fill="#E11D48" />
        <rect x="40" y="0" width="40" height="56" fill="#0B5ED7" />
        <rect x="0" y="56" width="40" height="56" fill="#F2A900" />
        <rect x="40" y="56" width="40" height="56" fill="#128A48" />
      </g>
      <ellipse
        cx="40"
        cy="56"
        rx="31"
        ry="46"
        transform="rotate(18 40 56)"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="4.5"
      />
    </svg>
  );
}

function WildDrawFourSymbol({ size }: { size: 'xs' | 'sm' | 'md' | 'lg' }) {
  const cls =
    size === 'xs'
      ? 'w-7 h-9'
      : size === 'sm'
        ? 'w-9 h-11'
        : size === 'lg'
          ? 'w-14 h-18 sm:w-[74px] sm:h-[92px]'
          : 'w-12 h-15 sm:w-14 sm:h-17';
  const miniCards = [
    { x: 9, y: 26, rot: -10, color: '#E11D48' },
    { x: 18, y: 15, rot: -3, color: '#0B5ED7' },
    { x: 28, y: 24, rot: 5, color: '#F2A900' },
    { x: 37, y: 13, rot: 13, color: '#128A48' },
  ];
  return (
    <svg viewBox="0 0 72 80" className={`${cls} drop-shadow-[0_3px_5px_rgba(0,0,0,0.65)]`} aria-hidden="true">
      {miniCards.map((mc, idx) => (
        <g key={idx} transform={`translate(${mc.x},${mc.y}) rotate(${mc.rot})`}>
          <rect
            x="0"
            y="0"
            width="22"
            height="32"
            rx="4"
            fill="#FFFFFF"
            stroke="rgba(0,0,0,0.3)"
            strokeWidth="1"
          />
          <rect x="2.4" y="2.4" width="17.2" height="27.2" rx="2" fill={mc.color} />
        </g>
      ))}
    </svg>
  );
}

export function KromaCard({
  card,
  size = 'md',
  playable = false,
  dimmed = false,
  selected = false,
  draggable = false,
  onClick,
  onDragStart,
  activeColorOverride,
  reducedMotion = false,
}: KromaCardProps) {
  const palette = COLOR_STYLES[card.color];
  const corner = getCornerLabel(card);
  const needsUnderline = card.value === '6' || card.value === '9';

  const centerSymbol = () => {
    if (card.value === 'skip') {
      return <SkipSymbol size={size} />;
    }
    if (card.value === 'reverse') {
      return <ReverseSymbol size={size} />;
    }
    if (card.value === 'draw2') {
      return <DrawTwoSymbol size={size} fillHex={palette.cardHex} />;
    }
    if (card.value === 'wild') {
      return <WildOvalSymbol size={size} />;
    }
    if (card.value === 'wild4') {
      return <WildDrawFourSymbol size={size} />;
    }
    return (
      <span
        className={`font-display font-black -skew-x-6 text-white leading-none [text-shadow:2px_3px_0_rgba(0,0,0,0.45),0_0_1px_rgba(0,0,0,0.6)] ${
          size === 'xs'
            ? 'text-xl'
            : size === 'sm'
              ? 'text-2xl'
              : size === 'lg'
                ? 'text-4xl sm:text-[54px]'
                : 'text-3xl sm:text-[44px]'
        } ${needsUnderline ? 'underline decoration-[3px] underline-offset-4' : ''}`}
      >
        {card.value}
      </span>
    );
  };

  const activeHaloColor =
    card.color === 'wild' && activeColorOverride
      ? activeColorOverride === 'red'
        ? 'ring-2 ring-rose-400 shadow-[0_0_22px_rgba(244,63,94,0.45)]'
        : activeColorOverride === 'blue'
          ? 'ring-2 ring-blue-400 shadow-[0_0_22px_rgba(59,130,246,0.45)]'
          : activeColorOverride === 'green'
            ? 'ring-2 ring-emerald-400 shadow-[0_0_22px_rgba(16,185,129,0.45)]'
            : 'ring-2 ring-amber-400 shadow-[0_0_22px_rgba(251,191,36,0.45)]'
      : '';

  return (
    <motion.button
      type="button"
      onClick={onClick}
      draggable={draggable}
      onDragStart={onDragStart as unknown as undefined}
      whileHover={
        reducedMotion || !playable
          ? undefined
          : { y: selected ? -18 : -10, scale: 1.04, transition: { duration: 0.14 } }
      }
      whileTap={reducedMotion || !onClick ? undefined : { scale: 0.96 }}
      animate={{
        y: selected ? -16 : 0,
      }}
      transition={{ duration: reducedMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`${palette.label} ${card.value}`}
      className={`relative select-none touch-manipulation text-left bg-[#FAFAFA] ring-1 ring-black/20 shadow-[0_6px_16px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.9)] transition-opacity ${SIZE_CLASSES[size]} ${
        playable
          ? 'cursor-pointer ring-2 ring-white shadow-[0_0_20px_rgba(255,255,255,0.28)]'
          : onClick
            ? 'cursor-default'
            : ''
      } ${dimmed ? 'opacity-50 saturate-75' : 'opacity-100'} ${
        selected ? 'ring-2 ring-amber-300 shadow-[0_14px_30px_rgba(251,191,36,0.42)] z-20' : ''
      } ${activeHaloColor}`}
    >
      <div
        className={`w-full h-full rounded-[9px] sm:rounded-[11px] bg-gradient-to-br ${palette.bg} border ${palette.border} relative overflow-hidden flex items-center justify-center`}
      >
        {/* Subtle top glossy cardstock sheen */}
        <div
          className="absolute -top-6 -left-6 w-[140%] h-[58%] bg-gradient-to-b from-white/22 via-white/8 to-transparent -rotate-12 pointer-events-none"
        />

        {/* Classic tilted elliptical UNO center ring */}
        <svg
          viewBox="0 0 100 144"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <ellipse
            cx="50"
            cy="72"
            rx="34"
            ry="52"
            transform="rotate(20 50 72)"
            fill={card.color === 'wild' ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.14)'}
            stroke="rgba(255,255,255,0.88)"
            strokeWidth={card.color === 'wild' ? '3.5' : '4'}
          />
        </svg>

        {/* Top-left corner pip */}
        <span
          className={`absolute top-1 left-1.5 font-display font-black -skew-x-6 text-white leading-none [text-shadow:1px_1.5px_0_rgba(0,0,0,0.48)] ${
            size === 'xs'
              ? 'text-[9px]'
              : size === 'sm'
                ? 'text-[11px]'
                : size === 'lg'
                  ? 'text-sm sm:text-base'
                  : 'text-xs sm:text-sm'
          } ${needsUnderline ? 'underline' : ''}`}
        >
          {corner}
        </span>

        {/* Center emblem */}
        <div className="relative z-10 flex items-center justify-center">{centerSymbol()}</div>

        {/* Bottom-right corner pip */}
        <span
          className={`absolute bottom-1 right-1.5 font-display font-black -skew-x-6 text-white leading-none rotate-180 [text-shadow:1px_1.5px_0_rgba(0,0,0,0.48)] ${
            size === 'xs'
              ? 'text-[9px]'
              : size === 'sm'
                ? 'text-[11px]'
                : size === 'lg'
                  ? 'text-sm sm:text-base'
                  : 'text-xs sm:text-sm'
          } ${needsUnderline ? 'underline' : ''}`}
        >
          {corner}
        </span>
      </div>
    </motion.button>
  );
}

export function KromaCardBack({
  cardBack = 'classic_obsidian',
  size = 'sm',
  onClick,
  label,
}: {
  cardBack?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  onClick?: () => void;
  label?: string;
}) {
  const styles: Record<string, { face: string; oval: string; text: string }> = {
    classic_obsidian: {
      face: 'from-[#181B24] via-[#0B0D13] to-[#040507] border-white/15',
      oval: '#D90429',
      text: 'text-[#FFD166]',
    },
    royal_crimson: {
      face: 'from-rose-700 via-rose-900 to-slate-950 border-rose-200/35',
      oval: '#0F172A',
      text: 'text-rose-200',
    },
    cobalt_circuit: {
      face: 'from-blue-700 via-indigo-950 to-slate-950 border-blue-200/35',
      oval: '#0B5ED7',
      text: 'text-amber-200',
    },
    emerald_guild: {
      face: 'from-emerald-700 via-emerald-950 to-slate-950 border-emerald-200/35',
      oval: '#059669',
      text: 'text-amber-200',
    },
  };

  const palette = styles[cardBack] ?? styles.classic_obsidian;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={`touch-manipulation bg-[#FAFAFA] ring-1 ring-black/25 shadow-[0_6px_16px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.9)] ${SIZE_CLASSES[size]} ${
        onClick ? 'cursor-pointer hover:-translate-y-1 transition-transform' : 'cursor-default'
      }`}
      aria-label={label ?? 'Draw card pile'}
    >
      <div
        className={`w-full h-full rounded-[9px] sm:rounded-[11px] bg-gradient-to-br ${palette.face} border relative flex items-center justify-center overflow-hidden`}
      >
        {/* Subtle gloss highlight */}
        <div className="absolute -top-6 -left-6 w-[140%] h-[55%] bg-gradient-to-b from-white/15 to-transparent -rotate-12 pointer-events-none" />

        {/* Classic tilted crimson/themed center oval */}
        <svg viewBox="0 0 100 144" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
          <ellipse
            cx="50"
            cy="72"
            rx="34"
            ry="52"
            transform="rotate(20 50 72)"
            fill={palette.oval}
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="3.5"
          />
        </svg>

        <span
          className={`relative z-10 -rotate-12 -skew-x-6 font-display font-black tracking-tight [text-shadow:2px_2px_0_rgba(0,0,0,0.75)] ${palette.text} ${
            size === 'xs'
              ? 'text-[9px]'
              : size === 'sm'
                ? 'text-xs'
                : size === 'lg'
                  ? 'text-lg sm:text-2xl'
                  : 'text-base sm:text-lg'
          }`}
        >
          UNO
        </span>
      </div>
    </button>
  );
}
