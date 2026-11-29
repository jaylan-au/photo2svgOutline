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
