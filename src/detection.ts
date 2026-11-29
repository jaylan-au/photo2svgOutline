import type { Point } from './geometry';
import type { Raster } from './trace';

export interface DetectionSettings {
  sensitivity: number;
  minArea: number;
  cleanup: number;
  ignoredColors: string[];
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

export function sampleImageColor(raster: Raster, point: Point): string | null {
  const x = Math.min(raster.width - 1, Math.max(0, Math.floor(point.x)));
  const y = Math.min(raster.height - 1, Math.max(0, Math.floor(point.y)));
  const offset = (y * raster.width + x) * 4;
  if (raster.data[offset + 3] < 128) return null;
  return `#${[0, 1, 2].map(channel => raster.data[offset + channel].toString(16).padStart(2, '0')).join('')}`;
}

