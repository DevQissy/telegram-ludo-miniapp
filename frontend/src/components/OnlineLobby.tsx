import React, { useState } from 'react';
import { Bot, Check, Copy, Crown, Play, Share2, Trash2, UserPlus, LogOut } from 'lucide-react';
import { AppConfig, RoomState } from '../types/ludo';
import { buildRoomInviteLink, hapticImpact, shareRoomOnTelegram } from '../utils/telegram';
import { sound } from '../utils/sound';

interface OnlineLobbyProps {
  room: RoomState;
  myUserId: string;
  config: AppConfig;
  error: string | null;
  onAddBot: () => void;
  onRemoveBot: (botId: string) => void;
  onStartGame: () => void;
  onLeave: () => void;
}

export const OnlineLobby: React.FC<OnlineLobbyProps> = ({
  room,
  myUserId,
  config,
  error,
  onAddBot,
  onRemoveBot,
  onStartGame,
  onLeave,
}) => {
  const [copied, setCopied] = useState(false);
  const isHost = room.host_id === myUserId;
  const canStart = isHost && room.lobby_players.length >= 2;
  const hasEmptySlot = room.lobby_players.length < room.max_players;

  const handleCopyCode = async () => {
    const link = buildRoomInviteLink(room.code, config.bot_username, config.miniapp_short_name);
    const text = `کد اتاق لدو: ${room.code}\n${link}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore clipboard errors
    }
    hapticImpact('light');
    sound.playClick();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleShareTelegram = () => {
    hapticImpact('medium');
    sound.playClick();
    shareRoomOnTelegram(room.code, config.bot_username, config.miniapp_short_name);
  };

  return (
    <div className="lobby-view">
      <div className="lobby-card">
        <div className="lobby-header">
          <div>
            <span className="lobby-tag">اتاق آنلاین</span>
            <h2 className="lobby-code" dir="ltr">
              {room.code}
            </h2>
          </div>
          <button type="button" className="icon-btn danger-ghost" onClick={onLeave} title="خروج از اتاق">
            <LogOut size={18} />
          </button>
        </div>

        <div className="invite-actions">
          <button type="button" className="btn-primary flex-1" onClick={handleShareTelegram}>
            <Share2 size={17} />
            دعوت در تلگرام
          </button>
          <button type="button" className="btn-secondary" onClick={handleCopyCode}>
            {copied ? <Check size={17} /> : <Copy size={17} />}
            {copied ? 'کپی شد' : 'کپی کد'}
          </button>
        </div>

        {error && <div className="alert-error">{error}</div>}

        <div className="lobby-slots-header">
          <span>
            بازیکنان ({room.lobby_players.length} از {room.max_players})
          </span>
          {isHost && hasEmptySlot && (
            <button
              type="button"
              className="btn-chip"
              onClick={() => {
                hapticImpact('light');
                sound.playClick();
                onAddBot();
              }}
            >
              <UserPlus size={14} /> افزودن ربات
            </button>
          )}
        </div>

        <div className="lobby-player-list">
          {room.lobby_players.map((p) => (
            <div key={p.user_id} className="lobby-player-row">
              <div className="lobby-avatar">
                {p.avatar ? (
                  <img src={p.avatar} alt={p.name} />
                ) : p.is_bot ? (
                  <Bot size={18} />
                ) : (
                  <span>{p.name.slice(0, 1)}</span>
                )}
              </div>
              <div className="lobby-player-meta">
                <strong>
                  {p.name}
                  {p.user_id === myUserId ? ' (شما)' : ''}
                </strong>
                <span>{p.is_bot ? 'ربات هوش مصنوعی' : p.connected ? 'آنلاین' : 'در حال اتصال...'}</span>
              </div>
              {p.user_id === room.host_id && (
                <span className="host-badge">
                  <Crown size={13} /> میزبان
                </span>
              )}
              {isHost && p.is_bot && (
                <button
                  type="button"
                  className="icon-btn small"
                  onClick={() => onRemoveBot(p.user_id)}
                  title="حذف ربات"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}

          {Array.from({ length: Math.max(0, room.max_players - room.lobby_players.length) }).map((_, i) => (
            <div key={`empty_${i}`} className="lobby-player-row empty-slot">
              <span>در انتظار پیوستن دوست شما...</span>
            </div>
          ))}
        </div>

        {isHost ? (
          <button
            type="button"
            className="btn-primary full-width start-btn"
            disabled={!canStart}
            onClick={() => {
              hapticImpact('heavy');
              sound.playClick();
              onStartGame();
            }}
          >
            <Play size={18} />
            {canStart ? 'شروع بازی!' : 'حداقل ۲ بازیکن (یا ربات) لازم است'}
          </button>
        ) : (
          <div className="waiting-host-note">منتظر بمانید تا میزبان بازی را شروع کند...</div>
        )}
      </div>
    </div>
  );
};
