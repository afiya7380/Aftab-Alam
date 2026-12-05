import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  Bot,
  Coins,
  Cpu,
  Gift,
  Globe,
  KeyRound,
  PlusCircle,
  Settings as SettingsIcon,
  Shield,
  Sparkles,
  Swords,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { ACHIEVEMENTS_CATALOG, DEFAULT_SETTINGS } from './shared/catalog.ts';
import { CLASSIC_RULES } from './shared/types.ts';
import type {
  BotDifficulty,
  CardColor,
  ChatMessage,
  ClientGameState,
  DailyRewardClaimResult,
  EmoteEvent,
  FriendRecord,
  GameSettings,
  HouseRules,
  LeaderboardEntry,
  MatchHistoryRecord,
  MissionRecord,
  RoomInvite,
  UserProfile,
} from './shared/types.ts';
import {
  createLocalMatch,
  getAutomatedLocalActorId,
  localCallUno,
  localCatchUno,
  localChallengeWd4,
  localDrawCard,
  localKeepDrawn,
  localPlayCard,
  localSevenSwap,
  localToggleAutoPlay,
  reconcileLocalWithServerState,
  stepLocalAiTurn,
  syncLocalMatchWithServer,
  type LocalGameSession,
  type LocalPlayerConfig,
} from './utils/localEngine.ts';
import { soundEngine } from './utils/sound.ts';
import { AnimatedCoinCounter } from './components/AnimatedCoinCounter.tsx';
import { AuthGate } from './components/AuthGate.tsx';
import { AvatarBadge } from './components/AvatarBadge.tsx';
import { DailyRewardModal } from './components/DailyRewardModal.tsx';
import { GameTable } from './components/GameTable.tsx';
import { LobbyView } from './components/LobbyView.tsx';
import { RulesModal } from './components/RulesModal.tsx';
import {
  AchievementsAndShopPanel,
  FriendsPanel,
  LeaderboardPanel,
  ProfilePanel,
  SettingsModal,
} from './components/SecondaryViews.tsx';

type NavTab = 'play' | 'leaderboards' | 'friends' | 'rewards' | 'profile';

interface ToastNotification {
  id: string;
  title: string;
  message: string;
}

const VALID_TABS: NavTab[] = ['play', 'leaderboards', 'friends', 'rewards', 'profile'];
const TAB_STORAGE_KEY = 'du_active_tab';
const LOCAL_SESSION_STORAGE_KEY = 'du_local_session';
const SETTINGS_STORAGE_KEY = 'du_settings';

function getInitialTab(): NavTab {
  try {
    const hash = window.location.hash.replace(/^#\/?/, '').trim() as NavTab;
    if (VALID_TABS.includes(hash)) return hash;
    const saved = window.sessionStorage.getItem(TAB_STORAGE_KEY) as NavTab | null;
    if (saved && VALID_TABS.includes(saved)) return saved;
  } catch {
    // ignore storage errors
  }
  return 'play';
}

function getInitialSettings(): GameSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

function getStoredLocalSession(): LocalGameSession | null {
  try {
    const raw = window.sessionStorage.getItem(LOCAL_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalGameSession;
    if (parsed && parsed.state && Array.isArray(parsed.players)) {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<GameSettings>(getInitialSettings);

  const [activeTab, setActiveTab] = useState<NavTab>(getInitialTab);
  const [wsConnected, setWsConnected] = useState(false);
  const [onlineStats, setOnlineStats] = useState({ onlinePlayers: 0, activeMatches: 0, queueCount: 0 });
  const [gameState, setGameState] = useState<ClientGameState | null>(null);
  const [localSession, setLocalSession] = useState<LocalGameSession | null>(null);

  // Matchmaking & Setup Modals
  const [quickMatchSize, setQuickMatchSize] = useState<2 | 3 | 4>(4);
  const [queueStatus, setQueueStatus] = useState<{ inQueue: boolean; queueSize: number; targetSize: number }>({
    inQueue: false,
    queueSize: 0,
    targetSize: 4,
  });
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);
  const [botSetupOpen, setBotSetupOpen] = useState(false);
  const [botCount, setBotCount] = useState<1 | 2 | 3>(3);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('medium');
  const [botUseHouseRules, setBotUseHouseRules] = useState(false);
  const [localSetupOpen, setLocalSetupOpen] = useState(false);
  const [localNames, setLocalNames] = useState<string[]>(['Player 1', 'Player 2']);
  const [localSeatBots, setLocalSeatBots] = useState<boolean[]>([false, false, false, false]);
  const [localBotDifficulty, setLocalBotDifficulty] = useState<BotDifficulty>('hard');
  const [localPlayerCount, setLocalPlayerCount] = useState<2 | 3 | 4>(2);

  // Overlays & Secondary Data
  const [rulesModalTab, setRulesModalTab] = useState<'howto' | 'privacy' | 'terms' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [dailyClaimResult, setDailyClaimResult] = useState<DailyRewardClaimResult | null>(null);
  const [claimingDaily, setClaimingDaily] = useState(false);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [activeEmotes, setActiveEmotes] = useState<EmoteEvent[]>([]);

  // Data collections
  const [leaderboardEntries, setLeaderboardEntries] = useState<LeaderboardEntry[]>([]);
  const [lbScope, setLbScope] = useState<'global' | 'friends'>('global');
  const [lbTimeframe, setLbTimeframe] = useState<'all' | 'weekly' | 'monthly'>('all');
  const [lbLoading, setLbLoading] = useState(false);
  const [friends, setFriends] = useState<FriendRecord[]>([]);
  const [invites, setInvites] = useState<RoomInvite[]>([]);
  const [missions, setMissions] = useState<MissionRecord[]>([]);
  const [matchHistory, setMatchHistory] = useState<MatchHistoryRecord[]>([]);

  const [pendingDeepLinkCode, setPendingDeepLinkCode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.trim().toUpperCase() : null;
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const pushToast = useCallback((title: string, message: string) => {
    const id = `tst_${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Sync SoundEngine & persist non-credential preferences
  useEffect(() => {
    soundEngine.updateSettings(settings);
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  // Persist current tab across refresh (via sessionStorage + hash without losing ?room= query)
  useEffect(() => {
    try {
      window.sessionStorage.setItem(TAB_STORAGE_KEY, activeTab);
      const search = window.location.search || '';
      const targetUrl = `${window.location.pathname}${search}#${activeTab}`;
      window.history.replaceState({}, '', targetUrl);
    } catch {
      // ignore
    }
  }, [activeTab]);

  // Persist local pass-and-play game state across refresh
  useEffect(() => {
    try {
      if (localSession) {
        window.sessionStorage.setItem(LOCAL_SESSION_STORAGE_KEY, JSON.stringify(localSession));
      } else {
        window.sessionStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, [localSession]);

  // Restore session on initial mount / page refresh from HttpOnly session cookie
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/auth/session', {
          credentials: 'same-origin',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.authenticated && data.token && data.user) {
          setToken(data.token);
          setUser(data.user);
          if (data.activeGameState) {
            setGameState(data.activeGameState);
            setLocalSession((prev) => reconcileLocalWithServerState(prev, data.activeGameState));
          } else {
            const restoredLocal = getStoredLocalSession();
            if (restoredLocal) setLocalSession(restoredLocal);
          }
        }
      } catch {
        // stay on auth gate if server unreachable
      } finally {
        if (!cancelled) setAuthChecking(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const fetchProfile = useCallback(async (authToken: string) => {
    const res = await fetch('/api/profile/me', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      const data = await res.json();
      setUser(data.user);
    }
  }, []);

  const fetchSocial = useCallback(async (authToken: string) => {
    const res = await fetch('/api/friends', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      const data = await res.json();
      setFriends(data.friends || []);
      setInvites(data.invites || []);
    }
  }, []);

  const fetchMissions = useCallback(async (authToken: string) => {
    const res = await fetch('/api/missions', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      const data = await res.json();
      setMissions(data.missions || []);
    }
  }, []);

  const fetchMatchHistory = useCallback(async (authToken: string) => {
    const res = await fetch('/api/matches/history', {
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      const data = await res.json();
      setMatchHistory(data.history || []);
    }
  }, []);

  const fetchLeaderboard = useCallback(
    async (authToken: string, scope: 'global' | 'friends', timeframe: 'all' | 'weekly' | 'monthly') => {
      setLbLoading(true);
      try {
        const res = await fetch(`/api/leaderboard?scope=${scope}&timeframe=${timeframe}`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok) {
          const data = await res.json();
          setLeaderboardEntries(data.entries || []);
        }
      } finally {
        setLbLoading(false);
      }
    },
    []
  );

  // Send WS helper
  const sendWs = useCallback((payload: unknown) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    } else {
      pushToast('Connection', 'Reconnecting to game server...');
    }
  }, [pushToast]);

  // WebSocket lifecycle with auto-reconnect
  useEffect(() => {
    if (!token) return;
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (evt) => {
        try {
          const data = JSON.parse(evt.data);
          switch (data.type) {
            case 'connected':
            case 'online_stats':
              if (data.onlineStats) setOnlineStats(data.onlineStats);
              break;
            case 'queue_status':
              setQueueStatus({
                inQueue: Boolean(data.inQueue),
                queueSize: data.queueSize ?? 0,
                targetSize: data.targetSize ?? 4,
              });
              break;
            case 'game_state':
              setQueueStatus({ inQueue: false, queueSize: 0, targetSize: 4 });
              setGameState(data.state);
              setLocalSession((prev) => reconcileLocalWithServerState(prev, data.state));
              if (data.state?.status === 'finished') {
                fetchProfile(token);
                fetchMissions(token);
                fetchMatchHistory(token);
              }
              break;
            case 'room_left':
              setGameState(null);
              setChatMessages([]);
              fetchProfile(token);
              break;
            case 'chat_message':
              if (data.message) {
                setChatMessages((prev) => [...prev.slice(-60), data.message]);
              }
              break;
            case 'emote_event':
              if (data.emote) {
                setActiveEmotes((prev) => [...prev, data.emote]);
                setTimeout(() => {
                  setActiveEmotes((prev) => prev.filter((e) => e.id !== data.emote.id));
                }, 2600);
              }
              break;
            case 'room_invite':
              if (data.invite) {
                setInvites((prev) => [data.invite, ...prev]);
                pushToast('Room Invite', `${data.invite.fromUsername} invited you to ${data.invite.roomCode}`);
              }
              break;
            case 'notification':
              pushToast(data.title || 'Alert', data.message || '');
              fetchSocial(token);
              break;
            case 'error':
              pushToast('Action Denied', data.message || 'Invalid move.');
              break;
            case 'auth_error':
              setToken(null);
              setUser(null);
              setGameState(null);
              break;
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!unmounted) {
          reconnectTimerRef.current = setTimeout(connect, 2200);
        }
      };
    };

    connect();
    const hb = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20000);

    return () => {
      unmounted = true;
      clearInterval(hb);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [token, fetchProfile, fetchMissions, fetchMatchHistory, fetchSocial, pushToast]);

  // Initial data load after sign-in
  useEffect(() => {
    if (!token) return;
    fetchSocial(token);
    fetchMissions(token);
    fetchMatchHistory(token);
    fetchLeaderboard(token, lbScope, lbTimeframe);
  }, [token, fetchSocial, fetchMissions, fetchMatchHistory, fetchLeaderboard, lbScope, lbTimeframe]);

  // Auto-join room from URL query ?room=CODE once socket connects
  useEffect(() => {
    if (token && wsConnected && pendingDeepLinkCode) {
      sendWs({ type: 'join_room', roomCode: pendingDeepLinkCode, asSpectator: false });
      setPendingDeepLinkCode(null);
      window.history.replaceState({}, '', '/');
    }
  }, [token, wsConnected, pendingDeepLinkCode, sendWs]);

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'DuplicateUNO',
        },
      }).catch(() => {});
    }
    try {
      window.sessionStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
      window.sessionStorage.removeItem(TAB_STORAGE_KEY);
      window.history.replaceState({}, '', '/');
    } catch {
      // ignore
    }
    setSettingsOpen(false);
    setGameState(null);
    setLocalSession(null);
    setToken(null);
    setUser(null);
  };

  const handleStartLocalMatch = () => {
    const configs: LocalPlayerConfig[] = Array.from({ length: localPlayerCount }).map((_, idx) => {
      const isBot = idx > 0 && Boolean(localSeatBots[idx]);
      const defaultName =
        idx === 0 && user ? user.username : isBot ? `AI Bot ${idx}` : `Player ${idx + 1}`;
      return {
        name: localNames[idx]?.trim() || defaultName,
        isBot,
        botDifficulty: isBot ? localBotDifficulty : undefined,
      };
    });
    const session = createLocalMatch({
      playerNames: configs.map((c) => c.name),
      playerConfigs: configs,
      rules: CLASSIC_RULES,
      hostAvatarId: user?.avatarId ?? 'tactician',
    });
    setLocalSession(session);
    setLocalSetupOpen(false);
  };

  const handleLocalCompleteSync = useCallback(
    async (finishedSession: LocalGameSession) => {
      if (!token || !finishedSession.state.roundSummary || finishedSession.syncedToServer) return;
      const result = await syncLocalMatchWithServer(finishedSession, token, user?.username);
      if (result.ok) {
        setLocalSession((prev) =>
          prev && prev.matchId === finishedSession.matchId ? { ...prev, syncedToServer: true } : prev
        );
        if (result.user) {
          setUser(result.user);
        }
        fetchMissions(token);
        fetchMatchHistory(token);
        if (!result.alreadySynced && result.newlyUnlocked && result.newlyUnlocked.length > 0) {
          const names = result.newlyUnlocked.map(
            (id) => ACHIEVEMENTS_CATALOG.find((a) => a.id === id)?.title ?? id
          );
          pushToast('Achievement Unlocked!', names.join(', '));
        }
      }
    },
    [token, user?.username, fetchMissions, fetchMatchHistory, pushToast]
  );

  // Automated AI & Auto-Play turn execution for local tables
  useEffect(() => {
    if (!localSession || localSession.state.status !== 'playing' || localSession.privacyCurtainOpen) {
      return;
    }
    const automatedActorId = getAutomatedLocalActorId(localSession);
    if (!automatedActorId) return;

    const timer = setTimeout(() => {
      setLocalSession((prev) => {
        if (!prev || prev.state.status !== 'playing' || prev.privacyCurtainOpen) return prev;
        const next = stepLocalAiTurn(prev);
        if (next.state.status === 'finished' && !next.syncedToServer) {
          void handleLocalCompleteSync(next);
        }
        return next;
      });
    }, 650);

    return () => clearTimeout(timer);
  }, [localSession, handleLocalCompleteSync]);

  const handleReportPlayer = async (targetId: string, reason: string) => {
    if (!token) return;
    const res = await fetch('/api/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ targetId, reason, roomId: gameState?.roomId }),
    });
    if (res.ok) {
      pushToast('Report Submitted', 'Thank you — our fair-play log has recorded this report.');
    }
  };

  const handleClaimDaily = async () => {
    if (!token || claimingDaily) return;
    setClaimingDaily(true);
    try {
      const res = await fetch('/api/rewards/daily', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Authorization: `Bearer ${token}`,
          'X-Requested-With': 'DuplicateUNO',
        },
      });
      const data = await res.json();
      if (res.ok && data.user && data.claimed) {
        setUser(data.user);
        setDailyClaimResult(data.claimed);
      } else {
        pushToast('Daily Reward', data.error || 'Daily reward already claimed today.');
      }
    } catch {
      pushToast('Daily Reward', 'Unable to claim daily reward right now.');
    } finally {
      setClaimingDaily(false);
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-dvh w-full bg-[#071113] text-slate-100 flex flex-col items-center justify-center p-6">
        <div className="w-10 h-10 rounded-full border-2 border-emerald-400 border-t-transparent animate-spin" />
        <p className="mt-4 font-display text-lg font-bold tracking-tight text-white">
          Duplicate UNO
        </p>
        <p className="mt-1 text-xs text-slate-400">Restoring your session...</p>
      </div>
    );
  }

  // Unauthenticated gate
  if (!token || !user) {
    return (
      <>
        <AuthGate
          pendingRoomCode={pendingDeepLinkCode}
          onAuthenticated={(tok, usr) => {
            setToken(tok);
            setUser(usr);
          }}
          onOpenLegal={(tab) => setRulesModalTab(tab)}
        />
        {rulesModalTab && (
          <RulesModal initialTab={rulesModalTab} onClose={() => setRulesModalTab(null)} />
        )}
      </>
    );
  }

  // Active Local Pass & Play Table
  if (localSession) {
    const localHumans = localSession.players.filter((p) => !p.isBot);
    const localViewerId =
      localHumans.length === 1
        ? localHumans[0].id
        : localSession.players[localSession.state.currentTurnIndex]?.id ?? 'local_0';

    return (
      <>
        <GameTable
          state={localSession.state}
          currentUserId={localViewerId}
          tableTheme={user.tableTheme}
          cardBack={user.cardBack}
          settings={settings}
          chatMessages={[]}
          activeEmotes={[]}
          localPrivacyCurtain={localSession.privacyCurtainOpen}
          onRevealLocalHand={() =>
            setLocalSession((prev) => (prev ? { ...prev, privacyCurtainOpen: false } : null))
          }
          onPlayCard={(cardId, chosenColor) => {
            const activePlayer = localSession.players[localSession.state.currentTurnIndex];
            const actorId =
              localHumans.length === 1 && !activePlayer?.isBot
                ? localHumans[0].id
                : activePlayer?.id ?? localViewerId;
            if (!actorId) return;
            const next = localPlayCard(localSession, actorId, cardId, chosenColor);
            setLocalSession(next);
            if (next.state.status === 'finished' && !next.syncedToServer) {
              void handleLocalCompleteSync(next);
            }
          }}
          onDrawCard={() => setLocalSession((prev) => (prev ? localDrawCard(prev) : null))}
          onKeepDrawnCard={() => setLocalSession((prev) => (prev ? localKeepDrawn(prev) : null))}
          onChallengeWd4={(ch) =>
            setLocalSession((prev) => (prev ? localChallengeWd4(prev, ch) : null))
          }
          onSevenSwap={(targetId) =>
            setLocalSession((prev) => (prev ? localSevenSwap(prev, targetId) : null))
          }
          onCallUno={() =>
            setLocalSession((prev) => (prev ? localCallUno(prev, localViewerId) : null))
          }
          onCatchUno={(targetId) =>
            setLocalSession((prev) => (prev ? localCatchUno(prev, localViewerId, targetId) : null))
          }
          onToggleAutoPlay={() =>
            setLocalSession((prev) => (prev ? localToggleAutoPlay(prev, localViewerId) : null))
          }
          onSendChat={() => {}}
          onSendEmote={() => {}}
          onRematch={handleStartLocalMatch}
          onLeave={() => setLocalSession(null)}
          onToggleSound={() => setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }))}
          onToggleVoice={() => setSettings((s) => ({ ...s, voiceEnabled: !s.voiceEnabled }))}
          onOpenSettings={() => setSettingsOpen(true)}
          onReportPlayer={() => {}}
        />
        {settingsOpen && (
          <SettingsModal
            settings={settings}
            user={user}
            onChange={setSettings}
            onClose={() => setSettingsOpen(false)}
            onLogout={handleLogout}
          />
        )}
      </>
    );
  }

  // Active Online / Bot Lobby or Table
  if (gameState) {
    if (gameState.status === 'lobby') {
      return (
        <>
          <LobbyView
            state={gameState}
            currentUserId={user.id}
            friends={friends}
            onToggleReady={() => sendWs({ type: 'toggle_ready' })}
            onUpdateRules={(rules, maxPlayers) =>
              sendWs({ type: 'update_rules', rules, maxPlayers })
            }
            onKickPlayer={(targetId) => sendWs({ type: 'kick_player', targetId })}
            onStartGame={() => sendWs({ type: 'start_game' })}
            onLeave={() => sendWs({ type: 'leave_room' })}
            onInviteFriend={async (friendId, code) => {
              await fetch('/api/friends/invite', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ targetId: friendId, roomCode: code }),
              });
              pushToast('Invite Sent', 'Friend notified.');
            }}
          />
          <ToastContainer toasts={toasts} />
        </>
      );
    }

    return (
      <>
        <GameTable
          state={gameState}
          currentUserId={user.id}
          tableTheme={user.tableTheme}
          cardBack={user.cardBack}
          settings={settings}
          chatMessages={chatMessages}
          activeEmotes={activeEmotes}
          onPlayCard={(cardId, chosenColor) =>
            sendWs({ type: 'play_card', cardId, chosenColor })
          }
          onDrawCard={() => sendWs({ type: 'draw_card' })}
          onKeepDrawnCard={() => sendWs({ type: 'keep_drawn_card' })}
          onChallengeWd4={(challenge) => sendWs({ type: 'challenge_wd4', challenge })}
          onSevenSwap={(targetId) => sendWs({ type: 'seven_swap', targetId })}
          onCallUno={() => sendWs({ type: 'call_uno' })}
          onCatchUno={(targetId) => sendWs({ type: 'catch_uno', targetId })}
          onSendChat={(text, isQuickChat) => sendWs({ type: 'chat', text, isQuickChat })}
          onSendEmote={(emoteId) => sendWs({ type: 'emote', emoteId })}
          onRematch={() => sendWs({ type: 'rematch' })}
          onLeave={() => sendWs({ type: 'leave_room' })}
          onToggleSound={() => setSettings((s) => ({ ...s, soundEnabled: !s.soundEnabled }))}
          onToggleVoice={() => setSettings((s) => ({ ...s, voiceEnabled: !s.voiceEnabled }))}
          onToggleAutoPlay={() => sendWs({ type: 'toggle_auto_play' })}
          onOpenSettings={() => setSettingsOpen(true)}
          onReportPlayer={handleReportPlayer}
        />
        {settingsOpen && (
          <SettingsModal
            settings={settings}
            user={user}
            onChange={setSettings}
            onClose={() => setSettingsOpen(false)}
            onLogout={handleLogout}
          />
        )}
        <ToastContainer toasts={toasts} />
      </>
    );
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const dailyReady = user.dailyLastClaim !== todayStr;
  const incomingRequestsCount = friends.filter((f) => f.status === 'pending_incoming').length;
  const notificationCount = invites.length + incomingRequestsCount + (dailyReady ? 1 : 0);

  return (
    <div className="min-h-dvh bg-[#071113] text-slate-100 flex flex-col">
      {/* Top Bar Contract: Brand — 5 single-line nav links — 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-slate-950/85 backdrop-blur-md border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('play')}
            className="font-display text-xl font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            Duplicate UNO
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                { id: 'play', label: 'Arena' },
                { id: 'leaderboards', label: 'Leaderboards' },
                { id: 'friends', label: 'Friends' },
                { id: 'rewards', label: 'Rewards' },
                { id: 'profile', label: 'Profile' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  soundEngine.click();
                  setActiveTab(item.id);
                }}
                className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                  activeTab === item.id
                    ? 'text-white border-b-2 border-emerald-400 font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => sendWs({ type: 'quick_match', maxPlayers: quickMatchSize })}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Quick Match
            </button>
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <div className="md:hidden flex items-center justify-around border-t border-white/5 px-2 py-1.5 bg-slate-950">
          {(
            [
              { id: 'play', label: 'Arena' },
              { id: 'leaderboards', label: 'Ranks' },
              { id: 'friends', label: 'Friends' },
              { id: 'rewards', label: 'Rewards' },
              { id: 'profile', label: 'Profile' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                activeTab === item.id ? 'bg-emerald-600/20 text-emerald-300' : 'text-slate-400'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8">
        {/* Player Status Strip */}
        <section className="flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl bg-slate-900/75 border border-white/10">
          <div className="flex items-center gap-3.5 min-w-0">
            <AvatarBadge
              avatarId={user.avatarId}
              frameId={user.avatarFrame}
              username={user.username}
              size="md"
              showOnlineDot
              isOnline={wsConnected}
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display font-bold text-base sm:text-lg text-white truncate">
                  {user.username}
                </h2>
                <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">
                  · {user.rankTier}
                </span>
              </div>
              <div className="flex items-center gap-2.5 text-xs text-slate-400 font-mono-num">
                <span>Lvl {user.level}</span>
                <span aria-hidden="true">·</span>
                <span>{user.xp}/{user.xpToNextLevel} XP</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-semibold flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5" />
                  <AnimatedCoinCounter value={user.coins} reducedMotion={settings.reducedMotion} />
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="text-xs text-slate-400 font-mono-num hidden sm:block">
              <span>{onlineStats.onlinePlayers} online</span>
              <span aria-hidden="true"> · </span>
              <span>{onlineStats.activeMatches} live tables</span>
            </div>

            {dailyReady && (
              <button
                type="button"
                disabled={claimingDaily}
                onClick={handleClaimDaily}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-50 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Gift className="w-3.5 h-3.5" />
                {claimingDaily ? 'Opening...' : 'Claim Daily Reward'}
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setNotificationsOpen((v) => !v)}
                aria-label="Notifications"
                className="relative p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {notificationCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-[10px] font-bold text-white flex items-center justify-center">
                    {notificationCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded-xl bg-slate-900 border border-white/15 shadow-2xl p-3 z-40 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-white pb-1 border-b border-white/10">
                    <span>Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotificationsOpen(false)}
                      className="text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {notificationCount === 0 ? (
                    <p className="text-xs text-slate-400 py-3 text-center">All caught up!</p>
                  ) : (
                    <>
                      {dailyReady && (
                        <button
                          type="button"
                          onClick={() => {
                            setNotificationsOpen(false);
                            handleClaimDaily();
                          }}
                          className="w-full text-left p-2 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-xs text-amber-200 cursor-pointer"
                        >
                          Daily login pack ready to open!
                        </button>
                      )}
                      {invites.map((inv) => (
                        <div key={inv.id} className="p-2 rounded-lg bg-white/5 text-xs flex items-center justify-between gap-2">
                          <span className="text-slate-200 truncate">
                            Invite from <strong>{inv.fromUsername}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setNotificationsOpen(false);
                              sendWs({ type: 'join_room', roomCode: inv.roomCode });
                            }}
                            className="px-2 py-1 rounded bg-emerald-600 text-white font-semibold cursor-pointer shrink-0"
                          >
                            Join
                          </button>
                        </div>
                      ))}
                      {incomingRequestsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setNotificationsOpen(false);
                            setActiveTab('friends');
                          }}
                          className="w-full text-left p-2 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-sky-300 cursor-pointer"
                        >
                          {incomingRequestsCount} pending friend request{incomingRequestsCount > 1 ? 's' : ''}
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setRulesModalTab('howto')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <BookOpen className="w-3.5 h-3.5" />
              How to Play
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open Settings"
              className="p-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 cursor-pointer"
            >
              <SettingsIcon className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Active Tab Views */}
        {activeTab === 'play' && (
          <div className="space-y-8">
            {/* Hero Online Matchmaking + Private Room Grid */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              {/* Primary Focal Card: Play Online & Quick Match */}
              <div className="lg:col-span-7 rounded-2xl bg-slate-900/85 border border-white/10 p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                  <div className="sm:col-span-7 space-y-4">
                    <p className="text-xs font-semibold text-emerald-400">
                      Real-Time Global Matchmaking
                    </p>
                    <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white leading-tight [text-wrap:balance]">
                      Challenge real players in ranked classic matches.
                    </h1>
                    <p className="text-sm text-slate-300 leading-relaxed">
                      Server-validated 108-card rules, live Wild +4 challenges, and automatic reconnection.
                    </p>
                  </div>
                  <div className="sm:col-span-5 rounded-xl overflow-hidden border border-white/10 aspect-[4/3] bg-gradient-to-br from-emerald-950 via-slate-950 to-slate-900">
                    <img
                      src="/src/assets/images/uno_hero_cards_1796447171344.jpg"
                      alt="Duplicate UNO colorful number and action cards"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                </div>

                {queueStatus.inQueue ? (
                  <div className="mt-6 p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="font-display font-bold text-white text-sm">
                        Searching for {queueStatus.targetSize}-Player Match...
                      </p>
                      <p className="text-xs text-emerald-200 font-mono-num mt-0.5">
                        {queueStatus.queueSize} / {queueStatus.targetSize} players in queue — match starts automatically
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => sendWs({ type: 'cancel_quick_match' })}
                      className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
                    >
                      Cancel Search
                    </button>
                  </div>
                ) : (
                  <div className="mt-6 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-400">Table Size:</span>
                      {([2, 3, 4] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setQuickMatchSize(sz)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-mono-num font-bold cursor-pointer ${
                            quickMatchSize === sz
                              ? 'bg-white text-slate-950'
                              : 'bg-slate-950 text-slate-400 hover:text-white border border-white/10'
                          }`}
                        >
                          {sz} Players
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.click();
                        sendWs({ type: 'quick_match', maxPlayers: quickMatchSize });
                      }}
                      className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-sm flex items-center gap-2 shadow-lg cursor-pointer"
                    >
                      <Globe className="w-4 h-4" />
                      Play Online ({quickMatchSize}P)
                    </button>
                  </div>
                )}
              </div>

              {/* Private Rooms: Create & Join */}
              <div className="lg:col-span-5 rounded-2xl bg-slate-900/85 border border-white/10 p-6 flex flex-col justify-between space-y-5">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">Play With Friends</h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Host a private table with custom house rules or join an existing match by room code.
                  </p>

                  <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        soundEngine.click();
                        sendWs({ type: 'create_private_room', maxPlayers: 4, rules: CLASSIC_RULES });
                      }}
                      className="p-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <PlusCircle className="w-4 h-4" />
                      Create Private Room
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('friends')}
                      className="p-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-display font-bold text-sm flex items-center justify-center gap-2 border border-white/10 cursor-pointer"
                    >
                      <Users className="w-4 h-4 text-sky-400" />
                      Friends &amp; Invites
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!joinCodeInput.trim()) return;
                    sendWs({
                      type: 'join_room',
                      roomCode: joinCodeInput.trim().toUpperCase(),
                      asSpectator: joinAsSpectator,
                    });
                  }}
                  className="pt-4 border-t border-white/10 space-y-3"
                >
                  <label className="block text-xs font-semibold text-slate-300">
                    Join Room by Code
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={joinCodeInput}
                      onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                      placeholder="e.g. K7M4P2"
                      maxLength={8}
                      className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2.5 text-sm font-mono-num uppercase text-white focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Join
                    </button>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={joinAsSpectator}
                      onChange={(e) => setJoinAsSpectator(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <span>Join as Spectator (watch live table)</span>
                  </label>
                </form>
              </div>
            </section>

            {/* Offline / Solo / Local Modes Row */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <ModeCard
                icon={Bot}
                title="Play Against Bots"
                description="1 to 3 strategic AI opponents across Easy, Medium, Hard & Expert tiers."
                cta="Configure Bot Match"
                onClick={() => setBotSetupOpen(true)}
              />
              <ModeCard
                icon={Swords}
                title="Local Multiplayer"
                description="2–4 players pass-and-play on one device with automatic privacy screens."
                cta="Setup Local Table"
                onClick={() => setLocalSetupOpen(true)}
              />
              <ModeCard
                icon={Cpu}
                title="Practice Mode"
                description="Unranked classic warm-up match with zero rating risk."
                cta="Start Practice"
                onClick={() =>
                  sendWs({
                    type: 'start_bot_match',
                    mode: 'practice',
                    botCount: 2,
                    difficulty: 'medium',
                    rules: CLASSIC_RULES,
                  })
                }
              />
              <ModeCard
                icon={Trophy}
                title="Achievements & Shop"
                description="Unlock badges, claim daily login coins, and customize card backs."
                cta="Open Rewards"
                onClick={() => setActiveTab('rewards')}
              />
            </section>
          </div>
        )}

        {activeTab === 'leaderboards' && (
          <section className="rounded-2xl bg-slate-900/80 border border-white/10 p-6">
            <h2 className="font-display text-xl font-bold text-white mb-4">Competitive Leaderboards</h2>
            <LeaderboardPanel
              entries={leaderboardEntries}
              scope={lbScope}
              timeframe={lbTimeframe}
              loading={lbLoading}
              onScopeChange={setLbScope}
              onTimeframeChange={setLbTimeframe}
            />
          </section>
        )}

        {activeTab === 'friends' && (
          <section className="rounded-2xl bg-slate-900/80 border border-white/10 p-6">
            <h2 className="font-display text-xl font-bold text-white mb-4">Friends &amp; Social</h2>
            <FriendsPanel
              token={token}
              friends={friends}
              invites={invites}
              activeRoomCode={null}
              onRefresh={() => fetchSocial(token)}
              onJoinRoom={(code) => sendWs({ type: 'join_room', roomCode: code })}
              onInviteToRoom={() => {}}
            />
          </section>
        )}

        {activeTab === 'rewards' && (
          <section className="rounded-2xl bg-slate-900/80 border border-white/10 p-6">
            <h2 className="font-display text-xl font-bold text-white mb-4">
              Daily Rewards, Achievements &amp; Cosmetics
            </h2>
            <AchievementsAndShopPanel
              user={user}
              token={token}
              missions={missions}
              claimingDaily={claimingDaily}
              reducedMotion={settings.reducedMotion}
              onUserUpdated={setUser}
              onMissionsUpdated={setMissions}
              onClaimDaily={handleClaimDaily}
            />
          </section>
        )}

        {activeTab === 'profile' && (
          <section className="rounded-2xl bg-slate-900/80 border border-white/10 p-6">
            <h2 className="font-display text-xl font-bold text-white mb-4">Player Profile &amp; Career</h2>
            <ProfilePanel
              user={user}
              token={token}
              history={matchHistory}
              onUserUpdated={setUser}
              onUpgradeAccount={(newTok, newUsr) => {
                setToken(newTok);
                setUser(newUsr);
              }}
            />
          </section>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-white/10 py-4 px-6 text-xs text-slate-500">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <span>Duplicate UNO · Virtual Rewards Only</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setRulesModalTab('howto')}
              className="hover:text-slate-300 cursor-pointer"
            >
              Rules &amp; Guide
            </button>
            <button
              type="button"
              onClick={() => setRulesModalTab('privacy')}
              className="hover:text-slate-300 cursor-pointer"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setRulesModalTab('terms')}
              className="hover:text-slate-300 cursor-pointer"
            >
              Terms of Service
            </button>
          </div>
        </div>
      </footer>

      {/* Bot Match Setup Modal */}
      {botSetupOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-slate-900 border border-white/15 p-5 sm:p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Play Against AI Bots</h3>
              <button
                type="button"
                onClick={() => setBotSetupOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 font-semibold mb-2">Number of Bots</label>
                <div className="grid grid-cols-3 gap-2">
                  {([1, 2, 3] as const).map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => setBotCount(cnt)}
                      className={`py-2.5 rounded-xl font-bold cursor-pointer ${
                        botCount === cnt
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-950 text-slate-400 border border-white/10'
                      }`}
                    >
                      {cnt} {cnt === 1 ? 'Bot' : 'Bots'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-2">AI Difficulty</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['easy', 'medium', 'hard', 'expert'] as const).map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() => setBotDifficulty(diff)}
                      className={`py-2.5 rounded-xl font-bold capitalize cursor-pointer ${
                        botDifficulty === diff
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-950 text-slate-400 border border-white/10'
                      }`}
                    >
                      {diff}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between p-3 rounded-xl bg-slate-950/70 border border-white/10 cursor-pointer">
                <div>
                  <p className="font-semibold text-white">Enable House Rules</p>
                  <p className="text-[11px] text-slate-400">Stack +2/+4 &amp; Seven-O enabled</p>
                </div>
                <input
                  type="checkbox"
                  checked={botUseHouseRules}
                  onChange={(e) => setBotUseHouseRules(e.target.checked)}
                  className="accent-emerald-500 w-4 h-4"
                />
              </label>
            </div>

            <button
              type="button"
              onClick={() => {
                setBotSetupOpen(false);
                const rules: HouseRules = botUseHouseRules
                  ? {
                      classicMode: false,
                      stackDraw2: true,
                      stackWild4: true,
                      drawUntilPlayable: false,
                      jumpIn: false,
                      sevenO: true,
                      forcePlay: false,
                      startingHandSize: 7,
                      turnTimerSeconds: 30,
                    }
                  : CLASSIC_RULES;
                sendWs({
                  type: 'start_bot_match',
                  mode: 'bots',
                  botCount,
                  difficulty: botDifficulty,
                  rules,
                });
              }}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-sm cursor-pointer"
            >
              Launch Bot Match
            </button>
          </div>
        </div>
      )}

      {/* Local Pass & Play Setup Modal */}
      {localSetupOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-slate-900 border border-white/15 p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Local Pass &amp; Play</h3>
              <button
                type="button"
                onClick={() => setLocalSetupOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {([2, 3, 4] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setLocalPlayerCount(cnt);
                    setLocalNames((prev) =>
                      Array.from({ length: cnt }).map((_, i) => prev[i] ?? `Player ${i + 1}`)
                    );
                  }}
                  className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    localPlayerCount === cnt
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-950 text-slate-400 border border-white/10'
                  }`}
                >
                  {cnt} Players
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              {Array.from({ length: localPlayerCount }).map((_, idx) => {
                const isBotSeat = idx > 0 && Boolean(localSeatBots[idx]);
                return (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={localNames[idx] ?? ''}
                      onChange={(e) => {
                        const copy = [...localNames];
                        copy[idx] = e.target.value;
                        setLocalNames(copy);
                      }}
                      placeholder={
                        idx === 0 && user
                          ? user.username
                          : isBotSeat
                            ? `AI Bot ${idx}`
                            : `Player ${idx + 1} name`
                      }
                      maxLength={20}
                      className="flex-1 rounded-xl bg-slate-950 border border-white/15 px-3.5 py-2 text-sm text-white"
                    />
                    {idx > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocalSeatBots((prev) => {
                            const next = [...prev];
                            next[idx] = !next[idx];
                            return next;
                          });
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer whitespace-nowrap ${
                          isBotSeat
                            ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                            : 'bg-slate-950 border-white/10 text-slate-300'
                        }`}
                      >
                        {isBotSeat ? 'AI Bot' : 'Human'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {localSeatBots.slice(1, localPlayerCount).some(Boolean) && (
              <div className="space-y-1.5">
                <label className="block text-xs text-slate-300 font-semibold">Local Bot Difficulty</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['easy', 'medium', 'hard', 'expert'] as const).map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() => setLocalBotDifficulty(diff)}
                      className={`py-1.5 rounded-lg text-xs font-bold capitalize cursor-pointer ${
                        localBotDifficulty === diff
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-slate-950 text-slate-400 border border-white/10'
                      }`}
                    >
                      {diff}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleStartLocalMatch}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-display font-bold text-sm cursor-pointer"
            >
              Start Local Table
            </button>
          </div>
        </div>
      )}

      {rulesModalTab && (
        <RulesModal
          initialTab={rulesModalTab}
          onClose={() => setRulesModalTab(null)}
          onStartPractice={() =>
            sendWs({
              type: 'start_bot_match',
              mode: 'practice',
              botCount: 2,
              difficulty: 'medium',
              rules: CLASSIC_RULES,
            })
          }
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          user={user}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
          onLogout={handleLogout}
        />
      )}

      {dailyClaimResult && (
        <DailyRewardModal
          claimed={dailyClaimResult}
          token={token}
          reducedMotion={settings.reducedMotion}
          onUserUpdated={setUser}
          onClose={() => setDailyClaimResult(null)}
        />
      )}

      <ToastContainer toasts={toasts} />
    </div>
  );
}

function ModeCard({
  icon: Icon,
  title,
  description,
  cta,
  onClick,
}: {
  icon: typeof Bot;
  title: string;
  description: string;
  cta: string;
  onClick: () => void;
}) {
  return (
    <div className="p-5 rounded-2xl bg-slate-900/75 border border-white/10 flex flex-col justify-between gap-4 hover:border-white/20 transition-colors">
      <div>
        <div className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-emerald-400 mb-3">
          <Icon className="w-5 h-5" />
        </div>
        <h3 className="font-display font-bold text-base text-white">{title}</h3>
        <p className="text-xs text-slate-400 mt-1 leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        onClick={() => {
          soundEngine.click();
          onClick();
        }}
        className="w-full py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-white cursor-pointer transition-colors"
      >
        {cta}
      </button>
    </div>
  );
}

function ToastContainer({ toasts }: { toasts: ToastNotification[] }) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-[60] space-y-2 sm:max-w-xs sm:w-full pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="p-3.5 rounded-xl bg-slate-900/95 border border-emerald-500/40 shadow-2xl pointer-events-auto"
        >
          <p className="font-display font-bold text-xs text-emerald-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            {t.title}
          </p>
          <p className="text-xs text-slate-200 mt-0.5">{t.message}</p>
        </div>
      ))}
    </div>
  );
}
