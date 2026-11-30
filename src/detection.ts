import type { Point } from './geometry';
import type { Raster } from './trace';

export interface ColorRule { color: string; mode: 'exclude' | 'blend' }

export interface DetectionSettings {
  mode: 'silhouette' | 'edges';
  sensitivity: number;
  minArea: number;
  cleanup: number;
  ignoredColors: ColorRule[];
  colorTolerance: number;
  fillHoleArea: number;
}

export function updateDetection(settings: DetectionSettings, applied: DetectionSettings, slow: boolean, patch: Partial<DetectionSettings>) {
  const next = { ...settings, ...patch };
  return { detection: next, appliedDetection: slow ? applied : next };
}

export function isSlowDetection(duration: number): boolean {
  return duration >= 500;
}

export function parseImageColor(color: string): { r: number; g: number; b: number } {
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error('Colors must be six-digit hexadecimal colors.');
  return { r: parseInt(color.slice(1, 3), 16), g: parseInt(color.slice(3, 5), 16), b: parseInt(color.slice(5, 7), 16) };
}

export function sampleImageColor(raster: Raster, point: Point): string | null {
  const x = Math.min(raster.width - 1, Math.max(0, Math.floor(point.x)));
  const y = Math.min(raster.height - 1, Math.max(0, Math.floor(point.y)));
  const offset = (y * raster.width + x) * 4;
  if (raster.data[offset + 3] < 128) return null;
  return `#${[0, 1, 2].map(channel => raster.data[offset + channel].toString(16).padStart(2, '0')).join('')}`;
}

