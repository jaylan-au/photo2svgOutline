import { describe, expect, it } from 'vitest';
import { isSlowDetection, updateDetection, type DetectionSettings } from './detection';

describe('adaptive detection settings', () => {
  const settings: DetectionSettings = { sensitivity: 55, minArea: 25, cleanup: 0, ignoredColors: [], colorTolerance: 30, fillHoleArea: 0 };

  it('switches to manual mode at 500 milliseconds', () => {
    expect(isSlowDetection(499.99)).toBe(false);
    expect(isSlowDetection(500)).toBe(true);
  });

  it('applies quick changes immediately but retains slow changes until applied', () => {
    const quick = updateDetection(settings, settings, false, { sensitivity: 70 });
    expect(quick.appliedDetection).toBe(quick.detection);
    const slow = updateDetection(settings, settings, true, { sensitivity: 70 });
    expect(slow.appliedDetection).toBe(settings);
    expect(slow.detection.sensitivity).toBe(70);
    const more = updateDetection(slow.detection, slow.appliedDetection, true, { cleanup: 2 });
    expect(more.detection).toMatchObject({ sensitivity: 70, cleanup: 2 });
    expect(more.appliedDetection).toBe(settings);
  });
});
