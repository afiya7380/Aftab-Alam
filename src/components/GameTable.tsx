import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import confetti from 'canvas-confetti';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  Clock,
  Copy,
  Eye,
  Flag,
  Megaphone,
  MessageSquare,
  RotateCcw,
  RotateCw,
  Send,
  Settings,
  ShieldAlert,
  Smile,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ACHIEVEMENTS_CATALOG, EMOTES_LIST, QUICK_CHAT_MESSAGES } from '../shared/catalog.ts';
import { getCardDisplayName } from '../shared/deck.ts';
import { isCardPlayable, isJumpInEligible } from '../shared/rules.ts';
import type {
  Card,
  CardColor,
  ChatMessage,
  ClientGameState,
  EmoteEvent,
  GameSettings,
  PublicPlayer,
} from '../shared/types.ts';
import { soundEngine } from '../utils/sound.ts';
import { AvatarBadge } from './AvatarBadge.tsx';
import { KromaCard, KromaCardBack } from './KromaCard.tsx';

interface GameTableProps {
  state: ClientGameState;
  currentUserId: string;
  tableTheme: string;
  cardBack: string;
  settings: GameSettings;
  chatMessages: ChatMessage[];
  activeEmotes: EmoteEvent[];
  localPrivacyCurtain?: boolean;
  onRevealLocalHand?: () => void;
  onPlayCard: (cardId: string, chosenColor?: CardColor) => void;
  onDrawCard: () => void;
  onKeepDrawnCard: () => void;
  onChallengeWd4: (challenge: boolean) => void;
  onSevenSwap: (targetId: string) => void;
  onCallUno: () => void;
  onCatchUno: (targetId: string) => void;
  onSendChat: (text: string, isQuickChat: boolean) => void;
  onSendEmote: (emoteId: string) => void;
  onRematch: () => void;
  onLeave: () => void;
  onToggleSound: () => void;
  onToggleVoice?: () => void;
  onToggleAutoPlay?: () => void;
  onOpenSettings: () => void;
  onReportPlayer: (targetId: string, reason: string) => void;
}

interface FlyingThrowItem {
  id: string;
  card: Card;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  fromRotate: number;
  toRotate: number;
  startScale: number;
  activeColor?: CardColor;
}

interface FlyingDrawItem {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  delay: number;
  rotate: number;
}

interface TableCallout {
  id: string;
  text: string;
  tone: 'amber' | 'rose' | 'emerald' | 'sky';
}

function getCardTiltFromId(cardId: string): number {
  let hash = 0;
  for (let i = 0; i < cardId.length; i++) {
    hash = (hash * 31 + cardId.charCodeAt(i)) | 0;
  }
  return ((Math.abs(hash) % 11) - 5) * 0.9;
}

const COLOR_BADGE_MAP: Record<CardColor, { bg: string; border: string; text: string; name: string }> = {
  red: { bg: 'bg-[#E11D48]', border: 'border-rose-300/60', text: 'text-rose-200', name: 'RED' },
  blue: { bg: 'bg-[#2563EB]', border: 'border-blue-300/60', text: 'text-blue-200', name: 'BLUE' },
  green: { bg: 'bg-[#059669]', border: 'border-emerald-300/60', text: 'text-emerald-200', name: 'GREEN' },
  yellow: { bg: 'bg-[#D97706]', border: 'border-amber-200/70', text: 'text-amber-200', name: 'YELLOW' },
};

export function GameTable({
  state,
  currentUserId,
  tableTheme,
  cardBack,
  settings,
  chatMessages,
  activeEmotes,
  localPrivacyCurtain = false,
  onRevealLocalHand,
  onPlayCard,
  onDrawCard,
  onKeepDrawnCard,
  onChallengeWd4,
  onSevenSwap,
  onCallUno,
  onCatchUno,
  onSendChat,
  onSendEmote,
  onRematch,
  onLeave,
  onToggleSound,
  onToggleVoice,
  onToggleAutoPlay,
  onOpenSettings,
  onReportPlayer,
}: GameTableProps) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [wildPendingCard, setWildPendingCard] = useState<Card | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [emoteMenuOpen, setEmoteMenuOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [mutedIds, setMutedIds] = useState<Set<string>>(new Set());
  const [reportTarget, setReportTarget] = useState<PublicPlayer | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [dragOverDiscard, setDragOverDiscard] = useState(false);
  const [flyingThrows, setFlyingThrows] = useState<FlyingThrowItem[]>([]);
  const [flyingDraws, setFlyingDraws] = useState<FlyingDrawItem[]>([]);
  const [discardImpactKey, setDiscardImpactKey] = useState<string | null>(null);
  const [drawPulseKey, setDrawPulseKey] = useState<string | null>(null);
  const [recentlyDrawnIds, setRecentlyDrawnIds] = useState<Set<string>>(new Set());
  const [tableCallout, setTableCallout] = useState<TableCallout | null>(null);

  const lastEventIdRef = useRef<string | null>(null);
  const prevStatusRef = useRef(state.status);
  const prevTurnActorRef = useRef<string | undefined>(undefined);
  const prevHandTrackRef = useRef<{ playerId?: string; ids: Set<string> }>({
    playerId: undefined,
    ids: new Set(),
  });
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const discardSlotRef = useRef<HTMLDivElement | null>(null);
  const drawSlotRef = useRef<HTMLDivElement | null>(null);
  const handRailRef = useRef<HTMLDivElement | null>(null);
  const opponentRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const cardNodeRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const pendingThrowOriginRef = useRef<{ cardId: string; x: number; y: number; rot: number } | null>(null);

  // Determine the viewer's player object (in local pass-and-play, follow active human player!)
  const activeTurnPlayer = state.players[state.currentTurnIndex];
  const me: PublicPlayer | undefined = useMemo(() => {
    if (state.mode === 'local') {
      const humanPlayers = state.players.filter((p) => !p.isBot);
      if (humanPlayers.length === 1) {
        return humanPlayers[0];
      }
      if (activeTurnPlayer?.isBot && humanPlayers.length > 0) {
        return humanPlayers[0];
      }
      return activeTurnPlayer;
    }
    return state.players.find((p) => p.id === currentUserId) ?? state.players[0];
  }, [state.mode, state.players, currentUserId, activeTurnPlayer]);

  const opponents = useMemo(() => {
    if (!me) return state.players;
    const myIdx = state.players.findIndex((p) => p.id === me.id);
    if (myIdx === -1) return state.players;
    const ordered: PublicPlayer[] = [];
    for (let i = 1; i < state.players.length; i++) {
      ordered.push(state.players[(myIdx + i) % state.players.length]);
    }
    return ordered;
  }, [state.players, me]);

  const isMyTurn = Boolean(me && activeTurnPlayer?.id === me.id && !state.isSpectator);
  const myHand = me?.hand ?? [];

  // Live turn countdown
  useEffect(() => {
    if (!state.turnDeadline || state.status !== 'playing') {
      setSecondsLeft(0);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((state.turnDeadline! - Date.now()) / 1000));
      setSecondsLeft(rem);
    };
    update();
    const timer = setInterval(update, 250);
    return () => clearInterval(timer);
  }, [state.turnDeadline, state.status]);

  // Sound cues, voice announcer, card throwing & draw flight animations on events
  useEffect(() => {
    const ev = state.lastEvent;
    if (!ev || ev.id === lastEventIdRef.current) return;
    lastEventIdRef.current = ev.id;

    switch (ev.type) {
      case 'card_played':
        soundEngine.cardPlay(ev.card?.color, ev.card?.value);
        break;
      case 'jump_in':
        soundEngine.jumpIn();
        break;
      case 'turn_skipped':
        soundEngine.cardPlay(ev.card?.color, ev.card?.value);
        soundEngine.skip();
        break;
      case 'direction_reversed':
        soundEngine.cardPlay(ev.card?.color, ev.card?.value);
        soundEngine.reverse();
        break;
      case 'draw_penalty':
        if (ev.card) soundEngine.cardPlay(ev.card.color, ev.card.value);
        soundEngine.drawPenalty(ev.count ?? 2);
        break;
      case 'wild_color':
        soundEngine.cardPlay(ev.card?.color ?? 'wild', ev.card?.value);
        soundEngine.wild(ev.card?.value === 'wild4');
        break;
      case 'seven_swap':
      case 'zero_rotate':
        soundEngine.cardPlay(ev.card?.color, ev.card?.value);
        soundEngine.reverse();
        break;
      case 'card_drawn':
        soundEngine.cardDraw(ev.count ?? 1);
        break;
      case 'uno_called':
        soundEngine.unoCall();
        break;
      case 'uno_caught':
        soundEngine.unoPenalty();
        break;
      case 'wd4_challenge_won':
        soundEngine.challengeSuccess();
        break;
      case 'wd4_challenge_lost':
        soundEngine.drawPenalty(6);
        break;
      case 'deck_reshuffled':
        soundEngine.shuffle();
        break;
    }

    soundEngine.announceEvent(ev, state.winnerId === me?.id);

    const allowMotion = !settings.reducedMotion && settings.animationIntensity !== 'minimal';
    const arenaEl = arenaRef.current;
    const discardEl = discardSlotRef.current;
    const drawEl = drawSlotRef.current;

    const getCenter = (el: HTMLElement | null | undefined) => {
      if (!arenaEl || !el) return null;
      const arenaRect = arenaEl.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      return {
        x: r.left + r.width / 2 - arenaRect.left,
        y: r.top + r.height / 2 - arenaRect.top,
      };
    };

    // Action Callout Banner
    let callout: Omit<TableCallout, 'id'> | null = null;
    if (ev.type === 'uno_called') callout = { text: 'UNO!', tone: 'amber' };
    else if (ev.type === 'uno_caught') callout = { text: 'CAUGHT! +2', tone: 'rose' };
    else if (ev.type === 'turn_skipped') callout = { text: 'SKIP!', tone: 'amber' };
    else if (ev.type === 'direction_reversed') callout = { text: 'REVERSE!', tone: 'sky' };
    else if (ev.type === 'jump_in') callout = { text: 'JUMP IN!', tone: 'emerald' };
    else if (ev.type === 'wd4_challenge_won') callout = { text: 'BLUFF CAUGHT!', tone: 'emerald' };
    else if (ev.type === 'wd4_challenge_lost') callout = { text: 'CHALLENGE FAILED +6', tone: 'rose' };
    else if (ev.type === 'wild_color' && ev.card?.value === 'wild4') {
      callout = { text: `WILD +4 · ${(ev.color ?? state.activeColor).toUpperCase()}`, tone: 'rose' };
    } else if (ev.type === 'draw_penalty' && (ev.card?.value === 'draw2' || ev.card?.value === 'wild4')) {
      callout = { text: `+${ev.count ?? 2}!`, tone: 'rose' };
    } else if (ev.type === 'zero_rotate') callout = { text: 'HANDS ROTATE!', tone: 'sky' };

    if (callout && allowMotion) {
      const calloutId = `co_${ev.id}`;
      setTableCallout({ id: calloutId, ...callout });
      setTimeout(() => {
        setTableCallout((prev) => (prev?.id === calloutId ? null : prev));
      }, 950);
    }

    // Spatial Card Throwing Animation (Actor -> Discard Pile)
    const thrownCard = ev.card ?? (ev.type === 'player_won' ? state.topCard ?? undefined : undefined);
    if (allowMotion && thrownCard && arenaEl && discardEl) {
      const to = getCenter(discardEl);
      if (to) {
        let from: { x: number; y: number } | null = null;
        let fromRotate = 0;
        let startScale = 0.78;

        const savedOrigin = pendingThrowOriginRef.current;
        if (savedOrigin && savedOrigin.cardId === thrownCard.id) {
          from = { x: savedOrigin.x, y: savedOrigin.y };
          fromRotate = savedOrigin.rot;
          startScale = 0.92;
          pendingThrowOriginRef.current = null;
        } else if (ev.actorId && ev.actorId === me?.id) {
          from = getCenter(handRailRef.current) ?? {
            x: to.x,
            y: arenaEl.clientHeight - 90,
          };
          fromRotate = -8;
          startScale = 0.92;
        } else if (ev.actorId) {
          const oppEl = opponentRefs.current.get(ev.actorId);
          from = getCenter(oppEl) ?? { x: arenaEl.clientWidth / 2, y: 72 };
          fromRotate = from.x < to.x ? -22 : 22;
          startScale = 0.62;
        }

        if (from) {
          const throwId = `thr_${ev.id}`;
          const toRotate = getCardTiltFromId(thrownCard.id);
          const item: FlyingThrowItem = {
            id: throwId,
            card: thrownCard,
            fromX: from.x,
            fromY: from.y,
            toX: to.x,
            toY: to.y,
            fromRotate,
            toRotate,
            startScale,
            activeColor: ev.color ?? (thrownCard.color !== 'wild' ? thrownCard.color : state.activeColor),
          };
          setFlyingThrows((prev) => [...prev.slice(-3), item]);
          setTimeout(() => {
            setDiscardImpactKey(throwId);
          }, 170);
          setTimeout(() => {
            setFlyingThrows((prev) => prev.filter((t) => t.id !== throwId));
          }, 290);
        }
      }
    }

    // Spatial Card Draw Flight Animation (Draw Pile -> Actor/Victim)
    const isDrawEvent =
      ev.type === 'card_drawn' ||
      ev.type === 'uno_caught' ||
      ev.type === 'wd4_challenge_won' ||
      ev.type === 'wd4_challenge_lost' ||
      (ev.type === 'draw_penalty' && (Boolean(ev.targetId) || !ev.card));

    if (allowMotion && isDrawEvent && arenaEl && drawEl) {
      setDrawPulseKey(ev.id);
      const from = getCenter(drawEl);
      const receiverId = ev.targetId ?? ev.actorId;
      if (from && receiverId) {
        const receiverIsMe = receiverId === me?.id;
        const newestCardEl =
          receiverIsMe && myHand.length > 0 ? cardNodeRefs.current.get(myHand[myHand.length - 1].id) : null;
        const to = receiverIsMe
          ? getCenter(newestCardEl) ??
            getCenter(handRailRef.current) ?? { x: arenaEl.clientWidth / 2, y: arenaEl.clientHeight - 88 }
          : getCenter(opponentRefs.current.get(receiverId)) ?? { x: arenaEl.clientWidth / 2, y: 74 };

        const flightCount = Math.min(4, Math.max(1, ev.count ?? 1));
        const newDraws: FlyingDrawItem[] = Array.from({ length: flightCount }).map((_, idx) => ({
          id: `drw_${ev.id}_${idx}`,
          fromX: from.x,
          fromY: from.y,
          toX: to.x + (idx - (flightCount - 1) / 2) * 16,
          toY: to.y,
          delay: idx * 0.06,
          rotate: (idx - (flightCount - 1) / 2) * 9,
        }));
        setFlyingDraws((prev) => [...prev.slice(-6), ...newDraws]);
        const ids = new Set(newDraws.map((d) => d.id));
        setTimeout(() => {
          setFlyingDraws((prev) => prev.filter((d) => !ids.has(d.id)));
        }, 420 + flightCount * 65);
      }
    }
  }, [state.lastEvent, state.activeColor, state.winnerId, me?.id, myHand, settings.reducedMotion, settings.animationIntensity]);

  // Animate newly drawn cards sliding/popping into the player's hand
  useEffect(() => {
    const currentIds = new Set(myHand.map((c) => c.id));
    const prev = prevHandTrackRef.current;

    if (prev.playerId === me?.id && prev.ids.size > 0) {
      const added = myHand.filter((c) => !prev.ids.has(c.id)).map((c) => c.id);
      if (added.length > 0 && added.length <= 6) {
        setRecentlyDrawnIds((curr) => {
          const next = new Set(curr);
          added.forEach((id) => next.add(id));
          return next;
        });
        const timer = setTimeout(() => {
          setRecentlyDrawnIds((curr) => {
            const next = new Set(curr);
            added.forEach((id) => next.delete(id));
            return next;
          });
        }, 700);
        prevHandTrackRef.current = { playerId: me?.id, ids: currentIds };
        return () => clearTimeout(timer);
      }
    }

    prevHandTrackRef.current = { playerId: me?.id, ids: currentIds };
  }, [myHand, me?.id]);

  // Subtle chime when turn arrives on local player
  useEffect(() => {
    const activeId = state.players[state.currentTurnIndex]?.id;
    if (
      state.status === 'playing' &&
      me?.id &&
      activeId === me.id &&
      prevTurnActorRef.current &&
      prevTurnActorRef.current !== me.id
    ) {
      const timer = setTimeout(() => {
        soundEngine.yourTurn();
      }, 190);
      prevTurnActorRef.current = activeId;
      return () => clearTimeout(timer);
    }
    prevTurnActorRef.current = activeId;
  }, [state.currentTurnIndex, state.turnNumber, state.status, state.players, me?.id]);

  // Victory / Defeat celebration
  useEffect(() => {
    if (prevStatusRef.current !== 'finished' && state.status === 'finished') {
      const iWon = state.winnerId === me?.id;
      if (iWon) {
        soundEngine.victory();
        if (!settings.reducedMotion) {
          confetti({ particleCount: 90, spread: 75, origin: { y: 0.58 } });
        }
      } else {
        soundEngine.defeat();
      }
    }
    prevStatusRef.current = state.status;
  }, [state.status, state.winnerId, me?.id, settings.reducedMotion]);

  // Clear selection when turn changes
  useEffect(() => {
    setSelectedCardId(null);
    setWildPendingCard(null);
  }, [state.currentTurnIndex, state.turnNumber]);

  const canPlayCard = (card: Card): boolean => {
    if (state.status !== 'playing' || state.isSpectator || !me) return false;
    if (state.pendingAction) {
      if (
        state.pendingAction.type === 'drawn_card_decision' &&
        state.pendingAction.playerId === me.id
      ) {
        return state.pendingAction.card?.id === card.id;
      }
      return false;
    }
    if (isMyTurn) {
      return isCardPlayable({
        card,
        topCard: state.topCard,
        activeColor: state.activeColor,
        pendingDrawCount: state.pendingDrawCount,
        rules: state.rules,
      });
    }
    // Check Jump-In house rule
    if (!state.rules.classicMode && state.rules.jumpIn && state.pendingDrawCount === 0) {
      return isJumpInEligible(card, state.topCard);
    }
    return false;
  };

  const captureCardThrowOrigin = (cardId: string) => {
    const arenaEl = arenaRef.current;
    const cardEl = cardNodeRefs.current.get(cardId);
    if (!arenaEl || !cardEl) return;
    const arenaRect = arenaEl.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    pendingThrowOriginRef.current = {
      cardId,
      x: cardRect.left + cardRect.width / 2 - arenaRect.left,
      y: cardRect.top + cardRect.height / 2 - arenaRect.top,
      rot: 0,
    };
  };

  const triggerPlayCard = (card: Card) => {
    if (!canPlayCard(card)) return;
    if (card.color === 'wild') {
      captureCardThrowOrigin(card.id);
      setWildPendingCard(card);
      soundEngine.cardSelect();
      return;
    }
    captureCardThrowOrigin(card.id);
    onPlayCard(card.id);
    setSelectedCardId(null);
  };

  const handleCardTap = (card: Card) => {
    if (!canPlayCard(card)) return;
    if (selectedCardId === card.id) {
      triggerPlayCard(card);
    } else {
      soundEngine.cardSelect();
      setSelectedCardId(card.id);
    }
  };

  const handleDragStart = (e: DragEvent<HTMLButtonElement>, card: Card) => {
    if (!canPlayCard(card)) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData('text/plain', card.id);
    setSelectedCardId(card.id);
  };

  const handleDropOnDiscard = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOverDiscard(false);
    const cardId = e.dataTransfer.getData('text/plain');
    const card = myHand.find((c) => c.id === cardId);
    if (card && canPlayCard(card)) {
      triggerPlayCard(card);
    }
  };

  const copyRoomCode = () => {
    navigator.clipboard?.writeText(state.roomCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const themeBg =
    tableTheme === 'midnight_slate'
      ? 'bg-[#0C121D]'
      : tableTheme === 'royal_mahogany'
        ? 'bg-[#220F15]'
        : 'bg-[#08241C]';

  const activeColorMeta = COLOR_BADGE_MAP[state.activeColor];
  const visibleChat = chatMessages.filter((m) => !mutedIds.has(m.senderId));
  const selectedCard = myHand.find((c) => c.id === selectedCardId) ?? null;

  const myUnoButtonEligible = Boolean(
    me && !state.isSpectator && myHand.length <= 2 && !me.declaredUno && state.status === 'playing'
  );

  const playableCount = useMemo(
    () => myHand.filter((c) => canPlayCard(c)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myHand, state.status, state.isSpectator, state.pendingAction, state.currentTurnIndex, state.topCard?.id, state.activeColor, state.pendingDrawCount, isMyTurn]
  );

  // Hand fan overlap math: keep generous touch width on mobile via horizontal scroll rail
  const cardOverlapMargin =
    myHand.length <= 5
      ? 'ml-1.5 sm:ml-2'
      : myHand.length <= 9
        ? '-ml-3 sm:-ml-2'
        : '-ml-4 sm:-ml-5';

  return (
    <div
      ref={arenaRef}
      className={`relative h-dvh w-full overflow-hidden flex flex-col select-none ${themeBg}`}
    >
      {/* Felt / surface texture */}
      {tableTheme === 'emerald_felt' && (
        <img
          src="/src/assets/images/kroma_table_felt_1796418133983.jpg"
          alt=""
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-30 pointer-events-none"
        />
      )}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(255,255,255,0.06),rgba(0,0,0,0.68))] pointer-events-none" />

      {/* Top HUD Bar */}
      <header className="relative z-20 flex items-center justify-between gap-2 px-2.5 sm:px-5 py-2 sm:py-2.5 bg-slate-950/75 border-b border-white/10 backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onLeave}
            className="flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>

          <div className="hidden sm:flex items-center gap-2 text-xs text-slate-300 truncate">
            <span className="font-display font-bold tracking-tight text-white">Duplicate UNO</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="capitalize">{state.mode === 'bots' ? 'vs Bots' : state.mode}</span>
            {!state.rules.classicMode && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-amber-300">House Rules</span>
              </>
            )}
          </div>

          {state.mode === 'private' && (
            <button
              type="button"
              onClick={copyRoomCode}
              className="flex items-center gap-1.5 px-2.5 py-2 sm:py-1 min-h-[40px] sm:min-h-0 rounded-md bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-mono-num text-amber-200 cursor-pointer whitespace-nowrap shrink-0"
              title="Copy room code"
            >
              <span>{state.roomCode}</span>
              {copiedCode ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            </button>
          )}
        </div>

        {/* Live Table Event Feed */}
        {state.lastEvent && (
          <div className="hidden md:flex items-center justify-center flex-1 max-w-md px-3">
            <p className="text-xs text-slate-200 truncate text-center font-medium">
              {state.lastEvent.message}
            </p>
          </div>
        )}

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {state.isSpectator && (
            <span className="flex items-center gap-1 text-xs text-sky-300 mr-1 whitespace-nowrap">
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Spectating</span>
            </span>
          )}
          <button
            type="button"
            onClick={onToggleSound}
            aria-label={settings.soundEnabled ? 'Mute sound' : 'Unmute sound'}
            title={settings.soundEnabled ? 'Sound Effects: ON' : 'Sound Effects: OFF'}
            className="p-2.5 sm:p-2 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
          >
            {settings.soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
          </button>
          {onToggleVoice && (
            <button
              type="button"
              onClick={onToggleVoice}
              aria-label={settings.voiceEnabled ? 'Disable voice announcer' : 'Enable voice announcer'}
              aria-pressed={settings.voiceEnabled}
              title={settings.voiceEnabled ? 'Voice Announcer: ON' : 'Voice Announcer: OFF'}
              className={`p-2.5 sm:p-2 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                settings.voiceEnabled
                  ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                  : 'bg-white/5 text-slate-500 hover:bg-white/10'
              }`}
            >
              <Megaphone className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setChatOpen((v) => !v)}
            aria-label="Toggle chat"
            className="relative p-2.5 sm:p-2 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Settings"
            className="p-2.5 sm:p-2 min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile event banner */}
      {state.lastEvent && (
        <div className="md:hidden relative z-10 px-3 py-1 bg-black/35 text-center border-b border-white/5 shrink-0">
          <p className="text-[11px] text-slate-200 truncate">{state.lastEvent.message}</p>
        </div>
      )}

      {/* Main Arena Grid */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col justify-between p-2 sm:p-4 overflow-hidden">
        {/* Opponents Row — single horizontal scroll strip on mobile so center table stays spacious */}
        <div className="w-full overflow-x-auto no-scrollbar pt-1 shrink-0">
          <div className="mx-auto w-max sm:w-full flex items-center justify-center gap-2 sm:gap-4 px-1">
          {opponents.map((opp) => {
            const isOppTurn = activeTurnPlayer?.id === opp.id && state.status === 'playing';
            const oppEmote = activeEmotes.find((e) => e.senderId === opp.id);
            const emoteSymbol = EMOTES_LIST.find((em) => em.id === oppEmote?.emoteId)?.symbol;

            return (
              <div
                key={opp.id}
                ref={(el) => {
                  if (el) opponentRefs.current.set(opp.id, el);
                  else opponentRefs.current.delete(opp.id);
                }}
                className={`relative shrink-0 flex items-center gap-2 sm:gap-2.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl border transition-all ${
                  isOppTurn
                    ? 'bg-slate-900/95 border-amber-400/70 shadow-[0_0_24px_rgba(251,191,36,0.2)]'
                    : 'bg-slate-950/70 border-white/10'
                }`}
              >
                <AvatarBadge
                  avatarId={opp.avatarId}
                  frameId={opp.avatarFrame}
                  username={opp.username}
                  size="sm"
                  showOnlineDot={!opp.isBot}
                  isOnline={opp.connected}
                />

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs sm:text-sm font-semibold text-white truncate max-w-[96px] sm:max-w-[140px]">
                      {opp.username}
                    </span>
                    {opp.declaredUno && opp.cardCount === 1 && (
                      <span className="text-[10px] font-display font-extrabold text-amber-300 tracking-wider">
                        UNO!
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400 font-mono-num">
                    <span>{opp.cardCount} {opp.cardCount === 1 ? 'card' : 'cards'}</span>
                    {isOppTurn && state.turnDeadline && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-300">{secondsLeft}s</span>
                      </>
                    )}
                  </div>
                </div>

                {/* Mini card fan visual */}
                <div className="hidden sm:flex items-center -space-x-2.5 pl-1">
                  {Array.from({ length: Math.min(4, opp.cardCount) }).map((_, idx) => (
                    <div
                      key={idx}
                      className="w-4 h-6 rounded-[3px] bg-slate-800 border border-amber-300/40 shadow"
                    />
                  ))}
                </div>

                {/* Catch UNO vulnerability button */}
                {opp.unoVulnerable && opp.cardCount === 1 && !state.isSpectator && (
                  <button
                    type="button"
                    onClick={() => onCatchUno(opp.id)}
                    className="ml-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold shadow-lg cursor-pointer whitespace-nowrap animate-bounce"
                  >
                    CATCH +2
                  </button>
                )}

                {/* Report player button for online rooms */}
                {!opp.isBot && state.mode !== 'local' && (
                  <button
                    type="button"
                    onClick={() => setReportTarget(opp)}
                    title="Report player"
                    className="p-1 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer"
                  >
                    <Flag className="w-3 h-3" />
                  </button>
                )}

                {/* Floating Emote Bubble */}
                <AnimatePresence>
                  {oppEmote && (
                    <motion.div
                      key={oppEmote.id}
                      initial={{ opacity: 0, y: 8, scale: 0.8 }}
                      animate={{ opacity: 1, y: -32, scale: 1 }}
                      exit={{ opacity: 0, y: -44 }}
                      className="absolute left-1/2 -translate-x-1/2 top-0 z-30 px-2.5 py-1 rounded-lg bg-slate-900 border border-white/15 shadow-xl text-sm whitespace-nowrap pointer-events-none"
                    >
                      <span>{emoteSymbol}</span>{' '}
                      <span className="text-xs font-medium text-white">{oppEmote.label}</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
          </div>
        </div>

        {/* Center Table: Draw Pile, Discard Pile, Active Color, Direction */}
        <div className="flex flex-col items-center justify-center my-auto py-1 sm:py-2 min-h-0">
          {/* Active Color + Direction + Turn Indicator */}
          <div className="flex items-center gap-2.5 sm:gap-3 mb-2 sm:mb-3 px-3 sm:px-4 py-1 sm:py-1.5 rounded-xl bg-slate-950/75 border border-white/10 backdrop-blur-sm whitespace-nowrap">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span
                className={`w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full ${activeColorMeta.bg} border ${activeColorMeta.border}`}
              />
              <span className={`text-[11px] sm:text-xs font-display font-bold tracking-wider ${activeColorMeta.text}`}>
                {activeColorMeta.name}
              </span>
            </div>

            <span aria-hidden="true" className="text-slate-600">·</span>

            <div className="flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs text-slate-300">
              {state.direction === 1 ? (
                <RotateCw className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>{state.direction === 1 ? 'CW' : 'CCW'}</span>
            </div>

            {state.turnDeadline && state.status === 'playing' && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <div
                  className={`flex items-center gap-1 text-[11px] sm:text-xs font-mono-num font-bold ${
                    secondsLeft <= 7 ? 'text-rose-400' : 'text-slate-200'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{secondsLeft}s</span>
                </div>
              </>
            )}
          </div>

          {/* Center Piles */}
          <div className="flex items-center justify-center gap-5 sm:gap-10">
            {/* Draw Pile */}
            <div className="relative flex flex-col items-center">
              <div ref={drawSlotRef} className="relative">
                <div className="absolute top-1.5 left-1.5 w-full h-full rounded-[15px] sm:rounded-[17px] bg-slate-900 border border-white/15 pointer-events-none" />
                <div className="absolute top-0.5 left-0.5 w-full h-full rounded-[15px] sm:rounded-[17px] bg-slate-800 border border-white/15 pointer-events-none" />
                <motion.div
                  key={drawPulseKey ?? 'deck_idle'}
                  initial={
                    drawPulseKey && !settings.reducedMotion && settings.animationIntensity !== 'minimal'
                      ? { y: -10, scale: 1.05, rotate: -3 }
                      : false
                  }
                  animate={{ y: 0, scale: 1, rotate: 0 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                >
                  <KromaCardBack
                    cardBack={cardBack}
                    size="lg"
                    onClick={isMyTurn && !state.pendingAction ? onDrawCard : undefined}
                    label="Draw Card"
                  />
                </motion.div>
                {state.pendingDrawCount > 0 && (
                  <div className="absolute -top-2.5 -right-2.5 px-2 py-0.5 rounded-md bg-rose-600 border border-rose-300/60 text-white font-display font-extrabold text-xs shadow-lg">
                    +{state.pendingDrawCount}
                  </div>
                )}
              </div>
              <span className="mt-1.5 text-[11px] font-mono-num text-slate-300">
                Draw ({state.drawPileCount})
              </span>
            </div>

            {/* Discard Pile (Drag & Drop Target + Throw Landing Zone) */}
            <div
              ref={discardSlotRef}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverDiscard(true);
              }}
              onDragLeave={() => setDragOverDiscard(false)}
              onDrop={handleDropOnDiscard}
              className={`relative flex flex-col items-center rounded-2xl transition-all ${
                dragOverDiscard ? 'ring-2 ring-amber-300 scale-105' : ''
              }`}
            >
              {/* Color-matched impact ripple when a thrown card hits the table */}
              {discardImpactKey && !settings.reducedMotion && settings.animationIntensity !== 'minimal' && (
                <motion.div
                  key={discardImpactKey}
                  initial={{ scale: 0.78, opacity: 0.7 }}
                  animate={{ scale: 1.45, opacity: 0 }}
                  transition={{ duration: 0.35, ease: 'easeOut' }}
                  className={`absolute inset-0 rounded-2xl border-2 pointer-events-none ${activeColorMeta.border}`}
                />
              )}

              <AnimatePresence mode="popLayout">
                {state.topCard ? (
                  <motion.div
                    key={state.topCard.id}
                    initial={
                      settings.reducedMotion
                        ? undefined
                        : {
                            scale: 1.08,
                            opacity: 0.85,
                            rotate: getCardTiltFromId(state.topCard.id) * 1.4,
                          }
                    }
                    animate={{
                      scale: 1,
                      opacity: 1,
                      rotate: settings.reducedMotion ? 0 : getCardTiltFromId(state.topCard.id),
                    }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <KromaCard
                      card={state.topCard}
                      size="lg"
                      activeColorOverride={state.activeColor}
                      reducedMotion={settings.reducedMotion}
                    />
                  </motion.div>
                ) : (
                  <div className="w-[82px] h-[120px] sm:w-[106px] sm:h-[154px] rounded-2xl border-2 border-dashed border-white/20 flex items-center justify-center text-xs text-slate-400">
                    Discard
                  </div>
                )}
              </AnimatePresence>
              <span className="mt-1.5 text-[11px] font-mono-num text-slate-300">
                Discard ({state.discardPileCount})
              </span>
            </div>
          </div>

          {/* Pending Action Contextual Bar */}
          {state.pendingAction?.type === 'drawn_card_decision' &&
            state.pendingAction.playerId === me?.id &&
            state.pendingAction.card && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-2.5 flex flex-wrap items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-900/95 border border-amber-400/50 shadow-xl"
              >
                <span className="text-xs text-slate-200">
                  Drew <strong className="text-white">{getCardDisplayName(state.pendingAction.card)}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => triggerPlayCard(state.pendingAction!.type === 'drawn_card_decision' ? state.pendingAction!.card! : myHand[0])}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                >
                  Play Card
                </button>
                <button
                  type="button"
                  onClick={onKeepDrawnCard}
                  className="px-3.5 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 text-xs font-semibold cursor-pointer"
                >
                  Keep &amp; Pass
                </button>
              </motion.div>
            )}
        </div>

        {/* Bottom Player Controls & Hand */}
        <div className="relative z-20 flex flex-col items-center pb-[max(0.25rem,env(safe-area-inset-bottom))] shrink-0">
          {/* Active Turn & Thumb-Friendly Action Strip (stacks cleanly on mobile without horizontal clipping) */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between w-full max-w-4xl px-1 sm:px-2 mb-1.5 sm:mb-2 gap-1.5 sm:gap-2">
            <div className="flex items-center justify-center sm:justify-start min-w-0">
              {me && (
                <div className="flex items-center gap-2 px-3 py-1 sm:py-1.5 rounded-xl bg-slate-950/80 border border-white/10">
                  <AvatarBadge
                    avatarId={me.avatarId}
                    frameId={me.avatarFrame}
                    username={me.username}
                    size="xs"
                  />
                  <span className="text-xs font-semibold text-white truncate max-w-[110px] sm:max-w-[140px]">
                    {me.username}
                  </span>
                  <span className="text-xs font-mono-num text-slate-400">
                    · {myHand.length} {myHand.length === 1 ? 'card' : 'cards'}
                  </span>
                  {isMyTurn && (
                    <span className="text-[11px] sm:text-xs font-bold text-emerald-400 ml-0.5 whitespace-nowrap">
                      YOUR TURN
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-center sm:justify-end gap-1.5 sm:gap-2 flex-wrap">
              {selectedCard && canPlayCard(selectedCard) && (
                <button
                  type="button"
                  onClick={() => triggerPlayCard(selectedCard)}
                  className="min-h-[42px] sm:min-h-0 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer whitespace-nowrap"
                >
                  Play {getCardDisplayName(selectedCard)}
                </button>
              )}

              {!state.isSpectator && (
                <button
                  type="button"
                  disabled={!isMyTurn || Boolean(state.pendingAction)}
                  onClick={onDrawCard}
                  className={`min-h-[42px] sm:min-h-0 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold border cursor-pointer whitespace-nowrap ${
                    isMyTurn && !state.pendingAction && playableCount === 0
                      ? 'border-amber-400 ring-2 ring-amber-400/50'
                      : 'border-white/10'
                  }`}
                >
                  {state.pendingDrawCount > 0 ? `Take +${state.pendingDrawCount}` : 'Draw Card'}
                </button>
              )}

              {!state.isSpectator && !me?.isBot && onToggleAutoPlay && (
                <button
                  type="button"
                  onClick={onToggleAutoPlay}
                  aria-pressed={Boolean(me?.autoPlay)}
                  className={`min-h-[42px] sm:min-h-0 px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold border flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    me?.autoPlay
                      ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                      : 'bg-slate-900/70 border-white/10 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>{me?.autoPlay ? 'Auto: ON' : 'Auto'}</span>
                </button>
              )}

              {/* Large UNO Button */}
              {!state.isSpectator && (
                <button
                  type="button"
                  disabled={!myUnoButtonEligible}
                  onClick={onCallUno}
                  className={`min-h-[42px] sm:min-h-0 px-4 py-2 rounded-xl font-display font-extrabold text-xs sm:text-sm tracking-wide transition-all cursor-pointer whitespace-nowrap ${
                    myUnoButtonEligible
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-[0_0_24px_rgba(245,158,11,0.55)] scale-105'
                      : 'bg-slate-900/70 text-slate-500 border border-white/5 cursor-not-allowed'
                  }`}
                >
                  UNO!
                </button>
              )}

              {!state.isSpectator && state.mode !== 'local' && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setEmoteMenuOpen((v) => !v)}
                    className="min-w-[42px] min-h-[42px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-white/10 text-slate-200 cursor-pointer"
                    aria-label="Emotes"
                  >
                    <Smile className="w-4 h-4" />
                  </button>
                  {emoteMenuOpen && (
                    <div className="absolute bottom-12 right-0 p-2 rounded-xl bg-slate-900 border border-white/15 shadow-2xl grid grid-cols-3 gap-1.5 w-44 z-40">
                      {EMOTES_LIST.map((em) => (
                        <button
                          key={em.id}
                          type="button"
                          onClick={() => {
                            onSendEmote(em.id);
                            setEmoteMenuOpen(false);
                          }}
                          className="flex flex-col items-center p-2 rounded-lg hover:bg-white/10 text-xs text-slate-200 cursor-pointer"
                        >
                          <span className="text-lg">{em.symbol}</span>
                          <span className="text-[10px]">{em.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Player Hand Rail — centered when small, smoothly scrollable horizontally on mobile when large */}
          <div ref={handRailRef} className="w-full max-w-5xl overflow-x-auto no-scrollbar pt-5 pb-1.5 px-3 sm:px-4">
            {state.isSpectator ? (
              <p className="text-xs text-slate-400 py-8 text-center">
                Spectator mode — hands remain private during play.
              </p>
            ) : (
              <div className="mx-auto w-max flex items-end justify-center min-h-[116px] sm:min-h-[136px]">
                {myHand.map((card, index) => {
                  const playable = canPlayCard(card);
                  const isSelected = selectedCardId === card.id;
                  const mid = (myHand.length - 1) / 2;
                  const tilt =
                    settings.reducedMotion || myHand.length <= 2
                      ? 0
                      : Math.max(-5, Math.min(5, (index - mid) * 0.9));

                  const isJustDrawn = recentlyDrawnIds.has(card.id);
                  return (
                    <motion.div
                      key={card.id}
                      ref={(el) => {
                        if (el) cardNodeRefs.current.set(card.id, el);
                        else cardNodeRefs.current.delete(card.id);
                      }}
                      initial={
                        isJustDrawn && !settings.reducedMotion && settings.animationIntensity !== 'minimal'
                          ? { opacity: 0, y: -44, scale: 0.72, rotate: tilt - 10 }
                          : false
                      }
                      animate={{ opacity: 1, y: 0, scale: 1, rotate: tilt }}
                      transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                      className={`${index === 0 ? '' : cardOverlapMargin} shrink-0 ${
                        isJustDrawn ? 'ring-2 ring-amber-300/80 rounded-[14px]' : ''
                      }`}
                    >
                      <KromaCard
                        card={card}
                        size="md"
                        playable={settings.showPlayableHints ? playable : isMyTurn}
                        dimmed={settings.showPlayableHints && isMyTurn && !playable}
                        selected={isSelected}
                        draggable={playable}
                        onClick={() => handleCardTap(card)}
                        onDragStart={(e) => handleDragStart(e, card)}
                        reducedMotion={settings.reducedMotion}
                      />
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Flying Card Throw & Draw Overlay Layer (compositor-only GPU transforms) */}
      {!settings.reducedMotion && settings.animationIntensity !== 'minimal' && (
        <div className="absolute inset-0 z-30 pointer-events-none overflow-hidden">
          {flyingThrows.map((thr) => (
            <motion.div
              key={thr.id}
              initial={{
                x: thr.fromX - 48,
                y: thr.fromY - 70,
                scale: thr.startScale,
                rotate: thr.fromRotate,
                opacity: 0.96,
              }}
              animate={{
                x: [thr.fromX - 48, (thr.fromX + thr.toX) * 0.5 - 48, thr.toX - 48],
                y: [thr.fromY - 70, Math.min(thr.fromY, thr.toY) - 96, thr.toY - 70],
                scale: [thr.startScale, 1.15, 1],
                rotate: [thr.fromRotate, (thr.fromRotate + thr.toRotate) * 0.5, thr.toRotate],
                opacity: [0.96, 1, 0.95],
              }}
              transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              className="absolute top-0 left-0 drop-shadow-[0_18px_28px_rgba(0,0,0,0.6)]"
            >
              <KromaCard
                card={thr.card}
                size="lg"
                activeColorOverride={thr.activeColor}
                reducedMotion
              />
            </motion.div>
          ))}

          {flyingDraws.map((drw) => (
            <motion.div
              key={drw.id}
              initial={{
                x: drw.fromX - 40,
                y: drw.fromY - 58,
                scale: 1,
                rotate: -6,
                opacity: 1,
              }}
              animate={{
                x: [drw.fromX - 40, (drw.fromX + drw.toX) * 0.5 - 40, drw.toX - 40],
                y: [drw.fromY - 58, Math.min(drw.fromY, drw.toY) - 34, drw.toY - 58],
                scale: [1, 1.12, 0.72],
                rotate: [-6, drw.rotate * 0.5, drw.rotate],
                opacity: [1, 1, 0.85],
              }}
              transition={{
                duration: 0.28,
                delay: drw.delay,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="absolute top-0 left-0 drop-shadow-[0_14px_24px_rgba(0,0,0,0.55)]"
            >
              <KromaCardBack cardBack={cardBack} size="md" />
            </motion.div>
          ))}

          <AnimatePresence>
            {tableCallout && (
              <motion.div
                key={tableCallout.id}
                initial={{ opacity: 0, scale: 0.75, y: 10 }}
                animate={{ opacity: 1, scale: 1, y: -12 }}
                exit={{ opacity: 0, scale: 1.08, y: -24 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2"
              >
                <div
                  className={`px-4 py-1.5 rounded-xl font-display font-extrabold text-sm sm:text-base tracking-wider shadow-2xl border backdrop-blur-md whitespace-nowrap ${
                    tableCallout.tone === 'rose'
                      ? 'bg-rose-600/90 border-rose-300/60 text-white'
                      : tableCallout.tone === 'amber'
                        ? 'bg-amber-500/95 border-amber-200/70 text-slate-950'
                        : tableCallout.tone === 'emerald'
                          ? 'bg-emerald-600/90 border-emerald-300/60 text-white'
                          : 'bg-sky-600/90 border-sky-300/60 text-white'
                  }`}
                >
                  {tableCallout.text}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Local Pass & Play Privacy Curtain */}
      {state.mode === 'local' && localPrivacyCurtain && activeTurnPlayer && state.status === 'playing' && (
        <div className="fixed inset-0 z-40 bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center">
          <AvatarBadge
            avatarId={activeTurnPlayer.avatarId}
            username={activeTurnPlayer.username}
            size="xl"
          />
          <h2 className="mt-4 font-display text-2xl sm:text-3xl font-bold text-white">
            Pass Device to {activeTurnPlayer.username}
          </h2>
          <p className="mt-2 text-sm text-slate-400 max-w-sm">
            Keep your cards hidden from other players. Tap below when you are ready to view your hand.
          </p>
          <button
            type="button"
            onClick={onRevealLocalHand}
            className="mt-6 px-7 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-base shadow-lg cursor-pointer"
          >
            Reveal {activeTurnPlayer.username}&apos;s Hand
          </button>
        </div>
      )}

      {/* Wild Color Picker Modal */}
      {wildPendingCard && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-slate-900 border border-white/15 p-5 sm:p-6 shadow-2xl text-center">
            <h3 className="font-display text-xl font-bold text-white">Select Active Color</h3>
            <p className="text-xs text-slate-400 mt-1">
              Choose the color you want to declare for {getCardDisplayName(wildPendingCard)}.
            </p>
            <div className="grid grid-cols-2 gap-3 mt-5">
              {(['red', 'blue', 'green', 'yellow'] as CardColor[]).map((c) => {
                const meta = COLOR_BADGE_MAP[c];
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      const cardId = wildPendingCard.id;
                      setWildPendingCard(null);
                      setSelectedCardId(null);
                      onPlayCard(cardId, c);
                    }}
                    className={`${meta.bg} hover:brightness-110 py-5 rounded-xl font-display font-bold text-white tracking-wider shadow-lg cursor-pointer transition-transform active:scale-95`}
                  >
                    {meta.name}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => setWildPendingCard(null)}
              className="mt-4 py-2 px-4 text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Wild Draw Four Challenge Modal */}
      {state.pendingAction?.type === 'challenge_wd4' &&
        state.pendingAction.challengerId === me?.id && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-slate-900 border border-amber-400/35 p-5 sm:p-6 shadow-2xl">
              <div className="flex items-center gap-3 text-amber-300">
                <ShieldAlert className="w-6 h-6 shrink-0" />
                <h3 className="font-display text-xl font-bold text-white">
                  Wild Draw Four Played!
                </h3>
              </div>
              <p className="mt-3 text-sm text-slate-300 leading-relaxed">
                <strong>{state.pendingAction.offenderName}</strong> played Wild +4 and set the active color to{' '}
                <strong className="uppercase">{state.pendingAction.chosenColor}</strong>.
              </p>
              <p className="mt-2 text-xs text-slate-400 leading-relaxed">
                Official rule: Wild +4 is illegal if they held any{' '}
                <strong className="uppercase">{state.pendingAction.previousColor}</strong> card.
                If your challenge succeeds, they draw 4 cards. If it fails, you draw 6 cards.
              </p>
              <div className="grid grid-cols-2 gap-3 mt-5">
                <button
                  type="button"
                  onClick={() => onChallengeWd4(false)}
                  className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-sm font-semibold cursor-pointer"
                >
                  Accept (+4 Cards)
                </button>
                <button
                  type="button"
                  onClick={() => onChallengeWd4(true)}
                  className="py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-bold cursor-pointer"
                >
                  Challenge Bluff
                </button>
              </div>
            </div>
          </div>
        )}

      {/* Seven-O Swap Target Modal */}
      {state.pendingAction?.type === 'seven_swap' &&
        state.pendingAction.playerId === me?.id && (
          <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-slate-900 border border-white/15 p-5 sm:p-6 shadow-2xl">
              <h3 className="font-display text-lg font-bold text-white">Seven-O Hand Swap</h3>
              <p className="text-xs text-slate-400 mt-1">Choose a player to swap your entire hand with.</p>
              <div className="mt-4 space-y-2">
                {opponents.map((opp) => (
                  <button
                    key={opp.id}
                    type="button"
                    onClick={() => onSevenSwap(opp.id)}
                    className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <AvatarBadge avatarId={opp.avatarId} username={opp.username} size="xs" />
                      <span className="text-sm font-semibold text-white">{opp.username}</span>
                    </div>
                    <span className="text-xs font-mono-num text-amber-300">
                      {opp.cardCount} cards
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

      {/* Chat Slide-over Drawer */}
      {chatOpen && (
        <aside className="fixed right-0 top-12 bottom-0 w-full sm:w-80 z-40 bg-slate-950/95 border-l border-white/10 backdrop-blur-md flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <h3 className="font-display font-bold text-sm text-white">Table Chat</h3>
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {visibleChat.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">
                No messages yet. Send a quick phrase or emote!
              </p>
            ) : (
              visibleChat.map((m) => (
                <div key={m.id} className="bg-white/5 rounded-xl p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-300">{m.senderName}</span>
                    {m.senderId !== currentUserId && (
                      <button
                        type="button"
                        onClick={() =>
                          setMutedIds((prev) => {
                            const next = new Set(prev);
                            next.add(m.senderId);
                            return next;
                          })
                        }
                        className="text-[10px] text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        Mute
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-200 mt-0.5 break-words">{m.text}</p>
                </div>
              ))
            )}
          </div>

          {/* Quick Chat Chips */}
          <div className="p-2.5 border-t border-white/10 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {QUICK_CHAT_MESSAGES.slice(0, 4).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onSendChat(q, true)}
                  className="px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-[11px] text-slate-200 cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>

            {state.mode !== 'quick' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatInput.trim()) return;
                  onSendChat(chatInput, false);
                  setChatInput('');
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={160}
                  placeholder="Type a message..."
                  className="flex-1 bg-slate-900 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="submit"
                  className="p-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                  aria-label="Send message"
                >
                  <Send className="w-3.5 h-3.5" />
                </button>
              </form>
            )}
          </div>
        </aside>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-900 border border-white/15 p-5">
            <div className="flex items-center gap-2 text-rose-400">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="font-display font-bold text-white">Report {reportTarget.username}</h3>
            </div>
            <textarea
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              rows={3}
              placeholder="Describe inappropriate behavior or fair-play violation..."
              className="mt-3 w-full rounded-xl bg-slate-950 border border-white/10 p-3 text-xs text-white focus:outline-none focus:border-rose-500"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                onClick={() => {
                  setReportTarget(null);
                  setReportReason('');
                }}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (reportReason.trim().length >= 3) {
                    onReportPlayer(reportTarget.id, reportReason.trim());
                    setReportTarget(null);
                    setReportReason('');
                  }
                }}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white cursor-pointer"
              >
                Submit Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory / Round Summary Modal */}
      {state.status === 'finished' && state.roundSummary && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-lg rounded-2xl bg-slate-900 border border-white/15 p-6 shadow-2xl max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex flex-col items-center text-center">
              <div className="relative">
                <AvatarBadge
                  avatarId={state.roundSummary.winnerAvatarId}
                  username={state.roundSummary.winnerName}
                  size="xl"
                />
                <div className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-amber-500 text-slate-950 flex items-center justify-center shadow-lg">
                  <Trophy className="w-4 h-4" />
                </div>
              </div>
              <h2 className="mt-3 font-display text-2xl font-extrabold text-white">
                {state.roundSummary.winnerName} Wins!
              </h2>
              <p className="text-xs text-slate-400 mt-1 font-mono-num">
                {state.roundSummary.totalPoints} Match Points · {state.roundSummary.totalTurns} Turns · {state.roundSummary.durationSec}s
              </p>
            </div>

            {/* Standings */}
            <div className="mt-5 space-y-2">
              {state.roundSummary.results.map((r) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between px-3.5 py-2.5 rounded-xl border ${
                    r.isWinner
                      ? 'bg-emerald-950/50 border-emerald-500/40'
                      : 'bg-slate-950/60 border-white/10'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <AvatarBadge avatarId={r.avatarId} username={r.username} size="xs" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{r.username}</p>
                      <p className="text-[11px] text-slate-400 font-mono-num">
                        {r.isWinner ? 'Winner' : `${r.cardsRemaining} cards left (${r.pointsContributed} pts)`}
                      </p>
                    </div>
                  </div>
                  <div className="text-right font-mono-num text-xs shrink-0">
                    <p className="text-amber-300 font-semibold">+{r.coinsEarned} Coins · +{r.xpEarned} XP</p>
                    {r.ratingDelta !== 0 && (
                      <p className={r.ratingDelta > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        {r.ratingDelta > 0 ? `+${r.ratingDelta}` : r.ratingDelta} MMR ({r.rankTier})
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {state.roundSummary.newlyUnlockedAchievements.length > 0 && (
              <div className="mt-4 p-3 rounded-xl bg-amber-500/10 border border-amber-400/30">
                <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Achievements Unlocked
                </p>
                <div className="mt-1 flex flex-wrap gap-2 text-xs text-white">
                  {state.roundSummary.newlyUnlockedAchievements.map((id) => {
                    const def = ACHIEVEMENTS_CATALOG.find((a) => a.id === id);
                    return <span key={id}>{def?.title ?? id}</span>;
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 mt-6">
              <button
                type="button"
                onClick={onLeave}
                className="py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold cursor-pointer"
              >
                Return to Home
              </button>
              <button
                type="button"
                onClick={onRematch}
                className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold cursor-pointer"
              >
                Play Again
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
