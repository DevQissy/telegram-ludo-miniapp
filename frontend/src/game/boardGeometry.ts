import { PlayerColor } from '../types/ludo';

export interface Point {
  x: number;
  y: number;
}

export const COLOR_META: Record<
  PlayerColor,
  {
    nameFa: string;
    primary: string;
    dark: string;
    light: string;
    soft: string;
    ring: string;
  }
> = {
  red: {
    nameFa: 'قرمز',
    primary: '#ef4444',
    dark: '#b91c1c',
    light: '#fca5a5',
    soft: 'rgba(239, 68, 68, 0.16)',
    ring: '#fecaca',
  },
  green: {
    nameFa: 'سبز',
    primary: '#22c55e',
    dark: '#15803d',
    light: '#86efac',
    soft: 'rgba(34, 197, 94, 0.16)',
    ring: '#bbf7d0',
  },
  yellow: {
    nameFa: 'زرد',
    primary: '#eab308',
    dark: '#a16207',
    light: '#fde047',
    soft: 'rgba(234, 179, 8, 0.2)',
    ring: '#fef08a',
  },
  blue: {
    nameFa: 'آبی',
    primary: '#3b82f6',
    dark: '#1d4ed8',
    light: '#93c5fd',
    soft: 'rgba(59, 130, 246, 0.16)',
    ring: '#bfdbfe',
  },
};

export const START_INDEX: Record<PlayerColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

export const SAFE_TRACK_INDICES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);
export const STAR_TRACK_INDICES = new Set<number>([8, 21, 34, 47]);

// 52 main track cells as [row, col] on a 15x15 grid (0..14)
export const MAIN_TRACK: Array<[number, number]> = [
  [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
  [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
  [0, 7], [0, 8],
  [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
  [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
  [7, 14], [8, 14],
  [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
  [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
  [14, 7], [14, 6],
  [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
  [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  [7, 0], [6, 0],
];

export const HOME_STRETCH: Record<PlayerColor, Array<[number, number]>> = {
  red: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  green: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  yellow: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  blue: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
};

// SVG 0..150 coordinates for the 4 base spots in each corner yard
export const YARD_SPOTS: Record<PlayerColor, Point[]> = {
  red: [
    { x: 20, y: 20 },
    { x: 40, y: 20 },
    { x: 20, y: 40 },
    { x: 40, y: 40 },
  ],
  green: [
    { x: 110, y: 20 },
    { x: 130, y: 20 },
    { x: 110, y: 40 },
    { x: 130, y: 40 },
  ],
  yellow: [
    { x: 110, y: 110 },
    { x: 130, y: 110 },
    { x: 110, y: 130 },
    { x: 130, y: 130 },
  ],
  blue: [
    { x: 20, y: 110 },
    { x: 40, y: 110 },
    { x: 20, y: 130 },
    { x: 40, y: 130 },
  ],
};

// SVG 0..150 coordinates for finished tokens resting in each player's center triangle
export const FINISH_SPOTS: Record<PlayerColor, Point[]> = {
  red: [
    { x: 63.5, y: 70.5 },
    { x: 63.5, y: 75 },
    { x: 63.5, y: 79.5 },
    { x: 68, y: 75 },
  ],
  green: [
    { x: 70.5, y: 63.5 },
    { x: 75, y: 63.5 },
    { x: 79.5, y: 63.5 },
    { x: 75, y: 68 },
  ],
  yellow: [
    { x: 86.5, y: 70.5 },
    { x: 86.5, y: 75 },
    { x: 86.5, y: 79.5 },
    { x: 82, y: 75 },
  ],
  blue: [
    { x: 70.5, y: 86.5 },
    { x: 75, y: 86.5 },
    { x: 79.5, y: 86.5 },
    { x: 75, y: 82 },
  ],
};

export function cellCenter(row: number, col: number): Point {
  return { x: col * 10 + 5, y: row * 10 + 5 };
}

export function getGlobalTrackIndex(color: PlayerColor, progress: number): number | null {
  if (progress >= 0 && progress <= 50) {
    return (START_INDEX[color] + progress) % 52;
  }
  return null;
}

export function getTokenCoordinates(
  color: PlayerColor,
  tokenIndex: number,
  progress: number
): { point: Point; cellKey: string } {
  if (progress === -1) {
    return {
      point: YARD_SPOTS[color][tokenIndex],
      cellKey: `yard_${color}_${tokenIndex}`,
    };
  }
  if (progress === 56) {
    return {
      point: FINISH_SPOTS[color][tokenIndex],
      cellKey: `finish_${color}_${tokenIndex}`,
    };
  }
  if (progress >= 51 && progress <= 55) {
    const [r, c] = HOME_STRETCH[color][progress - 51];
    return {
      point: cellCenter(r, c),
      cellKey: `home_${color}_${progress}`,
    };
  }
  const trackIdx = getGlobalTrackIndex(color, progress)!;
  const [r, c] = MAIN_TRACK[trackIdx];
  return {
    point: cellCenter(r, c),
    cellKey: `track_${trackIdx}`,
  };
}

// Micro-offsets when multiple tokens occupy the exact same track/home square
export function getStackOffset(indexInGroup: number, groupSize: number): { dx: number; dy: number; scale: number } {
  if (groupSize <= 1) return { dx: 0, dy: 0, scale: 1 };
  if (groupSize === 2) {
    return {
      dx: indexInGroup === 0 ? -2.2 : 2.2,
      dy: indexInGroup === 0 ? -1.1 : 1.1,
      scale: 0.84,
    };
  }
  if (groupSize === 3) {
    const offsets = [
      { dx: 0, dy: -2.2 },
      { dx: -2.2, dy: 1.8 },
      { dx: 2.2, dy: 1.8 },
    ];
    return { ...offsets[indexInGroup % 3], scale: 0.78 };
  }
  const offsets = [
    { dx: -2.2, dy: -2.0 },
    { dx: 2.2, dy: -2.0 },
    { dx: -2.2, dy: 2.0 },
    { dx: 2.2, dy: 2.0 },
  ];
  return { ...offsets[indexInGroup % 4], scale: 0.74 };
}
