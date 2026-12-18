import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Home, Moon, Sun, Trophy, User } from 'lucide-react';
import {
  AppConfig,
  LudoGameState,
  OfflineSetup,
  RoomState,
  UserProfile,
} from './types/ludo';
import {
  buildRoomWsUrl,
  createOnlineRoom,
  fetchMe,
  joinOnlineRoom,
  recordOfflineMatch,
} from './utils/api';
import {
  getAuthIdentity,
  getTelegramWebApp,
  hapticImpact,
  initTelegramApp,
} from './utils/telegram';
import {
  chooseLocalAiMove,
  createLocalGame,
  localMoveToken,
  localRollDice,
} from './game/localEngine';
import { sound } from './utils/sound';
import { HomeView } from './components/HomeView';
import { OnlineLobby } from './components/OnlineLobby';
import { GameView } from './components/GameView';
import { LeaderboardView } from './components/LeaderboardView';
import { ProfileView } from './components/ProfileView';

type Tab = 'home' | 'leaderboard' | 'profile';
type Screen = 'tabs' | 'offline_game' | 'online_room';

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [tab, setTab] = useState<Tab>('home');
  const [screen, setScreen] = useState<Screen>('tabs');

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [config, setConfig] = useState<AppConfig>({
    bot_username: 'ludo_miniapp_bot',
    miniapp_short_name: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Offline game state
  const [offlineSetup, setOfflineSetup] = useState<OfflineSetup | null>(null);
  const [offlineGame, setOfflineGame] = useState<LudoGameState | null>(null);
  const [offlineRolling, setOfflineRolling] = useState(false);
  const offlineRecordedRef = useRef(false);

  // Online room & WebSocket state
  const [room, setRoom] = useState<RoomState | null>(null);
  const [onlineRolling, setOnlineRolling] = useState(false);
  const [reactionBanner, setReactionBanner] = useState<{ name: string; text: string } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reactionTimerRef = useRef<number | null>(null);

  const identity = getAuthIdentity();

  const refreshProfile = useCallback(async () => {
    try {
      const res = await fetchMe();
      if (res.user) setProfile(res.user);
      if (res.config) setConfig(res.config);
    } catch {
      // Backend might be offline during standalone frontend preview
    }
  }, []);

  const closeSocket = useCallback(() => {
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  }, []);

  const connectRoomWs = useCallback(
    (code: string) => {
      closeSocket();
      const ws = new WebSocket(buildRoomWsUrl(code));
      wsRef.current = ws;

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === 'room_state' && msg.room) {
            setRoom(msg.room);
            setOnlineRolling(false);
            if (msg.room.status === 'finished') {
              refreshProfile();
            }
          } else if (msg.type === 'game_event' && msg.room) {
            if (msg.event?.type === 'rolled' || msg.event?.type === 'no_moves' || msg.event?.type === 'three_sixes') {
              setOnlineRolling(true);
              window.setTimeout(() => {
                setRoom(msg.room);
                setOnlineRolling(false);
              }, 380);
            } else {
              setRoom(msg.room);
              setOnlineRolling(false);
            }
          } else if (msg.type === 'reaction') {
            setReactionBanner({ name: msg.name, text: msg.text });
            if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
            reactionTimerRef.current = window.setTimeout(() => setReactionBanner(null), 3200);
          } else if (msg.type === 'error' && msg.message) {
            setError(msg.message);
            window.setTimeout(() => setError(null), 3500);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
      };
    },
    [closeSocket, refreshProfile]
  );

  // Keepalive ping for WebSocket
  useEffect(() => {
    const id = window.setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ action: 'ping' }));
      }
    }, 25000);
    return () => window.clearInterval(id);
  }, []);

  const handleJoinOnlineRoom = useCallback(
    async (code: string) => {
      setBusy(true);
      setError(null);
      try {
        const res = await joinOnlineRoom(code);
        setRoom(res.room);
        setScreen('online_room');
        connectRoomWs(res.room.code);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'ورود به اتاق ناموفق بود');
      } finally {
        setBusy(false);
      }
    },
    [connectRoomWs]
  );

  const handleCreateOnlineRoom = useCallback(
    async (maxPlayers: number) => {
      setBusy(true);
      setError(null);
      try {
        const res = await createOnlineRoom(maxPlayers);
        setRoom(res.room);
        setScreen('online_room');
        connectRoomWs(res.room.code);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'ساخت اتاق ناموفق بود');
      } finally {
        setBusy(false);
      }
    },
    [connectRoomWs]
  );

  // Boot Telegram WebApp + auto-join deep link room
  useEffect(() => {
    const { colorScheme, startRoomCode } = initTelegramApp();
    setTheme(colorScheme);
    refreshProfile();
    if (startRoomCode) {
      handleJoinOnlineRoom(startRoomCode);
    }
    return () => closeSocket();
  }, [refreshProfile, handleJoinOnlineRoom, closeSocket]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Telegram native BackButton integration
  const handleExitToHome = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ action: 'leave' }));
    }
    closeSocket();
    setRoom(null);
    setOfflineGame(null);
    setOfflineSetup(null);
    setScreen('tabs');
    setError(null);
  }, [closeSocket]);

  useEffect(() => {
    const backBtn = getTelegramWebApp()?.BackButton;
    if (!backBtn) return;
    if (screen !== 'tabs') {
      backBtn.show();
      backBtn.onClick(handleExitToHome);
      return () => {
        backBtn.offClick(handleExitToHome);
        backBtn.hide();
      };
    } else {
      backBtn.hide();
    }
  }, [screen, handleExitToHome]);

  // Start Offline Game
  const handleStartOffline = (setup: OfflineSetup) => {
    const displayName = profile
      ? `${profile.first_name} ${profile.last_name}`.trim()
      : identity.displayName;
    offlineRecordedRef.current = false;
    setOfflineSetup(setup);
    setOfflineGame(createLocalGame(setup, displayName, profile?.photo_url || identity.avatar));
    setOfflineRolling(false);
    setScreen('offline_game');
  };

  // Offline Dice Roll
  const handleOfflineRoll = useCallback(() => {
    if (!offlineGame || offlineRolling || offlineGame.turn_phase !== 'roll') return;
    setOfflineRolling(true);
    window.setTimeout(() => {
      setOfflineGame((prev) => {
        if (!prev || prev.turn_phase !== 'roll') return prev;
        return localRollDice(prev).state;
      });
      setOfflineRolling(false);
    }, 440);
  }, [offlineGame, offlineRolling]);

  // Offline Token Select
  const handleOfflineSelectToken = useCallback((tokenIndex: number) => {
    setOfflineGame((prev) => {
      if (!prev || prev.turn_phase !== 'move') return prev;
      return localMoveToken(prev, tokenIndex).state;
    });
  }, []);

  // Offline AI Bot Automation
  useEffect(() => {
    if (screen !== 'offline_game' || !offlineGame || offlineRolling) return;
    if (offlineGame.turn_phase === 'finished') {
      if (!offlineRecordedRef.current && offlineSetup) {
        offlineRecordedRef.current = true;
        recordOfflineMatch({
          mode: offlineSetup.mode,
          players: offlineGame.players.map((p, idx) => ({
            display_name: p.name,
            color: p.color,
            rank: p.finished_rank ?? offlineGame.players.length,
            captures: p.captures,
            is_bot: p.is_bot,
            is_self: idx === 0 && !p.is_bot,
          })),
        })
          .then((res) => {
            if (res.user) setProfile(res.user);
          })
          .catch(() => undefined);
      }
      return;
    }

    const active = offlineGame.players[offlineGame.current_turn_idx];
    if (!active?.is_bot) return;

    if (offlineGame.turn_phase === 'roll') {
      const timer = window.setTimeout(() => {
        sound.playDiceRoll();
        handleOfflineRoll();
      }, 650);
      return () => window.clearTimeout(timer);
    }

    if (offlineGame.turn_phase === 'move') {
      const timer = window.setTimeout(() => {
        const chosen = chooseLocalAiMove(offlineGame);
        handleOfflineSelectToken(chosen);
      }, 620);
      return () => window.clearTimeout(timer);
    }
  }, [screen, offlineGame, offlineRolling, offlineSetup, handleOfflineRoll, handleOfflineSelectToken]);

  // Online WS command helper
  const sendWsAction = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const myUserId = profile ? String(profile.tg_id) : identity.devId;

  return (
    <div className="app-shell">
      {/* Top Bar shown only on main tab screens */}
      {screen === 'tabs' && (
        <header className="top-header">
          <div className="brand">
            <span className="brand-logo">🎲</span>
            <span className="brand-name">لدو تلگرام</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              hapticImpact('light');
              setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
            }}
            title="تغییر تم"
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>
      )}

      {/* Main Content */}
      <main className={`main-content ${screen !== 'tabs' ? 'fullscreen-stage' : ''}`}>
        {screen === 'tabs' && tab === 'home' && (
          <HomeView
            profile={profile}
            onStartOffline={handleStartOffline}
            onCreateOnlineRoom={handleCreateOnlineRoom}
            onJoinOnlineRoom={handleJoinOnlineRoom}
            busy={busy}
            error={error}
          />
        )}

        {screen === 'tabs' && tab === 'leaderboard' && (
          <LeaderboardView myTgId={profile?.tg_id} />
        )}

        {screen === 'tabs' && tab === 'profile' && (
          <ProfileView profile={profile} onRefreshProfile={refreshProfile} />
        )}

        {screen === 'offline_game' && offlineGame && offlineSetup && (
          <GameView
            game={offlineGame}
            modeLabel={
              offlineSetup.mode === 'ai'
                ? `بازی با ربات (${offlineSetup.playerCount} نفره)`
                : `چندنفره آفلاین (${offlineSetup.playerCount} نفره)`
            }
            isOnline={false}
            rolling={offlineRolling}
            onRoll={handleOfflineRoll}
            onSelectToken={handleOfflineSelectToken}
            onPlayAgain={() => handleStartOffline(offlineSetup)}
            onExit={handleExitToHome}
          />
        )}

        {screen === 'online_room' && room && room.status === 'waiting' && (
          <OnlineLobby
            room={room}
            myUserId={myUserId}
            config={config}
            error={error}
            onAddBot={() => sendWsAction({ action: 'add_bot' })}
            onRemoveBot={(botId) => sendWsAction({ action: 'remove_bot', bot_id: botId })}
            onStartGame={() => sendWsAction({ action: 'start_game' })}
            onLeave={handleExitToHome}
          />
        )}

        {screen === 'online_room' && room && room.status !== 'waiting' && room.game && (
          <GameView
            game={room.game}
            modeLabel={`اتاق آنلاین • ${room.code}`}
            isOnline={true}
            myUserId={myUserId}
            isHost={room.host_id === myUserId}
            rolling={onlineRolling}
            reactionBanner={reactionBanner}
            onRoll={() => {
              setOnlineRolling(true);
              sendWsAction({ action: 'roll' });
            }}
            onSelectToken={(tokenIndex) => sendWsAction({ action: 'move', token_index: tokenIndex })}
            onSendReaction={(text) => sendWsAction({ action: 'reaction', text })}
            onPlayAgain={() => sendWsAction({ action: 'restart_room' })}
            onExit={handleExitToHome}
          />
        )}
      </main>

      {/* Bottom Tab Bar */}
      {screen === 'tabs' && (
        <nav className="bottom-nav">
          <button
            type="button"
            className={tab === 'home' ? 'active' : ''}
            onClick={() => {
              hapticImpact('light');
              setTab('home');
            }}
          >
            <Home size={20} />
            <span>بازی</span>
          </button>
          <button
            type="button"
            className={tab === 'leaderboard' ? 'active' : ''}
            onClick={() => {
              hapticImpact('light');
              setTab('leaderboard');
            }}
          >
            <Trophy size={20} />
            <span>رده‌بندی</span>
          </button>
          <button
            type="button"
            className={tab === 'profile' ? 'active' : ''}
            onClick={() => {
              hapticImpact('light');
              setTab('profile');
            }}
          >
            <User size={20} />
            <span>پروفایل</span>
          </button>
        </nav>
      )}
    </div>
  );
}

export default App;
