import React, { useEffect, useRef, useState } from 'react';
import { LogOut, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { GameEvent, LudoGameState, PlayerColor } from '../types/ludo';
import { COLOR_META } from '../game/boardGeometry';
import { LudoBoard } from './LudoBoard';
import { Dice3D } from './Dice3D';
import { PlayerHud } from './PlayerHud';
import { hapticImpact, hapticNotify } from '../utils/telegram';
import { sound } from '../utils/sound';

const QUICK_REACTIONS = ['🔥 عالی!', '😂 اوپس!', '🍀 شانس بیار!', '👏 آفرین!', '😱 وای!'];

interface GameViewProps {
  game: LudoGameState;
  modeLabel: string;
  isOnline: boolean;
  myUserId?: string;
  isHost?: boolean;
  rolling: boolean;
  reactionBanner?: { name: string; text: string } | null;
  onRoll: () => void;
  onSelectToken: (tokenIndex: number) => void;
  onSendReaction?: (text: string) => void;
  onPlayAgain: () => void;
  onExit: () => void;
}

export const GameView: React.FC<GameViewProps> = ({
  game,
  modeLabel,
  isOnline,
  myUserId,
  isHost,
  rolling,
  reactionBanner,
  onRoll,
  onSelectToken,
  onSendReaction,
  onPlayAgain,
  onExit,
}) => {
  const [soundOn, setSoundOn] = useState(sound.isEnabled());
  const prevEventRef = useRef<GameEvent | null>(null);

  const activePlayer = game.players[game.current_turn_idx];
  const isMyTurn = isOnline
    ? activePlayer?.user_id === myUserId && !activePlayer?.is_bot
    : !activePlayer?.is_bot;

  const canRoll = isMyTurn && game.turn_phase === 'roll' && !rolling;
  const canSelectToken = isMyTurn && game.turn_phase === 'move' && !rolling;

  // Trigger sound and haptic feedback on game events
  useEffect(() => {
    const ev = game.last_event;
    if (!ev || ev === prevEventRef.current) return;
    prevEventRef.current = ev;

    switch (ev.type) {
      case 'rolled':
        if (ev.dice === 6) {
          sound.playSix();
          hapticImpact('medium');
        }
        break;
      case 'three_sixes':
      case 'no_moves':
        sound.playError();
        hapticNotify('warning');
        break;
      case 'move':
        sound.playStep();
        hapticImpact('light');
        break;
      case 'capture':
        sound.playCapture();
        hapticImpact('heavy');
        break;
      case 'home':
      case 'player_finished':
        sound.playHome();
        hapticNotify('success');
        break;
      case 'game_over':
        sound.playWin();
        hapticNotify('success');
        break;
      default:
        break;
    }
  }, [game.last_event]);

  // Auto-select single valid move after a brief moment for snappy mobile gameplay
  useEffect(() => {
    if (!canSelectToken) return;
    const valid = game.valid_moves;
    if (valid.length === 0) return;

    // Auto-move if there's strictly 1 valid move, or all valid tokens are still in yard (-1)
    const allInYard = valid.every((idx) => activePlayer.tokens[idx] === -1);
    if (valid.length === 1 || allInYard) {
      const timer = window.setTimeout(() => {
        onSelectToken(valid[0]);
      }, 420);
      return () => window.clearTimeout(timer);
    }
  }, [canSelectToken, game.valid_moves, game.turn_number, game.dice_value, activePlayer, onSelectToken]);

  const activeMeta = COLOR_META[game.current_color];

  const handleToggleSound = () => {
    setSoundOn(sound.toggle());
    hapticImpact('light');
  };

  const rankedPlayers = [...game.players].sort(
    (a, b) => (a.finished_rank ?? 99) - (b.finished_rank ?? 99)
  );

  return (
    <div className="game-view">
      {/* Compact Game Top Bar */}
      <div className="game-topbar">
        <button type="button" className="icon-btn" onClick={onExit} title="خروج">
          <LogOut size={17} />
        </button>
        <div className="game-mode-pill">{modeLabel}</div>
        <button type="button" className="icon-btn" onClick={handleToggleSound} title="صدا">
          {soundOn ? <Volume2 size={17} /> : <VolumeX size={17} />}
        </button>
      </div>

      {/* Players HUD */}
      <PlayerHud players={game.players} currentColor={game.current_color} myUserId={myUserId} />

      {/* Event / Reaction Toast */}
      <div className="game-status-strip" style={{ borderColor: activeMeta.primary }}>
        {reactionBanner ? (
          <span className="reaction-pop">
            💬 <strong>{reactionBanner.name}:</strong> {reactionBanner.text}
          </span>
        ) : (
          <span>{game.last_event?.message || `نوبت ${activePlayer?.name}`}</span>
        )}
      </div>

      {/* Main 15x15 Ludo Board */}
      <LudoBoard
        game={game}
        canInteract={canSelectToken}
        onSelectToken={(idx) => {
          hapticImpact('light');
          onSelectToken(idx);
        }}
      />

      {/* Bottom Dice & Turn Action Dock */}
      <div className="dice-dock" style={{ '--turn-color': activeMeta.primary } as React.CSSProperties}>
        <div className="turn-prompt">
          <span className="turn-color-dot" style={{ backgroundColor: activeMeta.primary }} />
          <div>
            <strong>
              {game.turn_phase === 'finished'
                ? 'بازی به پایان رسید'
                : `نوبت ${activePlayer?.name}`}
            </strong>
            <p>
              {game.turn_phase === 'finished'
                ? 'نتایج نهایی ثبت شد'
                : canRoll
                ? 'روی تاس بزنید!'
                : canSelectToken
                ? 'مهره چشمک‌زن را انتخاب کنید'
                : activePlayer?.is_bot
                ? 'ربات در حال فکر کردن...'
                : 'منتظر حرکت بازیکن...'}
            </p>
          </div>
        </div>

        <Dice3D
          value={game.dice_value}
          rolling={rolling}
          canRoll={canRoll}
          accentColor={game.current_color}
          onRoll={() => {
            hapticImpact('medium');
            sound.playDiceRoll();
            onRoll();
          }}
        />
      </div>

      {/* Online Quick Reactions */}
      {isOnline && onSendReaction && game.turn_phase !== 'finished' && (
        <div className="reactions-bar">
          {QUICK_REACTIONS.map((rx) => (
            <button
              key={rx}
              type="button"
              className="reaction-chip"
              onClick={() => {
                hapticImpact('light');
                sound.playClick();
                onSendReaction(rx);
              }}
            >
              {rx}
            </button>
          ))}
        </div>
      )}

      {/* Game Over Modal */}
      {game.turn_phase === 'finished' && (
        <div className="modal-backdrop">
          <div className="winner-modal">
            <div className="winner-trophy">
              <Trophy size={40} />
            </div>
            <h2>پایان بازی!</h2>
            <p className="winner-sub">
              برنده: <strong>{rankedPlayers[0]?.name}</strong> 🎉
            </p>

            <div className="rankings-list">
              {rankedPlayers.map((p, idx) => {
                const meta = COLOR_META[p.color as PlayerColor];
                const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '4️⃣';
                return (
                  <div key={p.color} className="ranking-row">
                    <span className="ranking-medal">{medal}</span>
                    <span className="ranking-dot" style={{ backgroundColor: meta.primary }} />
                    <span className="ranking-name">{p.name}</span>
                    <span className="ranking-captures">⚔️ {p.captures}</span>
                  </div>
                );
              })}
            </div>

            <div className="winner-actions">
              {(!isOnline || isHost) && (
                <button type="button" className="btn-primary flex-1" onClick={onPlayAgain}>
                  <RotateCcw size={16} />
                  {isOnline ? 'بازگشت به اتاق' : 'بازی مجدد'}
                </button>
              )}
              <button type="button" className="btn-secondary flex-1" onClick={onExit}>
                صفحه اصلی
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
