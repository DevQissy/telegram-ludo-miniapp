import React, { useState } from 'react';
import { Bot, Users, Globe, ArrowLeft, Sparkles, Coins, Trophy } from 'lucide-react';
import { OfflineSetup, UserProfile } from '../types/ludo';
import { hapticImpact } from '../utils/telegram';
import { sound } from '../utils/sound';

interface HomeViewProps {
  profile: UserProfile | null;
  onStartOffline: (setup: OfflineSetup) => void;
  onCreateOnlineRoom: (maxPlayers: number) => Promise<void>;
  onJoinOnlineRoom: (code: string) => Promise<void>;
  busy: boolean;
  error: string | null;
}

export const HomeView: React.FC<HomeViewProps> = ({
  profile,
  onStartOffline,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  busy,
  error,
}) => {
  const [aiPlayers, setAiPlayers] = useState<2 | 3 | 4>(4);
  const [passPlayers, setPassPlayers] = useState<2 | 3 | 4>(2);
  const [onlineMax, setOnlineMax] = useState<2 | 3 | 4>(4);
  const [joinCode, setJoinCode] = useState('');

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    hapticImpact('light');
    sound.playClick();
    await onJoinOnlineRoom(joinCode.trim().toUpperCase());
  };

  return (
    <div className="home-view">
      {/* Hero Banner */}
      <div className="hero-card">
        <div className="hero-glow" />
        <div className="hero-top">
          <div>
            <span className="hero-badge">
              <Sparkles size={13} /> مینی‌اپ رسمی لدو
            </span>
            <h1 className="hero-title">لدو کلاب تلگرام</h1>
            <p className="hero-subtitle">بازی آنلاین با دوستان یا رقابت با ربات هوشمند</p>
          </div>
          <div className="hero-dice-emblem">🎲</div>
        </div>

        {profile && (
          <div className="hero-stats-bar">
            <div className="hero-stat-pill">
              <Coins size={15} className="stat-gold" />
              <span>{profile.coins.toLocaleString('fa-IR')} سکه</span>
            </div>
            <div className="hero-stat-pill">
              <Trophy size={15} className="stat-purple" />
              <span>امتیاز {profile.rating.toLocaleString('fa-IR')}</span>
            </div>
          </div>
        )}
      </div>

      {error && <div className="alert-error">{error}</div>}

      {/* Online Multiplayer Card */}
      <section className="mode-card featured-card">
        <div className="mode-card-header">
          <div className="mode-icon-box online-icon">
            <Globe size={22} />
          </div>
          <div>
            <h2>بازی آنلاین با دوستان</h2>
            <p>اتاق بسازید و لینک دعوت مستقیم تلگرام بفرستید</p>
          </div>
        </div>

        <div className="selector-row">
          <span className="selector-label">ظرفیت اتاق:</span>
          <div className="segmented">
            {([2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                className={onlineMax === n ? 'active' : ''}
                onClick={() => {
                  hapticImpact('light');
                  setOnlineMax(n);
                }}
              >
                {n} نفره
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          className="btn-primary full-width"
          disabled={busy}
          onClick={() => {
            hapticImpact('medium');
            sound.playClick();
            onCreateOnlineRoom(onlineMax);
          }}
        >
          {busy ? 'در حال ساخت اتاق...' : 'ساخت اتاق آنلاین و دعوت دوستان'}
          <ArrowLeft size={18} />
        </button>

        <form className="join-code-form" onSubmit={handleJoinSubmit}>
          <input
            type="text"
            dir="ltr"
            maxLength={8}
            placeholder="کد اتاق (مثلاً A7K9P2)"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            className="code-input"
          />
          <button type="submit" className="btn-secondary" disabled={busy || !joinCode.trim()}>
            ورود به اتاق
          </button>
        </form>
      </section>

      {/* Play vs AI Bot */}
      <section className="mode-card">
        <div className="mode-card-header">
          <div className="mode-icon-box bot-icon">
            <Bot size={22} />
          </div>
          <div>
            <h2>بازی با ربات هوشمند</h2>
            <p>سریع، آفلاین و بدون نیاز به انتظار</p>
          </div>
        </div>
        <div className="mode-actions-inline">
          <div className="segmented">
            {([2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                className={aiPlayers === n ? 'active' : ''}
                onClick={() => {
                  hapticImpact('light');
                  setAiPlayers(n);
                }}
              >
                {n} نفره
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn-accent"
            onClick={() => {
              hapticImpact('medium');
              sound.playClick();
              onStartOffline({ mode: 'ai', playerCount: aiPlayers, humanCount: 1 });
            }}
          >
            شروع بازی
          </button>
        </div>
      </section>

      {/* Pass & Play on One Device */}
      <section className="mode-card">
        <div className="mode-card-header">
          <div className="mode-icon-box pass-icon">
            <Users size={22} />
          </div>
          <div>
            <h2>چندنفره روی یک گوشی</h2>
            <p>نوبتی با دوستان و خانواده در کنار هم</p>
          </div>
        </div>
        <div className="mode-actions-inline">
          <div className="segmented">
            {([2, 3, 4] as const).map((n) => (
              <button
                key={n}
                type="button"
                className={passPlayers === n ? 'active' : ''}
                onClick={() => {
                  hapticImpact('light');
                  setPassPlayers(n);
                }}
              >
                {n} نفره
              </button>
            ))}
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              hapticImpact('medium');
              sound.playClick();
              onStartOffline({
                mode: 'pass_and_play',
                playerCount: passPlayers,
                humanCount: passPlayers,
              });
            }}
          >
            شروع بازی
          </button>
        </div>
      </section>
    </div>
  );
};
