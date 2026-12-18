import React from 'react';
import { Bot, Crown, WifiOff } from 'lucide-react';
import { PlayerColor, PlayerState } from '../types/ludo';
import { COLOR_META } from '../game/boardGeometry';

interface PlayerHudProps {
  players: PlayerState[];
  currentColor: PlayerColor;
  myUserId?: string;
}

export const PlayerHud: React.FC<PlayerHudProps> = ({ players, currentColor, myUserId }) => {
  return (
    <div className="player-hud-grid">
      {players.map((p) => {
        const meta = COLOR_META[p.color];
        const isActive = p.color === currentColor;
        const finishedCount = p.tokens.filter((t) => t === 56).length;
        const isMe = myUserId && p.user_id === myUserId;

        return (
          <div
            key={p.color}
            className={`player-hud-card ${isActive ? 'is-active' : ''}`}
            style={{
              '--seat-color': meta.primary,
              '--seat-soft': meta.soft,
            } as React.CSSProperties}
          >
            <div className="hud-avatar" style={{ backgroundColor: meta.primary }}>
              {p.avatar ? (
                <img src={p.avatar} alt={p.name} />
              ) : p.is_bot ? (
                <Bot size={16} color="#fff" />
              ) : (
                <span>{p.name.slice(0, 1)}</span>
              )}
            </div>
            <div className="hud-info">
              <div className="hud-name-row">
                <span className="hud-name">
                  {p.name}
                  {isMe ? ' (شما)' : ''}
                </span>
                {!p.connected && !p.is_bot && <WifiOff size={12} className="hud-offline" />}
                {p.finished_rank === 1 && <Crown size={13} className="hud-crown" />}
              </div>
              <div className="hud-dots">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`hud-token-dot ${i < finishedCount ? 'done' : ''}`}
                    style={{
                      backgroundColor: i < finishedCount ? meta.primary : undefined,
                      borderColor: meta.primary,
                    }}
                  />
                ))}
                {p.captures > 0 && <span className="hud-captures">⚔️ {p.captures}</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
