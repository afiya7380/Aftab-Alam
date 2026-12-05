import { X } from 'lucide-react';
import { KromaCard } from './KromaCard.tsx';

interface RulesModalProps {
  initialTab?: 'howto' | 'privacy' | 'terms';
  onClose: () => void;
  onStartPractice?: () => void;
}

export function RulesModal({ initialTab = 'howto', onClose, onStartPractice }: RulesModalProps) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88dvh] rounded-2xl bg-slate-900 border border-white/15 flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="font-display text-lg font-bold text-white">
            {initialTab === 'privacy'
              ? 'Privacy Policy'
              : initialTab === 'terms'
                ? 'Terms of Service'
                : 'How to Play Duplicate UNO'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 text-sm text-slate-300 leading-relaxed">
          {initialTab === 'howto' && (
            <>
              <section>
                <h3 className="font-display font-bold text-base text-white mb-2">
                  1. Objective &amp; 108-Card Deck
                </h3>
                <p>
                  Each player starts with 7 cards. On your turn, match the top card of the discard
                  pile by <strong>color</strong>, <strong>number</strong>, or <strong>symbol</strong>.
                  The first player to empty their hand wins the round and scores points from
                  opponents&apos; remaining cards.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <KromaCard card={{ id: 'demo_1', color: 'red', value: '7' }} size="sm" />
                  <KromaCard card={{ id: 'demo_2', color: 'blue', value: 'skip' }} size="sm" />
                  <KromaCard card={{ id: 'demo_3', color: 'green', value: 'reverse' }} size="sm" />
                  <KromaCard card={{ id: 'demo_4', color: 'yellow', value: 'draw2' }} size="sm" />
                  <KromaCard card={{ id: 'demo_5', color: 'wild', value: 'wild' }} size="sm" />
                  <KromaCard card={{ id: 'demo_6', color: 'wild', value: 'wild4' }} size="sm" />
                </div>
              </section>

              <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-slate-950/70 border border-white/10">
                  <h4 className="font-display font-bold text-white mb-1">Action Cards (20 pts)</h4>
                  <ul className="text-xs space-y-1.5 text-slate-300">
                    <li><strong>Skip:</strong> Next player loses their turn.</li>
                    <li><strong>Reverse:</strong> Flips turn direction (acts as Skip in 2-player matches).</li>
                    <li><strong>Draw +2:</strong> Next player draws 2 cards and loses their turn.</li>
                  </ul>
                </div>
                <div className="p-4 rounded-xl bg-slate-950/70 border border-white/10">
                  <h4 className="font-display font-bold text-white mb-1">Wild Cards (50 pts)</h4>
                  <ul className="text-xs space-y-1.5 text-slate-300">
                    <li><strong>Wild:</strong> Play anytime and select the next active color.</li>
                    <li>
                      <strong>Wild +4:</strong> Choose the next color; the next player draws 4 unless
                      they <strong>Challenge</strong>. If you held the previous color, you draw 4;
                      otherwise the challenger draws 6.
                    </li>
                  </ul>
                </div>
              </section>

              <section>
                <h3 className="font-display font-bold text-base text-white mb-2">
                  2. Calling UNO &amp; Catching Rivals
                </h3>
                <p className="text-xs text-slate-300">
                  When you are down to 1 or 2 cards, press the <strong>UNO!</strong> button before
                  playing down to 1 card. If you forget, any opponent can press{' '}
                  <strong>CATCH +2</strong> before the next turn begins to give you 2 penalty cards.
                </p>
              </section>

              <section>
                <h3 className="font-display font-bold text-base text-white mb-2">
                  3. Optional House Rules (Private &amp; Bot Rooms)
                </h3>
                <p className="text-xs text-slate-300">
                  Classic Mode enforces official rules with no draw stacking. Room hosts can enable
                  House Rules such as <strong>Stack +2/+4</strong>, <strong>Jump-In</strong>,{' '}
                  <strong>Seven-O</strong> hand swaps, <strong>Draw Until Playable</strong>, and{' '}
                  <strong>Force Play</strong>.
                </p>
              </section>

              {onStartPractice && (
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onStartPractice();
                    }}
                    className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                  >
                    Launch Unranked Practice Match
                  </button>
                </div>
              )}
            </>
          )}

          {initialTab === 'privacy' && (
            <div className="space-y-3 text-xs">
              <p>
                Duplicate UNO stores only your chosen username, optional email address, hashed password
                credentials, match statistics, friends list, and virtual cosmetic unlocks.
              </p>
              <p>
                Hidden player hands remain strictly on the game server during multiplayer matches
                and are never transmitted to opponents or spectators.
              </p>
              <p>
                Player chat messages in quick-match lobbies use pre-approved quick-chat phrases and
                animated emotes. You can mute, block, or report any player at any time.
              </p>
            </div>
          )}

          {initialTab === 'terms' && (
            <div className="space-y-3 text-xs">
              <p>
                Duplicate UNO is a free tactical card game. Coins, experience points, rank tiers, and card
                cosmetics have zero real-money value and cannot be exchanged or wagered.
              </p>
              <p>
                Fair-play rules apply across all online lobbies: automated client manipulation,
                harassment, or abuse of reporting tools may result in account suspension.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
