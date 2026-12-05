import { useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Link as LinkIcon,
  Play,
  Send,
  Sliders,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import type { ClientGameState, FriendRecord, HouseRules } from '../shared/types.ts';
import { AvatarBadge } from './AvatarBadge.tsx';

interface LobbyViewProps {
  state: ClientGameState;
  currentUserId: string;
  friends: FriendRecord[];
  onToggleReady: () => void;
  onUpdateRules: (rules: HouseRules, maxPlayers: number) => void;
  onKickPlayer: (targetId: string) => void;
  onStartGame: () => void;
  onLeave: () => void;
  onInviteFriend: (friendId: string, roomCode: string) => void;
}

export function LobbyView({
  state,
  currentUserId,
  friends,
  onToggleReady,
  onUpdateRules,
  onKickPlayer,
  onStartGame,
  onLeave,
  onInviteFriend,
}: LobbyViewProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [invitedIds, setInvitedIds] = useState<Set<string>>(new Set());

  const isHost = state.hostId === currentUserId;
  const me = state.players.find((p) => p.id === currentUserId);
  const allOthersReady = state.players
    .filter((p) => p.id !== state.hostId && !p.isBot)
    .every((p) => p.ready);
  const canStart = isHost && state.players.length >= 2 && allOthersReady;

  const copyCode = () => {
    navigator.clipboard?.writeText(state.roomCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyInviteLink = () => {
    const url = `${window.location.origin}/?room=${state.roomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const toggleRule = (patch: Partial<HouseRules>) => {
    if (!isHost) return;
    onUpdateRules({ ...state.rules, ...patch }, state.maxPlayers);
  };

  const onlineFriends = friends.filter((f) => f.status === 'accepted');

  return (
    <div className="min-h-dvh bg-[#081316] text-slate-100 p-4 sm:p-8 flex flex-col">
      <div className="max-w-5xl w-full mx-auto flex-1 flex flex-col">
        {/* Top Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-white/10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onLeave}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Leave Room
            </button>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
                Private Match Lobby
              </h1>
              <p className="text-xs text-slate-400">
                {state.players.length} of {state.maxPlayers} players joined
              </p>
            </div>
          </div>

          {/* Room Code & Share Invite */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyCode}
              className="flex items-center gap-2 px-4 py-2.5 sm:py-2 rounded-xl bg-slate-900 border border-amber-400/40 text-amber-200 font-mono-num text-sm font-bold cursor-pointer hover:bg-slate-800 whitespace-nowrap"
            >
              <span>Code: {state.roomCode}</span>
              {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={copyInviteLink}
              className="flex items-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <LinkIcon className="w-3.5 h-3.5" />
              <span>{copiedLink ? 'Link Copied' : 'Share Link'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6 flex-1">
          {/* Players Roster & Friend Invites */}
          <div className="lg:col-span-7 space-y-6">
            <div className="rounded-2xl bg-slate-900/80 border border-white/10 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display font-bold text-base text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-400" />
                  Players ({state.players.length}/{state.maxPlayers})
                </h2>

                {isHost && (
                  <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-white/10">
                    {[2, 3, 4].map((num) => (
                      <button
                        key={num}
                        type="button"
                        disabled={num < state.players.length}
                        onClick={() => onUpdateRules(state.rules, num)}
                        className={`px-2.5 py-1 rounded-md text-xs font-mono-num font-semibold cursor-pointer disabled:opacity-35 ${
                          state.maxPlayers === num
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {num}P
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                {Array.from({ length: state.maxPlayers }).map((_, idx) => {
                  const player = state.players[idx];
                  if (!player) {
                    return (
                      <div
                        key={`empty_${idx}`}
                        className="flex items-center justify-between px-4 py-3.5 rounded-xl border border-dashed border-white/10 bg-slate-950/40 text-xs text-slate-500"
                      >
                        <span>Open seat — share room code {state.roomCode} to invite</span>
                      </div>
                    );
                  }

                  const playerIsHost = player.id === state.hostId;
                  return (
                    <div
                      key={player.id}
                      className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-950/70 border border-white/10"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <AvatarBadge
                          avatarId={player.avatarId}
                          frameId={player.avatarFrame}
                          username={player.username}
                          size="sm"
                          showOnlineDot
                          isOnline={player.connected}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-semibold text-white truncate">
                              {player.username}
                            </span>
                            {playerIsHost && (
                              <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-slate-400 font-mono-num">
                            Lvl {player.level} · {player.rankTier} ({player.rating})
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-semibold ${
                            playerIsHost
                              ? 'text-amber-300'
                              : player.ready
                                ? 'text-emerald-400'
                                : 'text-slate-400'
                          }`}
                        >
                          {playerIsHost ? 'Host' : player.ready ? 'Ready' : 'Waiting'}
                        </span>

                        {isHost && !playerIsHost && (
                          <button
                            type="button"
                            onClick={() => onKickPlayer(player.id)}
                            title="Remove player"
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 cursor-pointer"
                          >
                            <UserX className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Action Bar */}
              <div className="mt-5 flex items-center justify-end gap-3">
                {!isHost && me && (
                  <button
                    type="button"
                    onClick={onToggleReady}
                    className={`px-6 py-3 rounded-xl font-display font-bold text-sm cursor-pointer transition-colors ${
                      me.ready
                        ? 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                        : 'bg-emerald-600 text-white hover:bg-emerald-500'
                    }`}
                  >
                    {me.ready ? 'Cancel Ready' : 'Ready Up'}
                  </button>
                )}

                {isHost && (
                  <button
                    type="button"
                    disabled={!canStart}
                    onClick={onStartGame}
                    className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-display font-bold text-sm flex items-center gap-2 shadow-lg cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>
                      {state.players.length < 2
                        ? 'Waiting for Players...'
                        : !allOthersReady
                          ? 'Waiting for Ready...'
                          : 'Start Match'}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Invite Friends */}
            <div className="rounded-2xl bg-slate-900/80 border border-white/10 p-5">
              <h3 className="font-display font-bold text-sm text-white flex items-center gap-2 mb-3">
                <UserPlus className="w-4 h-4 text-sky-400" />
                Invite Friends
              </h3>
              {onlineFriends.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No friends added yet. Add friends from the Social menu or share your room code directly.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {onlineFriends.map((fr) => {
                    const sent = invitedIds.has(fr.id);
                    return (
                      <div
                        key={fr.id}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-950/60 border border-white/10"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <AvatarBadge
                            avatarId={fr.avatarId}
                            username={fr.username}
                            size="xs"
                            showOnlineDot
                            isOnline={fr.isOnline}
                          />
                          <span className="text-xs font-medium text-white truncate">
                            {fr.username}
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={sent}
                          onClick={() => {
                            onInviteFriend(fr.id, state.roomCode);
                            setInvitedIds((prev) => new Set(prev).add(fr.id));
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 disabled:opacity-50 text-emerald-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" />
                          <span>{sent ? 'Invited' : 'Invite'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* House Rules Panel */}
          <div className="lg:col-span-5 rounded-2xl bg-slate-900/80 border border-white/10 p-5 h-fit">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display font-bold text-base text-white flex items-center gap-2">
                <Sliders className="w-4 h-4 text-amber-400" />
                Match Rules
              </h2>
              {!isHost && <span className="text-[11px] text-slate-400">Host controls rules</span>}
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-950 border border-white/10 mb-4">
              <button
                type="button"
                disabled={!isHost}
                onClick={() => toggleRule({ classicMode: true })}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  state.rules.classicMode ? 'bg-emerald-600 text-white' : 'text-slate-400'
                }`}
              >
                Classic Rules
              </button>
              <button
                type="button"
                disabled={!isHost}
                onClick={() => toggleRule({ classicMode: false })}
                className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                  !state.rules.classicMode ? 'bg-amber-500 text-slate-950' : 'text-slate-400'
                }`}
              >
                Custom House Rules
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <RuleToggle
                label="Stack Draw Two (+2)"
                description="Pass cumulative +2 penalties to the next player."
                checked={state.rules.stackDraw2}
                disabled={!isHost || state.rules.classicMode}
                onChange={(v) => toggleRule({ stackDraw2: v })}
              />
              <RuleToggle
                label="Stack Wild Draw Four (+4)"
                description="Allow chaining Wild +4 cards onto draw penalties."
                checked={state.rules.stackWild4}
                disabled={!isHost || state.rules.classicMode}
                onChange={(v) => toggleRule({ stackWild4: v })}
              />
              <RuleToggle
                label="Draw Until Playable"
                description="Keep drawing cards until a legal card is found."
                checked={state.rules.drawUntilPlayable}
                disabled={!isHost || state.rules.classicMode}
                onChange={(v) => toggleRule({ drawUntilPlayable: v })}
              />
              <RuleToggle
                label="Jump-In"
                description="Play an exact identical card immediately out of turn."
                checked={state.rules.jumpIn}
                disabled={!isHost || state.rules.classicMode}
                onChange={(v) => toggleRule({ jumpIn: v })}
              />
              <RuleToggle
                label="Seven-O Rule"
                description="7 swaps hands with a chosen player; 0 rotates all hands."
                checked={state.rules.sevenO}
                disabled={!isHost || state.rules.classicMode}
                onChange={(v) => toggleRule({ sevenO: v })}
              />
              <RuleToggle
                label="Force Play"
                description="Automatically play a drawn card if it is legal."
                checked={state.rules.forcePlay}
                disabled={!isHost || state.rules.classicMode}
                onChange={(v) => toggleRule({ forcePlay: v })}
              />

              <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                <span className="text-slate-300 font-medium">Starting Hand Size</span>
                <div className="flex gap-1">
                  {([5, 7, 9] as const).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      disabled={!isHost || state.rules.classicMode}
                      onClick={() => toggleRule({ startingHandSize: sz })}
                      className={`px-2.5 py-1 rounded-md font-mono-num font-semibold cursor-pointer disabled:opacity-40 ${
                        state.rules.startingHandSize === sz
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-950 text-slate-400'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-slate-300 font-medium">Turn Timer</span>
                <select
                  disabled={!isHost}
                  value={state.rules.turnTimerSeconds}
                  onChange={(e) =>
                    toggleRule({
                      turnTimerSeconds: Number(e.target.value) as HouseRules['turnTimerSeconds'],
                    })
                  }
                  className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-white font-mono-num disabled:opacity-50"
                >
                  <option value={15}>15s Blitz</option>
                  <option value={30}>30s Standard</option>
                  <option value={45}>45s Relaxed</option>
                  <option value={60}>60s Casual</option>
                  <option value={0}>Unlimited</option>
                </select>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function RuleToggle({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <label
      className={`flex items-start justify-between gap-3 p-2.5 rounded-xl bg-slate-950/60 border border-white/5 ${
        disabled ? 'opacity-50' : 'cursor-pointer hover:border-white/15'
      }`}
    >
      <div>
        <p className="font-semibold text-slate-200">{label}</p>
        <p className="text-[11px] text-slate-400 mt-0.5">{description}</p>
      </div>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-1 accent-emerald-500 w-4 h-4 shrink-0"
      />
    </label>
  );
}
