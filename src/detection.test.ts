import { describe, expect, it } from 'vitest';
import { isSlowDetection, sampleImageColor, updateDetection, type DetectionSettings } from './detection';

describe('adaptive detection settings', () => {
  const settings: DetectionSettings = { mode: 'silhouette', sensitivity: 55, minArea: 25, cleanup: 0, ignoredColors: [], colorTolerance: 30, fillHoleArea: 0 };

  it('switches to manual mode at 500 milliseconds', () => {
    expect(isSlowDetection(499.99)).toBe(false);
    expect(isSlowDetection(500)).toBe(true);
  });

  it('samples exact processed image colors and rejects mostly transparent pixels', () => {
    const raster = { width: 2, height: 2, data: new Uint8ClampedArray([
      3, 16, 255, 255, 12, 34, 56, 127,
      90, 100, 110, 128, 1, 2, 3, 255,
    ]) };
    expect(sampleImageColor(raster, { x: .5, y: .5 })).toBe('#0310ff');
    expect(sampleImageColor(raster, { x: 1.5, y: .5 })).toBeNull();
    expect(sampleImageColor(raster, { x: .5, y: 1.5 })).toBe('#5a646e');
    expect(sampleImageColor(raster, { x: 2, y: 2 })).toBe('#010203');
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

  it('defers color treatment changes when detection is slow', () => {
    const current: DetectionSettings = { ...settings, ignoredColors: [{ color: '#808080', mode: 'exclude' }] };
    const ignoredColors: DetectionSettings['ignoredColors'] = [{ color: '#808080', mode: 'blend' }];
    const slow = updateDetection(current, current, true, { ignoredColors });
    expect(slow.detection.ignoredColors).toEqual(ignoredColors);
    expect(slow.appliedDetection.ignoredColors).toEqual(current.ignoredColors);
    expect(updateDetection(current, current, false, { ignoredColors }).appliedDetection.ignoredColors).toEqual(ignoredColors);
  });
});
