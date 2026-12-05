import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Coins, Gift, Palette, Sparkles, Star, X } from 'lucide-react';
import type { DailyRewardClaimResult, UserProfile } from '../shared/types.ts';
import { soundEngine } from '../utils/sound.ts';
import { AnimatedCoinCounter } from './AnimatedCoinCounter.tsx';

interface DailyRewardModalProps {
  claimed: DailyRewardClaimResult;
  token: string;
  reducedMotion?: boolean;
  onUserUpdated: (user: UserProfile) => void;
  onClose: () => void;
}

const BURST_PARTICLES = Array.from({ length: 14 }).map((_, i) => {
  const angle = (i / 14) * Math.PI * 2;
  const dist = 105 + (i % 3) * 32;
  return {
    id: i,
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist,
    rotate: (i * 37) % 360,
    color:
      i % 4 === 0
        ? 'bg-amber-400'
        : i % 4 === 1
          ? 'bg-emerald-400'
          : i % 4 === 2
            ? 'bg-rose-400'
            : 'bg-sky-400',
  };
});

export function DailyRewardModal({
  claimed,
  token,
  reducedMotion = false,
  onUserUpdated,
  onClose,
}: DailyRewardModalProps) {
  const prefersReduced = useReducedMotion();
  const skipAnim = reducedMotion || Boolean(prefersReduced);

  const [stage, setStage] = useState<'sealed' | 'opening' | 'revealed'>(
    skipAnim ? 'revealed' : 'sealed'
  );
  const [equipping, setEquipping] = useState(false);
  const [equipped, setEquipped] = useState(false);

  const handleOpenPack = () => {
    if (stage !== 'sealed') return;
    soundEngine.packOpen();
    setStage('opening');
    setTimeout(() => {
      setStage('revealed');
      soundEngine.coinCelebrate();
    }, 420);
  };

  const handleEquipCosmetic = async () => {
    if (!claimed.unlockedCosmetic || equipping || equipped) return;
    setEquipping(true);
    try {
      const res = await fetch('/api/shop/purchase', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'DuplicateUNO',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ cosmeticId: claimed.unlockedCosmetic.id }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
        setEquipped(true);
        soundEngine.click();
      }
    } finally {
      setEquipping(false);
    }
  };

  const cosmeticCategoryLabel =
    claimed.unlockedCosmetic?.category === 'card_back'
      ? 'Card Back'
      : claimed.unlockedCosmetic?.category === 'avatar_frame'
        ? 'Avatar Frame'
        : 'Table Theme';

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      >
        <motion.div
          initial={skipAnim ? { opacity: 1 } : { scale: 0.9, opacity: 0, y: 18 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.94, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 320, damping: 26 }}
          className="relative w-full max-w-lg rounded-3xl bg-slate-900 border border-amber-400/30 p-6 sm:p-8 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden"
        >
          {/* Ambient radial glow */}
          <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_28%,rgba(245,158,11,0.16),transparent_58%),radial-gradient(circle_at_50%_80%,rgba(16,185,129,0.12),transparent_55%)]" />

          <button
            type="button"
            onClick={onClose}
            aria-label="Close reward modal"
            className="absolute top-4 right-4 z-20 p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="relative z-10 text-center space-y-5">
            <div>
              <p className="text-xs font-semibold text-amber-300">
                Day {claimed.day} of 7 Login Streak
              </p>
              <h2 className="mt-1 font-display text-2xl sm:text-3xl font-extrabold text-white [text-wrap:balance]">
                {stage === 'revealed' ? 'Daily Pack Unlocked!' : 'Daily Reward Pack Ready'}
              </h2>
            </div>

            {stage !== 'revealed' ? (
              <div className="py-5 flex flex-col items-center justify-center relative">
                {/* Rotating Aura */}
                <motion.div
                  animate={skipAnim ? undefined : { rotate: 360 }}
                  transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
                  className="absolute w-64 h-64 rounded-full bg-[conic-gradient(from_0deg,rgba(251,191,36,0.28),transparent_35%,rgba(16,185,129,0.28),transparent_75%,rgba(251,191,36,0.28))] blur-xl pointer-events-none"
                />

                {/* Glowing Interactive Card Pack */}
                <motion.button
                  type="button"
                  onClick={handleOpenPack}
                  whileHover={skipAnim ? undefined : { scale: 1.04, y: -4 }}
                  whileTap={skipAnim ? undefined : { scale: 0.96 }}
                  animate={
                    stage === 'opening'
                      ? {
                          scale: [1, 1.12, 1.24],
                          rotate: [0, -5, 6, -4, 0],
                          opacity: [1, 1, 0],
                        }
                      : skipAnim
                        ? undefined
                        : { y: [0, -8, 0] }
                  }
                  transition={
                    stage === 'opening'
                      ? { duration: 0.42, ease: 'easeOut' }
                      : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
                  }
                  className="relative w-44 h-64 sm:w-48 sm:h-72 rounded-2xl bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 border-2 border-amber-400/70 shadow-[0_0_45px_rgba(245,158,11,0.35)] flex flex-col items-center justify-between p-4 overflow-hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  {/* Foil sheen sweep */}
                  {!skipAnim && (
                    <motion.div
                      animate={{ x: ['-140%', '220%'] }}
                      transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut', repeatDelay: 0.8 }}
                      className="absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/25 to-transparent -skew-x-12 pointer-events-none"
                    />
                  )}

                  <div className="w-full flex items-center justify-between text-[11px] font-mono-num font-bold text-amber-300/90">
                    <span>DAY {claimed.day}</span>
                    <Gift className="w-4 h-4 text-amber-300" />
                  </div>

                  {/* Center Four-Suit Emblem */}
                  <div className="relative w-24 h-24 rounded-2xl rotate-45 bg-slate-950/90 border border-amber-400/50 flex items-center justify-center shadow-inner">
                    <div className="-rotate-45 grid grid-cols-2 gap-1.5">
                      <span className="w-4 h-4 rounded-sm bg-rose-500 shadow-sm" />
                      <span className="w-4 h-4 rounded-sm bg-sky-500 shadow-sm" />
                      <span className="w-4 h-4 rounded-sm bg-emerald-500 shadow-sm" />
                      <span className="w-4 h-4 rounded-sm bg-amber-400 shadow-sm" />
                    </div>
                  </div>

                  <div className="text-center">
                    <p className="font-display font-extrabold text-sm text-white tracking-tight">
                      Duplicate UNO
                    </p>
                    <p className="text-[11px] text-amber-200/80 mt-0.5">
                      Reward Booster Pack
                    </p>
                  </div>
                </motion.button>

                <motion.button
                  type="button"
                  onClick={handleOpenPack}
                  whileTap={skipAnim ? undefined : { scale: 0.97 }}
                  className="mt-6 px-6 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm shadow-lg cursor-pointer transition-colors"
                >
                  Open Reward Pack
                </motion.button>
              </div>
            ) : (
              <div className="space-y-5 relative">
                {/* Burst confetti particles */}
                {!skipAnim && (
                  <div className="absolute left-1/2 top-16 pointer-events-none">
                    {BURST_PARTICLES.map((p) => (
                      <motion.span
                        key={p.id}
                        initial={{ x: 0, y: 0, scale: 0.4, opacity: 1, rotate: 0 }}
                        animate={{
                          x: p.x,
                          y: p.y,
                          scale: [0.6, 1.15, 0.2],
                          opacity: [1, 0.9, 0],
                          rotate: p.rotate,
                        }}
                        transition={{ duration: 0.95, ease: [0.16, 1, 0.3, 1] }}
                        className={`absolute w-2.5 h-2.5 rounded-sm ${p.color}`}
                      />
                    ))}
                  </div>
                )}

                {/* Revealed Reward Cards */}
                <div
                  className={`grid gap-3 ${
                    claimed.unlockedCosmetic ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'
                  }`}
                >
                  {/* Coins Card */}
                  <motion.div
                    initial={skipAnim ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.85 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 22, delay: 0.05 }}
                    className="p-4 rounded-2xl bg-gradient-to-b from-amber-500/20 to-slate-950/90 border border-amber-400/45 flex flex-col items-center justify-center gap-2"
                  >
                    <div className="w-11 h-11 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">
                      <Coins className="w-5 h-5" />
                    </div>
                    <p className="text-[11px] font-semibold text-amber-200/80">Earned Coins</p>
                    <p className="font-display text-2xl font-extrabold text-amber-300">
                      <AnimatedCoinCounter
                        startFrom={0}
                        value={claimed.coins}
                        duration={0.85}
                        prefix="+"
                        reducedMotion={skipAnim}
                      />
                    </p>
                  </motion.div>

                  {/* Bonus XP Card */}
                  <motion.div
                    initial={skipAnim ? { opacity: 1 } : { opacity: 0, y: 24, scale: 0.85 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 22, delay: 0.16 }}
                    className="p-4 rounded-2xl bg-gradient-to-b from-emerald-500/20 to-slate-950/90 border border-emerald-400/40 flex flex-col items-center justify-center gap-2"
                  >
                    <div className="w-11 h-11 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                      <Star className="w-5 h-5" />
                    </div>
                    <p className="text-[11px] font-semibold text-emerald-200/80">Bonus Experience</p>
                    <p className="font-display text-2xl font-extrabold text-emerald-300 tabular-nums">
                      +{claimed.xp} XP
                    </p>
                  </motion.div>

                  {/* Potential Unlocked Cosmetic Card */}
                  {claimed.unlockedCosmetic && (
                    <motion.div
                      initial={
                        skipAnim
                          ? { opacity: 1 }
                          : { opacity: 0, y: 26, scale: 0.8, rotateY: 160 }
                      }
                      animate={{ opacity: 1, y: 0, scale: 1, rotateY: 0 }}
                      transition={{ type: 'spring', stiffness: 260, damping: 20, delay: 0.3 }}
                      className="p-4 rounded-2xl bg-gradient-to-b from-rose-500/20 via-amber-500/10 to-slate-950/95 border border-amber-300/60 shadow-[0_0_24px_rgba(245,158,11,0.22)] flex flex-col items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1 text-[11px] font-bold text-amber-300">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Bonus {cosmeticCategoryLabel}</span>
                      </div>
                      <div
                        className={`w-full h-11 rounded-xl border ${claimed.unlockedCosmetic.previewClass}`}
                      />
                      <div className="text-center">
                        <p className="font-display font-bold text-xs text-white">
                          {claimed.unlockedCosmetic.name}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={equipping || equipped}
                        onClick={handleEquipCosmetic}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-emerald-300 text-white text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                      >
                        {equipped ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Equipped</span>
                          </>
                        ) : equipping ? (
                          <span>Equipping...</span>
                        ) : (
                          <>
                            <Palette className="w-3 h-3" />
                            <span>Equip Now</span>
                          </>
                        )}
                      </button>
                    </motion.div>
                  )}
                </div>

                {/* Live Balance Counter Bar */}
                <motion.div
                  initial={skipAnim ? { opacity: 1 } : { opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.25, duration: 0.35 }}
                  className="p-4 rounded-2xl bg-slate-950/85 border border-white/10 flex items-center justify-between gap-4"
                >
                  <div className="text-left">
                    <p className="text-xs text-slate-400">Your Coin Balance</p>
                    <p className="text-[11px] text-emerald-300 font-mono-num">
                      +{claimed.coins.toLocaleString()} coins credited
                    </p>
                  </div>
                  <div className="flex items-center gap-2 font-mono-num">
                    <Coins className="w-5 h-5 text-amber-400 shrink-0" />
                    <AnimatedCoinCounter
                      startFrom={claimed.previousCoins}
                      value={claimed.newCoins}
                      duration={1.15}
                      className="font-display text-2xl font-extrabold text-amber-300"
                      reducedMotion={skipAnim}
                    />
                  </div>
                </motion.div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-sm cursor-pointer transition-colors"
                >
                  Collect &amp; Continue
                </button>
              </div>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
