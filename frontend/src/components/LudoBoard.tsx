import React, { useMemo } from 'react';
import { LudoGameState, PlayerColor } from '../types/ludo';
import {
  COLOR_META,
  getStackOffset,
  getTokenCoordinates,
  HOME_STRETCH,
  MAIN_TRACK,
  STAR_TRACK_INDICES,
  START_INDEX,
  YARD_SPOTS,
} from '../game/boardGeometry';

interface LudoBoardProps {
  game: LudoGameState;
  canInteract: boolean;
  onSelectToken: (tokenIndex: number) => void;
}

const START_CELL_COLOR: Record<number, PlayerColor> = {
  [START_INDEX.red]: 'red',
  [START_INDEX.green]: 'green',
  [START_INDEX.yellow]: 'yellow',
  [START_INDEX.blue]: 'blue',
};

function StarIcon({ cx, cy, fill }: { cx: number; cy: number; fill: string }) {
  // 5-point star centered at (cx, cy), outer radius 3.1, inner radius 1.4
  const points: string[] = [];
  for (let i = 0; i < 10; i++) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const r = i % 2 === 0 ? 3.1 : 1.35;
    points.push(`${(cx + Math.cos(angle) * r).toFixed(2)},${(cy + Math.sin(angle) * r).toFixed(2)}`);
  }
  return <polygon points={points.join(' ')} fill={fill} opacity={0.92} />;
}

export const LudoBoard: React.FC<LudoBoardProps> = ({ game, canInteract, onSelectToken }) => {
  const activeColor = game.current_color;
  const activeValidMoves = canInteract && game.turn_phase === 'move' ? game.valid_moves : [];

  // Compute all token positions and stack offsets
  const renderedTokens = useMemo(() => {
    type TokenItem = {
      key: string;
      color: PlayerColor;
      tokenIndex: number;
      progress: number;
      x: number;
      y: number;
      cellKey: string;
      selectable: boolean;
    };

    const items: TokenItem[] = [];
    for (const player of game.players) {
      player.tokens.forEach((prog, idx) => {
        const { point, cellKey } = getTokenCoordinates(player.color, idx, prog);
        const selectable = player.color === activeColor && activeValidMoves.includes(idx);
        items.push({
          key: `${player.color}_${idx}`,
          color: player.color,
          tokenIndex: idx,
          progress: prog,
          x: point.x,
          y: point.y,
          cellKey,
          selectable,
        });
      });
    }

    // Group tokens occupying the exact same square
    const groups = new Map<string, TokenItem[]>();
    for (const item of items) {
      const arr = groups.get(item.cellKey) || [];
      arr.push(item);
      groups.set(item.cellKey, arr);
    }

    const positioned = items.map((item) => {
      const group = groups.get(item.cellKey)!;
      const idxInGroup = group.indexOf(item);
      const { dx, dy, scale } = getStackOffset(idxInGroup, group.length);
      return {
        ...item,
        finalX: item.x + dx,
        finalY: item.y + dy,
        scale,
      };
    });

    // Sort so selectable tokens always render on top and receive clicks first
    positioned.sort((a, b) => {
      if (a.selectable !== b.selectable) return a.selectable ? 1 : -1;
      if ((a.color === activeColor) !== (b.color === activeColor)) {
        return a.color === activeColor ? 1 : -1;
      }
      return 0;
    });

    return positioned;
  }, [game.players, activeColor, activeValidMoves]);

  const activePlayerColors = new Set(game.players.map((p) => p.color));

  return (
    <div className="ludo-board-shell">
      <svg
        viewBox="0 0 150 150"
        className="ludo-board-svg"
        role="img"
        aria-label="صفحه بازی لدو"
      >
        <defs>
          <filter id="tokenShadow" x="-40%" y="-40%" width="180%" height="180%">
            <feDropShadow dx="0" dy="1.2" stdDeviation="1.1" floodColor="#000000" floodOpacity="0.4" />
          </filter>
          <radialGradient id="gloss" cx="35%" cy="30%" r="65%">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.7" />
            <stop offset="60%" stopColor="#ffffff" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.18" />
          </radialGradient>
        </defs>

        {/* Board base background */}
        <rect x="0" y="0" width="150" height="150" rx="6" className="board-surface" />

        {/* 4 Corner Yards */}
        {(
          [
            { color: 'red' as PlayerColor, x: 0, y: 0 },
            { color: 'green' as PlayerColor, x: 90, y: 0 },
            { color: 'yellow' as PlayerColor, x: 90, y: 90 },
            { color: 'blue' as PlayerColor, x: 0, y: 90 },
          ] as const
        ).map(({ color, x, y }) => {
          const meta = COLOR_META[color];
          const isTurn = color === activeColor && game.turn_phase !== 'finished';
          const isActiveSeat = activePlayerColors.has(color);
          return (
            <g key={color} opacity={isActiveSeat ? 1 : 0.45}>
              <rect
                x={x + 0.6}
                y={y + 0.6}
                width="58.8"
                height="58.8"
                rx="4.5"
                fill={meta.primary}
                stroke={isTurn ? '#ffffff' : meta.dark}
                strokeWidth={isTurn ? 1.8 : 0.8}
              />
              {isTurn && (
                <rect
                  x={x + 1.6}
                  y={y + 1.6}
                  width="56.8"
                  height="56.8"
                  rx="4"
                  fill="none"
                  stroke="#fde047"
                  strokeWidth="1.2"
                  className="yard-turn-pulse"
                />
              )}
              {/* Inner white pad */}
              <rect
                x={x + 9}
                y={y + 9}
                width="42"
                height="42"
                rx="6"
                className="yard-inner-pad"
              />
              {/* 4 base circles */}
              {YARD_SPOTS[color].map((pt, i) => (
                <g key={i}>
                  <circle cx={pt.x} cy={pt.y} r="6.1" fill={meta.soft} stroke={meta.primary} strokeWidth="0.9" />
                  <circle cx={pt.x} cy={pt.y} r="4.1" fill={meta.primary} opacity={0.22} />
                </g>
              ))}
            </g>
          );
        })}

        {/* 52 Main Track Cells */}
        {MAIN_TRACK.map(([row, col], idx) => {
          const startColor = START_CELL_COLOR[idx];
          const isStar = STAR_TRACK_INDICES.has(idx);
          const x = col * 10;
          const y = row * 10;
          const fill = startColor ? COLOR_META[startColor].primary : undefined;

          return (
            <g key={`track_${idx}`}>
              <rect
                x={x + 0.4}
                y={y + 0.4}
                width="9.2"
                height="9.2"
                rx="1.2"
                className={startColor ? undefined : 'track-cell'}
                fill={fill}
                strokeWidth="0.5"
              />
              {startColor && <StarIcon cx={x + 5} cy={y + 5} fill="#ffffff" />}
              {isStar && <StarIcon cx={x + 5} cy={y + 5} fill="#f59e0b" />}
            </g>
          );
        })}

        {/* 4 Colored Home Stretch Lanes */}
        {(['red', 'green', 'yellow', 'blue'] as PlayerColor[]).map((color) =>
          HOME_STRETCH[color].map(([row, col], i) => (
            <rect
              key={`home_${color}_${i}`}
              x={col * 10 + 0.4}
              y={row * 10 + 0.4}
              width="9.2"
              height="9.2"
              rx="1.2"
              fill={COLOR_META[color].primary}
              fillOpacity={0.86}
              stroke="#ffffff"
              strokeOpacity={0.45}
              strokeWidth="0.45"
            />
          ))
        )}

        {/* Entry Arrows pointing into Home Stretch */}
        <path d="M2.5 75 L7.2 75 M5.4 73.2 L7.2 75 L5.4 76.8" stroke={COLOR_META.red.primary} strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M75 2.5 L75 7.2 M73.2 5.4 L75 7.2 L76.8 5.4" stroke={COLOR_META.green.primary} strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M147.5 75 L142.8 75 M144.6 73.2 L142.8 75 L144.6 76.8" stroke={COLOR_META.yellow.primary} strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M75 147.5 L75 142.8 M73.2 144.6 L75 142.8 L76.8 144.6" stroke={COLOR_META.blue.primary} strokeWidth="1.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />

        {/* Center Finish Triangles */}
        <g>
          <polygon points="60,60 75,75 60,90" fill={COLOR_META.red.primary} stroke="#ffffff" strokeWidth="0.7" />
          <polygon points="60,60 90,60 75,75" fill={COLOR_META.green.primary} stroke="#ffffff" strokeWidth="0.7" />
          <polygon points="90,60 90,90 75,75" fill={COLOR_META.yellow.primary} stroke="#ffffff" strokeWidth="0.7" />
          <polygon points="60,90 90,90 75,75" fill={COLOR_META.blue.primary} stroke="#ffffff" strokeWidth="0.7" />
          <circle cx="75" cy="75" r="5.3" fill="#1e293b" stroke="#fde047" strokeWidth="1.1" />
          <StarIcon cx={75} cy={75} fill="#fde047" />
        </g>

        {/* Animated Game Tokens */}
        {renderedTokens.map((t) => {
          const meta = COLOR_META[t.color];
          const isFinished = t.progress === 56;
          return (
            <g
              key={t.key}
              className={`ludo-token-group ${t.selectable ? 'is-selectable' : ''}`}
              style={{
                transform: `translate(${t.finalX}px, ${t.finalY}px) scale(${isFinished ? 0.68 : t.scale})`,
              }}
              onClick={() => {
                if (t.selectable) onSelectToken(t.tokenIndex);
              }}
            >
              {/* Larger invisible hit area for mobile thumbs */}
              {t.selectable && <circle cx="0" cy="0" r="8.5" fill="transparent" />}

              {/* Pulsing selection ring */}
              {t.selectable && (
                <circle
                  cx="0"
                  cy="0"
                  r="6.2"
                  fill="none"
                  stroke="#fde047"
                  strokeWidth="1.4"
                  className="token-pulse-ring"
                />
              )}

              {/* 3D Pawn token body */}
              <g filter="url(#tokenShadow)">
                <circle cx="0" cy="0.3" r="4.3" fill={meta.dark} />
                <circle cx="0" cy="-0.4" r="3.9" fill={meta.primary} stroke="#ffffff" strokeWidth="1.05" />
                <circle cx="0" cy="-0.4" r="3.9" fill="url(#gloss)" />
                <circle cx="-1.1" cy="-1.5" r="1.1" fill="#ffffff" opacity="0.75" />
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
