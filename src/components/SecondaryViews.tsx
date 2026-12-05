import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Award,
  Camera,
  Check,
  Coins,
  Crown,
  Flame,
  Gift,
  Globe,
  History,
  ImagePlus,
  Lock,
  Palette,
  Search,
  Send,
  Shield,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Trophy,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { isCustomAvatarDataUrl } from '../shared/avatar.ts';
import { ACHIEVEMENTS_CATALOG, AVATARS, COSMETICS } from '../shared/catalog.ts';
import type {
  DailyRewardClaimResult,
  FriendRecord,
  GameSettings,
  LeaderboardEntry,
  MatchHistoryRecord,
  MissionRecord,
  RoomInvite,
  UserProfile,
} from '../shared/types.ts';
import { processGalleryAvatarFile } from '../utils/avatarUpload.ts';
import { AnimatedCoinCounter } from './AnimatedCoinCounter.tsx';
import { AvatarBadge } from './AvatarBadge.tsx';

export function LeaderboardPanel({
  entries,
  scope,
  timeframe,
  loading,
  onScopeChange,
  onTimeframeChange,
}: {
  entries: LeaderboardEntry[];
  scope: 'global' | 'friends';
  timeframe: 'all' | 'weekly' | 'monthly';
  loading: boolean;
  onScopeChange: (s: 'global' | 'friends') => void;
  onTimeframeChange: (t: 'all' | 'weekly' | 'monthly') => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
          {(['global', 'friends'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onScopeChange(s)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                scope === s ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {s}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
          {([
            { id: 'all', label: 'All-Time' },
            { id: 'weekly', label: 'Weekly' },
            { id: 'monthly', label: 'Monthly' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onTimeframeChange(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                timeframe === t.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="py-12 text-center text-xs text-slate-400">Loading rankings...</div>
      ) : entries.length === 0 ? (
        <div className="py-12 text-center rounded-2xl bg-slate-950/60 border border-white/10 text-xs text-slate-400">
          No ranked matches found for this filter yet. Play a match to claim the top spot!
        </div>
      ) : (
        <div className="rounded-2xl bg-slate-950/70 border border-white/10 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/10 text-slate-400">
              <tr>
                <th className="py-3 px-4">#</th>
                <th className="py-3 px-4">Player</th>
                <th className="py-3 px-4">Tier</th>
                <th className="py-3 px-4 text-right">Rating</th>
                <th className="py-3 px-4 text-right">Wins</th>
                <th className="py-3 px-4 text-right hidden sm:table-cell">Win Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {entries.map((entry) => (
                <tr key={entry.id} className="hover:bg-white/[0.03]">
                  <td className="py-3 px-4 font-mono-num font-bold text-slate-300">
                    {entry.rank === 1 ? '1st' : entry.rank === 2 ? '2nd' : entry.rank === 3 ? '3rd' : entry.rank}
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2.5">
                      <AvatarBadge
                        avatarId={entry.avatarId}
                        frameId={entry.avatarFrame}
                        username={entry.username}
                        size="xs"
                      />
                      <div>
                        <p className="font-semibold text-white">{entry.username}</p>
                        <p className="text-[11px] text-slate-400 font-mono-num">Lvl {entry.level}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-semibold text-amber-300">{entry.rankTier}</td>
                  <td className="py-3 px-4 text-right font-mono-num font-bold text-white">
                    {entry.rating}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-emerald-300">
                    {entry.gamesWon}
                  </td>
                  <td className="py-3 px-4 text-right font-mono-num text-slate-300 hidden sm:table-cell">
                    {entry.winRate}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function FriendsPanel({
  token,
  friends,
  invites,
  activeRoomCode,
  onRefresh,
  onJoinRoom,
  onInviteToRoom,
}: {
  token: string;
  friends: FriendRecord[];
  invites: RoomInvite[];
  activeRoomCode: string | null;
  onRefresh: () => void;
  onJoinRoom: (code: string) => void;
  onInviteToRoom: (friendId: string, code: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    { id: string; username: string; avatarId: string; avatarFrame: string; level: number; rating: number; isOnline: boolean }[]
  >([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    const res = await fetch(`/api/players/search?q=${encodeURIComponent(query.trim())}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const data = await res.json();
      setSearchResults(data.players || []);
    }
  };

  const sendFriendRequest = async (targetId: string) => {
    const res = await fetch('/api/friends/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ targetId }),
    });
    const data = await res.json();
    setStatusMsg(res.ok ? 'Friend request sent!' : data.error || 'Unable to send request.');
    onRefresh();
  };

  const respondRequest = async (targetId: string, action: 'accept' | 'reject') => {
    await fetch('/api/friends/respond', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ targetId, action }),
    });
    onRefresh();
  };

  const blockPlayer = async (targetId: string, unblock = false) => {
    await fetch('/api/friends/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ targetId, unblock }),
    });
    onRefresh();
  };

  const incoming = friends.filter((f) => f.status === 'pending_incoming');
  const accepted = friends.filter((f) => f.status === 'accepted');
  const blocked = friends.filter((f) => f.status === 'blocked');

  return (
    <div className="space-y-6">
      {/* Search Players */}
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search players by username..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-emerald-500"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
        >
          Search
        </button>
      </form>

      {statusMsg && <p className="text-xs text-emerald-300">{statusMsg}</p>}

      {searchResults.length > 0 && (
        <div className="rounded-2xl bg-slate-950/70 border border-white/10 p-4 space-y-2">
          <h4 className="text-xs font-semibold text-slate-400">Search Results</h4>
          {searchResults.map((p) => (
            <div key={p.id} className="flex items-center justify-between py-2">
              <div className="flex items-center gap-2.5">
                <AvatarBadge avatarId={p.avatarId} username={p.username} size="xs" showOnlineDot isOnline={p.isOnline} />
                <div>
                  <p className="text-sm font-semibold text-white">{p.username}</p>
                  <p className="text-[11px] text-slate-400 font-mono-num">Lvl {p.level} · {p.rating} MMR</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => sendFriendRequest(p.id)}
                className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add Friend
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Room Invites */}
      {invites.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-amber-300">Room Invites</h4>
          {invites.map((inv) => (
            <div
              key={inv.id}
              className="flex items-center justify-between p-3 rounded-xl bg-amber-500/10 border border-amber-400/30"
            >
              <div className="flex items-center gap-2.5">
                <AvatarBadge avatarId={inv.fromAvatarId} username={inv.fromUsername} size="xs" />
                <p className="text-xs text-white">
                  <strong>{inv.fromUsername}</strong> invited you to room{' '}
                  <span className="font-mono-num text-amber-300">{inv.roomCode}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onJoinRoom(inv.roomCode)}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                Join Room
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Incoming Friend Requests */}
      {incoming.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-300">Pending Friend Requests</h4>
          {incoming.map((fr) => (
            <div
              key={fr.id}
              className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-white/10"
            >
              <div className="flex items-center gap-2.5">
                <AvatarBadge avatarId={fr.avatarId} username={fr.username} size="xs" />
                <span className="text-sm font-semibold text-white">{fr.username}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => respondRequest(fr.id, 'accept')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => respondRequest(fr.id, 'reject')}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-semibold cursor-pointer"
                >
                  Decline
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Accepted Friends */}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-slate-300">Friends ({accepted.length})</h4>
        {accepted.length === 0 ? (
          <div className="p-6 rounded-xl bg-slate-950/50 border border-white/10 text-center text-xs text-slate-400">
            No friends yet. Search for players above to build your squad!
          </div>
        ) : (
          accepted.map((fr) => (
            <div
              key={fr.id}
              className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-white/10"
            >
              <div className="flex items-center gap-3">
                <AvatarBadge
                  avatarId={fr.avatarId}
                  frameId={fr.avatarFrame}
                  username={fr.username}
                  size="sm"
                  showOnlineDot
                  isOnline={fr.isOnline}
                />
                <div>
                  <p className="text-sm font-semibold text-white">{fr.username}</p>
                  <p className="text-[11px] text-slate-400 font-mono-num">
                    {fr.isOnline ? 'Online' : 'Offline'} · {fr.rankTier} ({fr.rating})
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {fr.currentRoomCode && (
                  <button
                    type="button"
                    onClick={() => onJoinRoom(fr.currentRoomCode!)}
                    className="px-3 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 text-sky-300 text-xs font-semibold cursor-pointer"
                  >
                    Join / Watch
                  </button>
                )}
                {activeRoomCode && (
                  <button
                    type="button"
                    onClick={() => onInviteToRoom(fr.id, activeRoomCode)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    Invite
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => blockPlayer(fr.id, false)}
                  className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 text-xs cursor-pointer"
                >
                  Block
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {blocked.length > 0 && (
        <div className="space-y-2 pt-2">
          <h4 className="text-xs font-semibold text-slate-500">Blocked Players</h4>
          {blocked.map((b) => (
            <div key={b.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950/40 text-xs">
              <span className="text-slate-400">{b.username}</span>
              <button
                type="button"
                onClick={() => blockPlayer(b.id, true)}
                className="text-emerald-400 hover:underline cursor-pointer"
              >
                Unblock
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProfilePanel({
  user,
  token,
  history,
  onUserUpdated,
  onUpgradeAccount,
}: {
  user: UserProfile;
  token: string;
  history: MatchHistoryRecord[];
  onUserUpdated: (user: UserProfile) => void;
  onUpgradeAccount: (token: string, user: UserProfile) => void;
}) {
  const [username, setUsername] = useState(user.username);
  const [avatarId, setAvatarId] = useState(user.avatarId);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [msgIsError, setMsgIsError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [upEmail, setUpEmail] = useState('');
  const [upPassword, setUpPassword] = useState('');

  useEffect(() => {
    setUsername(user.username);
    setAvatarId(user.avatarId);
  }, [user.username, user.avatarId]);

  const authHeaders = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'DuplicateUNO',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  const applyAvatarUpdate = async (nextAvatarId: string, successText: string) => {
    setUploadingPhoto(true);
    setMsg(null);
    setMsgIsError(false);
    try {
      const res = await fetch('/api/profile/me', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: authHeaders,
        body: JSON.stringify({ avatarId: nextAvatarId }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        setAvatarId(data.user.avatarId);
        onUserUpdated(data.user);
        setMsg(successText);
        setMsgIsError(false);
      } else {
        setMsg(data.error || 'Could not update profile picture.');
        setMsgIsError(true);
      }
    } catch {
      setMsg('Network error while uploading profile picture.');
      setMsgIsError(true);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleGalleryPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingPhoto(true);
    setMsg(null);
    setMsgIsError(false);
    try {
      const dataUrl = await processGalleryAvatarFile(file);
      await applyAvatarUpdate(dataUrl, 'Gallery profile picture updated.');
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Unable to process selected image.');
      setMsgIsError(true);
      setUploadingPhoto(false);
    }
  };

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setMsgIsError(false);
    try {
      const res = await fetch('/api/profile/me', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: authHeaders,
        body: JSON.stringify({ username, avatarId }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
        setMsg('Profile updated.');
        setMsgIsError(false);
      } else {
        setMsg(data.error || 'Could not update profile.');
        setMsgIsError(true);
      }
    } catch {
      setMsg('Network error while saving profile.');
      setMsgIsError(true);
    } finally {
      setSaving(false);
    }
  };

  const handleUpgrade = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setMsgIsError(false);
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'DuplicateUNO',
      },
      body: JSON.stringify({
        username,
        email: upEmail,
        password: upPassword,
        avatarId,
        upgradeGuestToken: token,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onUpgradeAccount(data.token, data.user);
      setMsg('Account registered! All progress preserved.');
      setMsgIsError(false);
    } else {
      setMsg(data.error || 'Upgrade failed.');
      setMsgIsError(true);
    }
  };

  const xpPct = Math.min(100, Math.round((user.xp / user.xpToNextLevel) * 100));
  const hasCustomPhoto = isCustomAvatarDataUrl(avatarId);

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={handleGalleryPick}
        className="hidden"
      />

      {/* Header Summary */}
      <div className="flex flex-wrap items-center gap-5 p-5 rounded-2xl bg-slate-950/75 border border-white/10">
        <div className="relative inline-block shrink-0">
          <AvatarBadge avatarId={user.avatarId} frameId={user.avatarFrame} username={user.username} size="xl" />
          <button
            type="button"
            disabled={uploadingPhoto}
            onClick={() => fileInputRef.current?.click()}
            title="Upload profile picture from gallery"
            aria-label="Upload profile picture from gallery"
            className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white border-2 border-slate-950 flex items-center justify-center shadow-lg cursor-pointer transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
          </button>
        </div>
        <div className="flex-1 min-w-[200px]">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="font-display text-xl font-bold text-white">{user.username}</h3>
            <span className="text-xs font-semibold text-amber-300">{user.rankTier} Tier</span>
            {user.isGuest && <span className="text-xs text-slate-400">· Guest Account</span>}
          </div>
          <p className="text-xs text-slate-400 font-mono-num mt-0.5">ID: {user.id}</p>

          <div className="mt-3 max-w-md">
            <div className="flex justify-between text-xs font-mono-num text-slate-300 mb-1">
              <span>Level {user.level}</span>
              <span>{user.xp} / {user.xpToNextLevel} XP</span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${xpPct}%` }} />
            </div>
          </div>
        </div>
        <div className="text-right font-mono-num">
          <p className="text-xs text-slate-400">MMR Rating</p>
          <p className="text-2xl font-bold text-white">{user.rating}</p>
        </div>
      </div>

      {/* Career Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatTile label="Games Played" value={String(user.gamesPlayed)} />
        <StatTile label="Wins / Losses" value={`${user.gamesWon} / ${user.gamesLost}`} />
        <StatTile label="Win Rate" value={`${user.winRate}%`} />
        <StatTile label="Best Streak" value={`${user.bestStreak} wins`} />
        <StatTile label="Cards Played" value={String(user.totalCardsPlayed)} />
        <StatTile label="Favorite Color" value={user.favoriteColor.toUpperCase()} />
        <StatTile label="Coins" value={String(user.coins)} />
        <StatTile label="Badges" value={`${user.achievements.length} / ${ACHIEVEMENTS_CATALOG.length}`} />
      </div>

      {/* Edit Profile & Upgrade Guest */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <form onSubmit={saveProfile} className="p-5 rounded-2xl bg-slate-950/60 border border-white/10 space-y-4">
          <h4 className="font-display font-bold text-sm text-white">Customize Profile</h4>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Display Name</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={20}
              className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="space-y-3">
            <label className="block text-xs text-slate-400">Profile Picture</label>

            <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-slate-900/80 border border-white/10">
              <AvatarBadge avatarId={avatarId} frameId={user.avatarFrame} username={username || user.username} size="md" />
              <div className="flex-1 min-w-[140px]">
                <p className="text-xs font-semibold text-white">
                  {hasCustomPhoto ? 'Custom Gallery Photo' : 'Preset Portrait'}
                </p>
                <p className="text-[11px] text-slate-400">
                  JPG, PNG, or WebP · Cropped to square automatically
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-500/40 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{uploadingPhoto ? 'Uploading...' : 'Upload from Gallery'}</span>
                </button>
                {hasCustomPhoto && (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => applyAvatarUpdate('tactician', 'Custom photo removed.')}
                    title="Remove custom photo"
                    className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <p className="text-[11px] text-slate-500 mb-2">Or pick a classic portrait</p>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                {AVATARS.map((av) => (
                  <button
                    key={av.id}
                    type="button"
                    title={av.name}
                    onClick={() => setAvatarId(av.id)}
                    className={`p-1 rounded-full cursor-pointer flex items-center justify-center transition-transform ${
                      avatarId === av.id ? 'ring-2 ring-emerald-400 scale-105' : 'opacity-70 hover:opacity-100'
                    }`}
                  >
                    <AvatarBadge avatarId={av.id} username={av.name} size="sm" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {msg && (
            <p className={`text-xs ${msgIsError ? 'text-rose-300' : 'text-emerald-300'}`}>
              {msg}
            </p>
          )}

          <button
            type="submit"
            disabled={saving || uploadingPhoto}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </form>

        {user.isGuest ? (
          <form onSubmit={handleUpgrade} className="p-5 rounded-2xl bg-slate-950/60 border border-amber-400/25 space-y-3">
            <h4 className="font-display font-bold text-sm text-amber-300">Save Your Progress</h4>
            <p className="text-xs text-slate-400">
              Link an email &amp; password to preserve your level, coins, and rank across sessions.
            </p>
            <input
              type="email"
              required
              value={upEmail}
              onChange={(e) => setUpEmail(e.target.value)}
              placeholder="Email address"
              className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
            />
            <input
              type="password"
              required
              minLength={6}
              value={upPassword}
              onChange={(e) => setUpPassword(e.target.value)}
              placeholder="Choose password (min 6 chars)"
              className="w-full rounded-xl bg-slate-900 border border-white/15 px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-bold text-slate-950 cursor-pointer"
            >
              Upgrade to Registered Account
            </button>
          </form>
        ) : (
          <div className="p-5 rounded-2xl bg-slate-950/60 border border-white/10">
            <h4 className="font-display font-bold text-sm text-white flex items-center gap-2 mb-3">
              <History className="w-4 h-4 text-emerald-400" />
              Recent Match History
            </h4>
            {history.length === 0 ? (
              <p className="text-xs text-slate-400">No completed matches recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {history.map((m) => (
                  <div key={m.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-slate-900/80">
                    <div>
                      <span className="font-semibold text-white capitalize">{m.mode}</span>
                      <span className="text-slate-400"> · Winner: {m.winnerName}</span>
                    </div>
                    <span className="font-mono-num text-slate-400">{m.durationSec}s</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className="mt-1 font-display font-bold text-base text-white font-mono-num">{value}</p>
    </div>
  );
}

export function AchievementsAndShopPanel({
  user,
  token,
  missions,
  claimingDaily = false,
  reducedMotion = false,
  onUserUpdated,
  onMissionsUpdated,
  onClaimDaily,
}: {
  user: UserProfile;
  token: string;
  missions: MissionRecord[];
  claimingDaily?: boolean;
  reducedMotion?: boolean;
  onUserUpdated: (user: UserProfile) => void;
  onMissionsUpdated: (m: MissionRecord[]) => void;
  onClaimDaily?: (claimed?: DailyRewardClaimResult) => void;
}) {
  const [tab, setTab] = useState<'rewards' | 'achievements' | 'cosmetics'>('rewards');
  const [feedback, setFeedback] = useState<string | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);
  const dailyAlreadyClaimed = user.dailyLastClaim === todayStr;

  const claimDaily = async () => {
    if (onClaimDaily) {
      onClaimDaily();
      return;
    }
    const res = await fetch('/api/rewards/daily', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'DuplicateUNO',
      },
    });
    const data = await res.json();
    if (res.ok) {
      onUserUpdated(data.user);
      setFeedback(`Day ${data.claimed.day} claimed: +${data.claimed.coins} Coins & +${data.claimed.xp} XP!`);
    } else {
      setFeedback(data.error);
    }
  };

  const claimMission = async (missionId: string) => {
    const res = await fetch('/api/missions/claim', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'DuplicateUNO',
      },
      body: JSON.stringify({ missionId }),
    });
    const data = await res.json();
    if (res.ok) {
      onUserUpdated(data.user);
      onMissionsUpdated(data.missions);
      setFeedback('Mission reward claimed!');
    }
  };

  const buyOrEquip = async (cosmeticId: string) => {
    const res = await fetch('/api/shop/purchase', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'DuplicateUNO',
      },
      body: JSON.stringify({ cosmeticId }),
    });
    const data = await res.json();
    if (res.ok) {
      onUserUpdated(data.user);
      setFeedback('Cosmetic equipped!');
    } else {
      setFeedback(data.error);
    }
  };

  const iconMap: Record<string, typeof Trophy> = {
    Trophy,
    Zap,
    Award,
    Crown,
    Star,
    Flame,
    TrendingUp,
    Sparkles,
    Globe,
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
          {([
            { id: 'rewards', label: 'Daily & Missions' },
            { id: 'achievements', label: 'Achievements' },
            { id: 'cosmetics', label: 'Cosmetics Shop' },
          ] as const).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === t.id ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 text-sm font-mono-num font-bold text-amber-300">
          <Coins className="w-4 h-4" />
          <AnimatedCoinCounter value={user.coins} suffix=" Coins" reducedMotion={reducedMotion} />
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/35 text-xs text-emerald-200">
          {feedback}
        </div>
      )}

      {tab === 'rewards' && (
        <div className="space-y-5">
          {/* 7-Day Daily Streak */}
          <div className="p-5 rounded-2xl bg-slate-950/75 border border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h4 className="font-display font-bold text-base text-white flex items-center gap-2">
                  <Gift className="w-4 h-4 text-amber-400" />
                  Daily Login Rewards
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Current Streak: {user.dailyStreak} day{user.dailyStreak === 1 ? '' : 's'} · Pack chance for bonus cosmetics
                </p>
              </div>
              <button
                type="button"
                disabled={dailyAlreadyClaimed || claimingDaily}
                onClick={claimDaily}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {dailyAlreadyClaimed
                  ? 'Claimed Today'
                  : claimingDaily
                    ? 'Opening Pack...'
                    : 'Claim Today’s Reward'}
              </button>
            </div>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
              {[75, 100, 125, 160, 200, 250, 400].map((amt, idx) => {
                const claimed = idx < user.dailyStreak;
                const isDay7 = idx === 6;
                return (
                  <div
                    key={idx}
                    className={`p-2.5 rounded-xl border text-center ${
                      claimed
                        ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-200'
                        : isDay7
                          ? 'bg-amber-500/10 border-amber-400/35 text-amber-200'
                          : 'bg-slate-900/80 border-white/10 text-slate-400'
                    }`}
                  >
                    <p className="text-[10px] font-semibold">Day {idx + 1}</p>
                    <p className="mt-1 font-mono-num text-xs font-bold text-amber-300">+{amt}</p>
                    {isDay7 && (
                      <p className="text-[9px] text-amber-300/90 mt-0.5">+ Cosmetic</p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Daily & Weekly Missions */}
          <div className="space-y-2.5">
            <h4 className="font-display font-bold text-sm text-white">Active Missions</h4>
            {missions.map((m) => {
              const ready = m.progress >= m.target && !m.claimed;
              return (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-950/70 border border-white/10"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">{m.title}</span>
                      <span className="text-[11px] text-slate-400 capitalize">· {m.period}</span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">{m.description}</p>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="w-36 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500"
                          style={{ width: `${Math.min(100, (m.progress / m.target) * 100)}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-mono-num text-slate-300">
                        {m.progress}/{m.target}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono-num text-amber-300">
                      +{m.rewardCoins} Coins · +{m.rewardXp} XP
                    </span>
                    <button
                      type="button"
                      disabled={!ready}
                      onClick={() => claimMission(m.id)}
                      className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold cursor-pointer"
                    >
                      {m.claimed ? 'Claimed' : ready ? 'Claim' : 'In Progress'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'achievements' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {ACHIEVEMENTS_CATALOG.map((ach) => {
            const unlocked = user.achievements.some((a) => a.id === ach.id);
            const IconComp = iconMap[ach.icon] ?? Trophy;
            return (
              <div
                key={ach.id}
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  unlocked
                    ? 'bg-emerald-950/35 border-emerald-500/35'
                    : 'bg-slate-950/60 border-white/10 opacity-75'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    unlocked ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-500'
                  }`}
                >
                  {unlocked ? <IconComp className="w-5 h-5" /> : <Lock className="w-4 h-4" />}
                </div>
                <div className="min-w-0">
                  <h5 className="font-display font-bold text-sm text-white">{ach.title}</h5>
                  <p className="text-xs text-slate-400 mt-0.5">{ach.description}</p>
                  <p className="text-[11px] font-mono-num text-amber-300 mt-1.5">
                    +{ach.rewardCoins} Coins · +{ach.rewardXp} XP
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'cosmetics' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {COSMETICS.map((item) => {
            const owned = user.unlockedCosmetics.includes(item.id);
            const equipped =
              user.cardBack === item.id ||
              user.avatarFrame === item.id ||
              user.tableTheme === item.id;
            return (
              <div
                key={item.id}
                className="p-4 rounded-xl bg-slate-950/75 border border-white/10 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] text-slate-400 capitalize flex items-center gap-1">
                      <Palette className="w-3 h-3" />
                      {item.category.replace('_', ' ')}
                    </span>
                    {equipped && (
                      <span className="text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                        <Check className="w-3 h-3" /> Equipped
                      </span>
                    )}
                  </div>
                  <div className={`h-14 rounded-xl border ${item.previewClass} mb-3`} />
                  <h5 className="font-display font-bold text-sm text-white">{item.name}</h5>
                  <p className="text-xs text-slate-400 mt-0.5">{item.description}</p>
                </div>

                <button
                  type="button"
                  disabled={equipped || (!owned && user.coins < item.cost)}
                  onClick={() => buyOrEquip(item.id)}
                  className={`w-full py-2 rounded-lg text-xs font-bold cursor-pointer ${
                    equipped
                      ? 'bg-slate-800 text-slate-400 cursor-default'
                      : owned
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950'
                  }`}
                >
                  {equipped ? 'Equipped' : owned ? 'Equip' : `Unlock · ${item.cost} Coins`}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SettingsModal({
  settings,
  user,
  onChange,
  onClose,
  onLogout,
}: {
  settings: GameSettings;
  user: UserProfile;
  onChange: (s: GameSettings) => void;
  onClose: () => void;
  onLogout: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[88dvh] rounded-2xl bg-slate-900 border border-white/15 flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="font-display text-lg font-bold text-white">Game Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {/* Audio */}
          <section className="space-y-3">
            <h3 className="font-display font-bold text-sm text-white">Audio, Voice &amp; Haptics</h3>
            <label className="flex items-center justify-between">
              <span className="text-slate-300">Sound Effects</span>
              <input
                type="checkbox"
                checked={settings.soundEnabled}
                onChange={(e) => onChange({ ...settings, soundEnabled: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-4">
              <span className="text-slate-300">SFX Volume</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.soundVolume}
                onChange={(e) => onChange({ ...settings, soundVolume: Number(e.target.value) })}
                className="w-40 accent-emerald-500"
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="text-slate-300">Announcer Voice Effects</span>
              <input
                type="checkbox"
                checked={settings.voiceEnabled}
                onChange={(e) => onChange({ ...settings, voiceEnabled: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-4">
              <span className="text-slate-300">Voice Volume</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.voiceVolume}
                onChange={(e) => onChange({ ...settings, voiceVolume: Number(e.target.value) })}
                className="w-40 accent-emerald-500"
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="text-slate-300">Ambient Music</span>
              <input
                type="checkbox"
                checked={settings.musicEnabled}
                onChange={(e) => onChange({ ...settings, musicEnabled: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between gap-4">
              <span className="text-slate-300">Music Volume</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.musicVolume}
                onChange={(e) => onChange({ ...settings, musicVolume: Number(e.target.value) })}
                className="w-40 accent-emerald-500"
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="text-slate-300">Device Vibration</span>
              <input
                type="checkbox"
                checked={settings.vibrationEnabled}
                onChange={(e) => onChange({ ...settings, vibrationEnabled: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
          </section>

          {/* Visuals & Accessibility */}
          <section className="space-y-3 pt-4 border-t border-white/10">
            <h3 className="font-display font-bold text-sm text-white">Display &amp; Gameplay</h3>
            <label className="flex items-center justify-between">
              <span className="text-slate-300">Highlight Playable Cards</span>
              <input
                type="checkbox"
                checked={settings.showPlayableHints}
                onChange={(e) => onChange({ ...settings, showPlayableHints: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between">
              <span className="text-slate-300">Reduced Motion</span>
              <input
                type="checkbox"
                checked={settings.reducedMotion}
                onChange={(e) => onChange({ ...settings, reducedMotion: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Animation Intensity</span>
              <select
                value={settings.animationIntensity}
                onChange={(e) =>
                  onChange({
                    ...settings,
                    animationIntensity: e.target.value as GameSettings['animationIntensity'],
                  })
                }
                className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1 text-white"
              >
                <option value="full">Full</option>
                <option value="subtle">Subtle</option>
                <option value="minimal">Minimal</option>
              </select>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-300">Language</span>
              <select
                value={settings.language}
                onChange={(e) =>
                  onChange({ ...settings, language: e.target.value as GameSettings['language'] })
                }
                className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1 text-white"
              >
                <option value="en">English</option>
                <option value="es">Español</option>
                <option value="fr">Français</option>
              </select>
            </div>
          </section>

          {/* Privacy & Account */}
          <section className="space-y-3 pt-4 border-t border-white/10">
            <h3 className="font-display font-bold text-sm text-white flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-emerald-400" />
              Privacy &amp; Account
            </h3>
            <label className="flex items-center justify-between">
              <span className="text-slate-300">Allow Friend Room Invites</span>
              <input
                type="checkbox"
                checked={settings.allowFriendInvites}
                onChange={(e) => onChange({ ...settings, allowFriendInvites: e.target.checked })}
                className="accent-emerald-500 w-4 h-4"
              />
            </label>
            <div className="flex items-center justify-between pt-2">
              <span className="text-slate-400">
                Signed in as <strong className="text-white">{user.username}</strong>
              </span>
              <button
                type="button"
                onClick={onLogout}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/35 text-rose-300 font-semibold cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
