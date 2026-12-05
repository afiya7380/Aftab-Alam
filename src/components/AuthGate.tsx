import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ArrowRight, ImagePlus, ShieldCheck, Sparkles, UserCheck, X } from 'lucide-react';
import { isCustomAvatarDataUrl } from '../shared/avatar.ts';
import { AVATARS } from '../shared/catalog.ts';
import type { UserProfile } from '../shared/types.ts';
import { processGalleryAvatarFile } from '../utils/avatarUpload.ts';
import { AvatarBadge } from './AvatarBadge.tsx';

interface AuthGateProps {
  pendingRoomCode?: string | null;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onOpenLegal: (tab: 'privacy' | 'terms') => void;
}

export function AuthGate({ pendingRoomCode, onAuthenticated, onOpenLegal }: AuthGateProps) {
  const [mode, setMode] = useState<'guest' | 'login' | 'register'>('guest');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [avatarId, setAvatarId] = useState('tactician');
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleGalleryPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingPhoto(true);
    setError(null);
    try {
      const dataUrl = await processGalleryAvatarFile(file);
      setAvatarId(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load gallery photo.');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      let url = '/api/auth/guest';
      let body: Record<string, string> = { username, avatarId };
      if (mode === 'login') {
        url = '/api/auth/login';
        body = { identifier: email || username, password };
      } else if (mode === 'register') {
        url = '/api/auth/register';
        body = { username, email, password, avatarId };
      }

      const res = await fetch(url, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'DuplicateUNO',
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
        setLoading(false);
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Unable to reach game server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#071113] text-slate-100 flex items-center justify-center p-4 sm:p-8 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(16,185,129,0.14),transparent_45%),radial-gradient(circle_at_80%_75%,rgba(217,119,6,0.12),transparent_45%)] pointer-events-none" />

      <div className="relative z-10 w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8 items-stretch">
        {/* Left Key Art Column (after sign-in on mobile so play CTA is immediately visible) */}
        <div className="order-2 lg:order-1 lg:col-span-6 rounded-2xl bg-slate-900/75 border border-white/10 p-5 sm:p-8 flex flex-col justify-between overflow-hidden">
          <div>
            <div className="flex items-center justify-between">
              <span className="font-display text-2xl font-extrabold tracking-tight text-white">
                Duplicate UNO
              </span>
              <span className="text-xs text-emerald-300 font-medium">
                108-Card Tactical Arena
              </span>
            </div>

            <h1 className="mt-6 font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight [text-wrap:balance]">
              Real-time color &amp; action card battles worldwide.
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed">
              Play authentic classic 108-card matches with friends, challenge Wild +4 bluffs, climb
              competitive ranks, or test strategies against 4-tier AI opponents.
            </p>
          </div>

          <div className="mt-5 sm:mt-6 rounded-xl overflow-hidden border border-white/10 bg-gradient-to-br from-emerald-950 via-slate-950 to-slate-900 aspect-[4/3]">
            <img
              src="/src/assets/images/uno_hero_cards_1796447171344.jpg"
              alt="Duplicate UNO colorful number and action cards fanned on emerald felt"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              Server-authoritative moves
            </span>
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-amber-400" />
              Private rooms &amp; house rules
            </span>
          </div>
        </div>

        {/* Right Sign-In Card */}
        <div className="order-1 lg:order-2 lg:col-span-6 rounded-2xl bg-slate-900/90 border border-white/10 p-5 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="lg:hidden flex items-center justify-between mb-4">
              <span className="font-display text-xl font-extrabold tracking-tight text-white">
                Duplicate UNO
              </span>
              <span className="text-xs text-emerald-300 font-medium">
                108-Card Arena
              </span>
            </div>
            {pendingRoomCode && (
              <div className="mb-4 px-4 py-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/35 text-xs text-emerald-200">
                Joining Room <strong className="font-mono-num">{pendingRoomCode}</strong> — choose a profile below to enter.
              </div>
            )}

            {/* Mode Segmented Tabs */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-950 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setMode('guest');
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'guest' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Guest Play
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'login' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  mode === 'register' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Register
              </button>
            </div>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {mode !== 'login' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    {mode === 'guest' ? 'Nickname (optional)' : 'Username'}
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={mode === 'guest' ? 'Leave blank for auto-name' : 'e.g. AceTactician'}
                    maxLength={20}
                    required={mode === 'register'}
                    className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {mode === 'login' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email or Username
                  </label>
                  <input
                    type="text"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {mode === 'register' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    required
                    className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {mode !== 'guest' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Password
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    minLength={6}
                    required
                    className="w-full rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              )}

              {mode !== 'login' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-medium text-slate-300">
                      Select Avatar
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleGalleryPick}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={processingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{processingPhoto ? 'Processing...' : 'Choose from Gallery'}</span>
                    </button>
                  </div>

                  {isCustomAvatarDataUrl(avatarId) && (
                    <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-emerald-950/45 border border-emerald-500/35">
                      <div className="flex items-center gap-2.5">
                        <AvatarBadge avatarId={avatarId} username={username || 'Player'} size="sm" />
                        <span className="text-xs font-medium text-emerald-200">
                          Gallery photo selected
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setAvatarId('tactician')}
                        className="p-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                        title="Use preset portrait instead"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                    {AVATARS.map((av) => (
                      <button
                        key={av.id}
                        type="button"
                        onClick={() => setAvatarId(av.id)}
                        className={`p-1 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                          avatarId === av.id
                            ? 'ring-2 ring-emerald-400 scale-105 bg-emerald-500/15'
                            : 'opacity-70 hover:opacity-100'
                        }`}
                        title={av.name}
                      >
                        <AvatarBadge avatarId={av.id} username={av.name} size="sm" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <div className="px-3.5 py-2.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-display font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition-colors"
              >
                <UserCheck className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Connecting...'
                    : mode === 'guest'
                      ? 'Enter Arena as Guest'
                      : mode === 'login'
                        ? 'Sign In & Play'
                        : 'Create Account & Play'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-white/10 flex items-center justify-between text-xs text-slate-500">
            <span>Virtual coins &amp; ranks only</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onOpenLegal('privacy')}
                className="hover:text-slate-300 cursor-pointer"
              >
                Privacy
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal('terms')}
                className="hover:text-slate-300 cursor-pointer"
              >
                Terms
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
