import React, { useEffect, useState } from 'react';
import { Coins, RefreshCw, Trophy } from 'lucide-react';
import { UserProfile } from '../types/ludo';
import { fetchLeaderboard } from '../utils/api';

interface LeaderboardViewProps {
  myTgId?: number;
}

export const LeaderboardView: React.FC<LeaderboardViewProps> = ({ myTgId }) => {
  const [rows, setRows] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchLeaderboard();
      setRows(res.leaderboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت جدول رده‌بندی');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const top3 = rows.slice(0, 3);
  const rest = rows.slice(3);

  return (
    <div className="subpage-view">
      <div className="subpage-header">
        <div>
          <h2>جدول رده‌بندی</h2>
          <p>برترین بازیکنان لدو بر اساس امتیاز</p>
        </div>
        <button type="button" className="icon-btn" onClick={load} title="بروزرسانی">
          <RefreshCw size={17} className={loading ? 'spin' : ''} />
        </button>
      </div>

      {error && <div className="alert-error">{error}</div>}

      {loading && rows.length === 0 ? (
        <div className="empty-state">در حال بارگذاری رده‌بندی...</div>
      ) : rows.length === 0 ? (
        <div className="empty-state">هنوز بازیکنی ثبت نشده است. اولین قهرمان باشید!</div>
      ) : (
        <>
          {/* Top 3 Podium */}
          <div className="podium-grid">
            {top3.map((u, i) => {
              const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉';
              const fullName = `${u.first_name} ${u.last_name}`.trim();
              return (
                <div key={u.tg_id} className={`podium-card rank-${i + 1}`}>
                  <div className="podium-medal">{medal}</div>
                  <div className="podium-avatar">
                    {u.photo_url ? <img src={u.photo_url} alt={fullName} /> : <span>{fullName.slice(0, 1)}</span>}
                  </div>
                  <strong className="podium-name">{fullName}</strong>
                  <span className="podium-rating">
                    <Trophy size={12} /> {u.rating.toLocaleString('fa-IR')}
                  </span>
                  <span className="podium-wins">{u.games_won} برد</span>
                </div>
              );
            })}
          </div>

          {/* Remaining List */}
          <div className="leader-list">
            {rest.map((u, idx) => {
              const rank = idx + 4;
              const fullName = `${u.first_name} ${u.last_name}`.trim();
              const isMe = myTgId === u.tg_id;
              return (
                <div key={u.tg_id} className={`leader-row ${isMe ? 'is-me' : ''}`}>
                  <span className="leader-rank">{rank}</span>
                  <div className="leader-avatar">
                    {u.photo_url ? <img src={u.photo_url} alt={fullName} /> : <span>{fullName.slice(0, 1)}</span>}
                  </div>
                  <div className="leader-meta">
                    <strong>
                      {fullName} {isMe ? '(شما)' : ''}
                    </strong>
                    <span>
                      {u.games_won} برد از {u.games_played} بازی
                    </span>
                  </div>
                  <div className="leader-score">
                    <strong>{u.rating.toLocaleString('fa-IR')}</strong>
                    <span>
                      <Coins size={11} /> {u.coins.toLocaleString('fa-IR')}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
