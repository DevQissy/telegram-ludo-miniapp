import React from 'react';
import { PlayerColor } from '../types/ludo';
import { COLOR_META } from '../game/boardGeometry';

interface Dice3DProps {
  value: number | null;
  rolling: boolean;
  canRoll: boolean;
  accentColor: PlayerColor;
  onRoll: () => void;
}

// Target CSS 3D cube rotation for each dice face (1..6)
const FACE_ROTATIONS: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  2: { x: 0, y: -90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 },
  5: { x: 0, y: 90 },
  6: { x: 0, y: 180 },
};

const PIP_LAYOUTS: Record<number, number[]> = {
  1: [4],
  2: [0, 8],
  3: [0, 4, 8],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

function DiceFace({ num, className }: { num: number; className: string }) {
  const pips = PIP_LAYOUTS[num];
  return (
    <div className={`dice-face ${className}`}>
      {Array.from({ length: 9 }).map((_, idx) => (
        <span
          key={idx}
          className={`dice-pip ${pips.includes(idx) ? 'active' : ''} ${num === 6 ? 'pip-six' : ''}`}
        />
      ))}
    </div>
  );
}

export const Dice3D: React.FC<Dice3DProps> = ({ value, rolling, canRoll, accentColor, onRoll }) => {
  const displayVal = value ?? 6;
  const rot = FACE_ROTATIONS[displayVal] || FACE_ROTATIONS[1];
  const meta = COLOR_META[accentColor];

  return (
    <button
      type="button"
      className={`dice-button ${canRoll ? 'can-roll' : ''} ${rolling ? 'is-rolling' : ''}`}
      onClick={canRoll && !rolling ? onRoll : undefined}
      disabled={!canRoll || rolling}
      style={{ '--dice-accent': meta.primary } as React.CSSProperties}
      aria-label="انداختن تاس"
    >
      <div className="dice-scene">
        <div
          className={`dice-cube ${rolling ? 'cube-rolling' : ''}`}
          style={
            rolling
              ? undefined
              : { transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }
          }
        >
          <DiceFace num={1} className="face-1" />
          <DiceFace num={2} className="face-2" />
          <DiceFace num={3} className="face-3" />
          <DiceFace num={4} className="face-4" />
          <DiceFace num={5} className="face-5" />
          <DiceFace num={6} className="face-6" />
        </div>
      </div>
    </button>
  );
};
