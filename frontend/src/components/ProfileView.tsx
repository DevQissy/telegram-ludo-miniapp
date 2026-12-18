import React, { useEffect, useState } from 'react';
import { Award, Coins, History, Swords, Trophy, UserCheck } from 'lucide-react';
import { MatchHistoryItem, UserProfile } from '../types/ludo';
import { COLOR_META } from '../game/boardGeometry';
import { fetchHistory } from '../utils/api';
import { getAuthIdentity, setDevDisplayName } from '../utils/telegram';

interface ProfileViewProps {
  profile: UserProfile | null;
  onRefreshProfile: () => Promise<void>;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ profile, onRefreshProfile }) => {
  const [history, setHistory] = useState<MatchHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const identity = getAuthIdentity();
  const [devNameInput, setDevNameInput] = useState(identity.displayName);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    let active = true;
    fetchHistory()
      .then((res) => {
        if (active) setHistory(res.history);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const winRate =
    profile && profile.games_played > 0
      ? Math.round((profile.games_won / profile.games_played) * 100)
      : 0;

  const fullName = profile
    ? `${profile.first_name} ${profile.last_name}`.trim()
    : identity.displayName;

  const handleSaveDevName = async (e: React.FormEvent) => {
    e.preventDefault();
    setDevDisplayName(devNameInput);
    await onRefreshProfile();
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1600);
  };

  return (
    <div className="subpage-view">
      <div className="profile-hero-card">
        <div className="profile-avatar-lg">
          {profile?.photo_url ? (
            <img src={profile.photo_url} alt={fullName} />
          ) : (
            <span>{fullName.slice(0, 1)}</span>
          )}
        </div>
        <div className="profile-identity">
          <h2>{fullName}</h2>
          <p dir="ltr">
            {profile?.username ? `@${profile.username}` : identity.isTelegram ? 'کاربر تلگرام' : 'حالت تست محلی'}
          </p>
        </div>
      </div>

      {/* Dev Name Switcher (only shown outside Telegram for easy 2-tab testing) */}
      {!identity.isTelegram && (
        <form className="dev-name-card" onSubmit={handleSaveDevName}>
          <label>نام نمایشی (حالت تست مرورگر):</label>
          <div className="join-code-form">
            <input
              type="text"
              value={devNameInput}
              onChange={(e) => setDevNameInput(e.target.value)}
              className="code-input"
              maxLength={24}
            />
            <button type="submit" className="btn-secondary">
              <UserCheck size={15} /> {savedToast ? 'ذخیره شد' : 'ذخیره'}
            </button>
          </div>
        </form>
      )}

      {/* Stats Grid */}
      <div className="stats-grid">
        <div className="stat-box">
          <Trophy size={20} className="stat-purple" />
          <strong>{(profile?.rating ?? 1000).toLocaleString('fa-IR')}</strong>
          <span>امتیاز</span>
        </div>
        <div className="stat-box">
          <Coins size={20} className="stat-gold" />
          <strong>{(profile?.coins ?? 500).toLocaleString('fa-IR')}</strong>
          <span>سکه</span>
        </div>
        <div className="stat-box">
          <Award size={20} className="stat-green" />
          <strong>{winRate}%</strong>
          <span>
            نرخ برد ({profile?.games_won ?? 0}/{profile?.games_played ?? 0})
          </span>
        </div>
        <div className="stat-box">
          <Swords size={20} className="stat-red" />
          <strong>{(profile?.captures ?? 0).toLocaleString('fa-IR')}</strong>
          <span>مهره‌های زده‌شده</span>
        </div>
      </div>

      {/* Match History */}
      <div className="history-section">
        <div className="section-title-row">
          <History size={17} />
          <h3>تاریخچه بازی‌های اخیر</h3>
        </div>

        {loading ? (
          <div className="empty-state">در حال دریافت تاریخچه...</div>
        ) : history.length === 0 ? (
          <div className="empty-state">هنوز بازی‌ای ثبت نشده است. یک دست بازی شروع کنید!</div>
        ) : (
          <div className="history-list">
            {history.map((item) => {
              const meta = COLOR_META[item.color] || COLOR_META.red;
              const isWin = item.rank === 1;
              const modeFa =
                item.mode === 'online'
                  ? `آنلاین (${item.room_code})`
                  : item.mode === 'ai'
                  ? 'بازی با ربات'
                  : 'چندنفره آفلاین';
              return (
                <div key={item.id} className="history-row">
                  <span className="ranking-dot" style={{ backgroundColor: meta.primary }} />
                  <div className="history-meta">
                    <strong>
                      {isWin ? '🏆 پیروزی' : `رتبه ${item.rank}`} • {modeFa}
                    </strong>
                    <span>
                      {item.player_count} نفره • برنده: {item.winner_name}
                    </span>
                  </div>
                  <div className="history-delta">
                    <span className="delta-coins">+{item.coins_delta} 🪙</span>
                    <span className={item.rating_delta >= 0 ? 'delta-pos' : 'delta-neg'}>
                      {item.rating_delta >= 0 ? `+${item.rating_delta}` : item.rating_delta} امتیاز
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
