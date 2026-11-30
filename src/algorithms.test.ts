import { describe, expect, it } from 'vitest';
import { imagePointFromClient, imageToPlane, insidePolygon, projectiveMap, simplifyClosed, smoothPath, validQuad, type Point, type Quad } from './geometry';
import { detectGrid } from './grid';
import { findInteriorEdges } from './edges';
import { createSvg, type SvgOptions } from './svg';
import { traceImage, traceImageWithEdges, type Raster } from './trace';

function raster(width: number, height: number, pixel: (x: number, y: number) => number): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const color = pixel(x, y), i = (y * width + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = color; data[i + 3] = 255;
  }
  return { width, height, data };
}
const trace = (image: Raster, lassos: Point[][] = []) => traceImage(image, { sensitivity: 55, minArea: 2, cleanup: 0, lassos });
const options: SvgOptions = { width: 10, height: 10, imageWidthMm: 100, grid: false,
  quad: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }],
  columns: 10, rows: 10, spacing: 1, tolerance: 0, smooth: false, tension: .5,
  stroke: '#000000', strokeWidth: 1, dash: 'solid', fill: 'none', hatchColor: '#000000' };

describe('tracing', () => {
  it('keeps weak edges connected to strong ones but rejects isolated weak edges', () => {
    const mask = new Uint8Array(64 * 64).fill(1);
    const connected = raster(64, 64, (x, y) => x < 32 ? 0 : Math.max(12, Math.min(50, 50 - (y - 15))));
    const weak = raster(64, 64, x => x < 32 ? 0 : 12);
    const points = findInteriorEdges(connected, mask, 100, 1).flat();
    expect(points.some(p => p.x > 29 && p.x < 34 && p.y < 20)).toBe(true);
    expect(points.some(p => p.x > 29 && p.x < 34 && p.y > 45)).toBe(true);
    expect(findInteriorEdges(weak, mask, 100, 1)).toEqual([]);
  });
  it('finds internal contrast edges as open paths without duplicating the silhouette', () => {
    const image = raster(80, 80, (x, y) => x >= 10 && x < 70 && y >= 10 && y < 70
      ? (x >= 30 && x < 50 && y >= 25 && y < 55 ? 110 : 35) : 255);
    const settings = { sensitivity: 55, minArea: 5, cleanup: 0, lassos: [] };
    const silhouette = traceImageWithEdges(image, settings);
    const result = traceImageWithEdges(image, { ...settings, mode: 'edges' });
    expect(result.rings).toEqual(silhouette.rings);
    expect(silhouette.edges).toEqual([]);
    expect(result.edges.length).toBeGreaterThan(0);
    expect(result.edges.flat().every(p => p.x > 20 && p.x < 60 && p.y > 15 && p.y < 65)).toBe(true);
    expect(traceImageWithEdges(image, { ...settings, mode: 'edges', minArea: 500 }).edges).toEqual([]);
    const lasso = [[{ x: 0, y: 0 }, { x: 24, y: 0 }, { x: 24, y: 80 }, { x: 0, y: 80 }]];
    expect(traceImageWithEdges(image, { ...settings, mode: 'edges', lassos: lasso }).edges).toEqual([]);
  });
  it('does not export grid lines outside the segmented object as internal edges', () => {
    const grid = { quad: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 140, y: 120 }, { x: 20, y: 120 }] as Quad, columns: 6, rows: 5 };
    const image = raster(160, 140, (x, y) => {
      if (x >= 45 && x < 115 && y >= 35 && y < 105) return x >= 70 && x < 90 && y >= 55 && y < 85 ? 110 : 35;
      return x >= 20 && x <= 140 && y >= 20 && y <= 120 && ((x - 20) % 20 === 0 || (y - 20) % 20 === 0) ? 0 : 255;
    });
    const result = traceImageWithEdges(image, { sensitivity: 55, minArea: 5, cleanup: 0, lassos: [], grid, mode: 'edges' });
    expect(result.edges.length).toBeGreaterThan(0);
    expect(result.edges.flat().every(p => p.x > 45 && p.x < 115 && p.y > 35 && p.y < 105)).toBe(true);
  });
  it('finds the exterior and an interior hole in a solid-background image', () => {
    const image = raster(12, 12, (x, y) => x >= 2 && x < 10 && y >= 2 && y < 10 && !(x >= 4 && x < 7 && y >= 4 && y < 7) ? 0 : 255);
    const rings = trace(image);
    expect(rings).toHaveLength(2);
    expect(rings.map(r => r.length).sort((a, b) => a - b)).toEqual([12, 32]);
  });
  it('uses multiple lassos as a union and excludes objects outside them', () => {
    const image = raster(20, 10, (x, y) => y >= 2 && y < 6 && [2, 8, 14].some(start => x >= start && x < start + 3) ? 0 : 255);
    const rectangle = (x: number): Point[] => [{ x, y: 1 }, { x: x + 4, y: 1 }, { x: x + 4, y: 7 }, { x, y: 7 }];
    expect(trace(image, [rectangle(1), rectangle(13)])).toHaveLength(2);
  });
  it('uses alpha for images with transparent backgrounds', () => {
    const image = raster(10, 10, () => 255);
    for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) image.data[(y * 10 + x) * 4 + 3] = x >= 2 && x < 8 && y >= 2 && y < 8 ? 255 : 0;
    expect(trace(image)).toHaveLength(1);
    expect(() => traceImage(image, { sensitivity: 55, minArea: 2, cleanup: 0, lassos: [], grid: { quad: options.quad, columns: 10, rows: 10 } })).toThrow(/transparent border/);
  });
  it('can exclude selected colors and fill only small enclosed holes', () => {
    const image = raster(24, 24, (x, y) => x >= 2 && x < 22 && y >= 2 && y < 22 &&
      !(x >= 5 && x < 7 && y >= 5 && y < 7) && !(x >= 12 && x < 16 && y >= 12 && y < 16) ? 0 : 255);
    const settings = { sensitivity: 55, minArea: 2, cleanup: 0, lassos: [] };
    expect(traceImage(image, settings)).toHaveLength(3);
    expect(traceImage(image, { ...settings, fillHoleArea: 4 })).toHaveLength(2);
    expect(traceImage(image, { ...settings, ignoredColors: ['#050505'], colorTolerance: 9 })).toHaveLength(0);
    expect(() => traceImage(image, { ...settings, ignoredColors: ['invalid'] })).toThrow(/hexadecimal/);
  });
  it('blends matching regions into consistently classified foreground or background', () => {
    const image = raster(50, 50, (x, y) => {
      if ((x >= 20 && x < 25 && y >= 20 && y < 25) || (x >= 2 && x < 5 && y >= 2 && y < 5)) return 240;
      return x >= 8 && x < 42 && y >= 8 && y < 42 ? 30 : 255;
    });
    const settings = { sensitivity: 55, minArea: 2, cleanup: 0, lassos: [], colorTolerance: 0 };
    const excluded = traceImage(image, { ...settings, ignoredColors: ['#f0f0f0'] });
    const blended = traceImage(image, { ...settings, blendColors: ['#f0f0f0'] });
    expect(excluded).toHaveLength(2);
    expect(blended).toHaveLength(1);
    expect(insidePolygon({ x: 22, y: 22 }, blended[0])).toBe(true);
    expect(insidePolygon({ x: 3, y: 3 }, blended[0])).toBe(false);
    expect(traceImage(image, { ...settings, ignoredColors: ['#f0f0f0'], blendColors: ['#f0f0f0'] })).toEqual(excluded);
  });
  it('leaves matching regions unchanged when their boundary or lasso is ambiguous', () => {
    const image = raster(50, 50, (x, y) => {
      if ((x >= 5 && x < 12 && y >= 20 && y < 25) || (x >= 25 && x < 35 && y >= 28 && y < 33)) return 240;
      return x >= 8 && x < 42 && y >= 8 && y < 42 ? 30 : 255;
    });
    const settings = { sensitivity: 55, minArea: 2, cleanup: 0, lassos: [], colorTolerance: 0 };
    const withBoundary = traceImage(image, settings);
    const blended = traceImage(image, { ...settings, blendColors: ['#f0f0f0'] });
    expect(blended).toHaveLength(1);
    expect(blended[0]).toEqual(withBoundary[0]);
    const lassos = [[{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 50 }, { x: 0, y: 50 }]];
    expect(traceImage(image, { ...settings, lassos, blendColors: ['#f0f0f0'] })).toEqual(traceImage(image, { ...settings, lassos }));
  });
  it('does not blend across transparent or excluded pixels', () => {
    const image = raster(40, 40, (x, y) => x >= 18 && x < 23 && y >= 18 && y < 23 ? 30 : 255);
    const settings = { sensitivity: 55, minArea: 2, cleanup: 0, lassos: [], colorTolerance: 0, blendColors: ['#1e1e1e'] };
    image.data[(20 * 40 + 17) * 4 + 3] = 0;
    expect(traceImage(image, settings)).toEqual(traceImage(image, { ...settings, blendColors: [] }));
    image.data[(20 * 40 + 17) * 4 + 3] = 255;
    const i = (20 * 40 + 17) * 4;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 80;
    const ignoredColors = ['#505050'];
    expect(traceImage(image, { ...settings, ignoredColors })).toEqual(traceImage(image, { ...settings, ignoredColors, blendColors: [] }));
    image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
    expect(traceImage(image, settings)).toHaveLength(0);
  });
  it('supports multiple independently selected blend colors', () => {
    const image = raster(50, 50, (x, y) => {
      if (x >= 18 && x < 23 && y >= 18 && y < 23) return 240;
      if (x >= 28 && x < 33 && y >= 28 && y < 33) return 230;
      return x >= 8 && x < 42 && y >= 8 && y < 42 ? 30 : 255;
    });
    const settings = { sensitivity: 55, minArea: 2, cleanup: 0, lassos: [], colorTolerance: 0 };
    expect(traceImage(image, { ...settings, blendColors: ['#f0f0f0'] })).toHaveLength(2);
    expect(traceImage(image, { ...settings, blendColors: ['#f0f0f0', '#e6e6e6'] })).toHaveLength(1);
  });
  it('blends an enclosed spot after grid removal', () => {
    const grid = { quad: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 140, y: 120 }, { x: 20, y: 120 }] as Quad, columns: 6, rows: 5 };
    const image = raster(160, 140, (x, y) => x >= 20 && x <= 140 && y >= 20 && y <= 120 &&
      ((x - 20) % 20 === 0 || (y - 20) % 20 === 0) ? 0 : 255);
    for (let y = 40; y < 110; y++) for (let x = 40; x < 120; x++) {
      const i = (y * 160 + x) * 4;
      if (x >= 65 && x < 70 && y >= 65 && y < 70) image.data[i] = image.data[i + 1] = image.data[i + 2] = 240;
      else { image.data[i] = 220; image.data[i + 1] = 0; image.data[i + 2] = 0; }
    }
    const settings = { sensitivity: 55, minArea: 25, cleanup: 0, lassos: [], grid, colorTolerance: 0 };
    expect(traceImage(image, settings)).toHaveLength(2);
    expect(traceImage(image, { ...settings, blendColors: ['#f0f0f0'] })).toHaveLength(1);
  });
  it('preserves rectangular corners when a ring starts halfway along an edge', () => {
    const image = raster(12, 12, (x, y) => x >= 2 && x < 10 && y >= 2 && y < 10 && !(x >= 4 && x < 7 && y >= 4 && y < 7) ? 0 : 255);
    const hole = trace(image)[1];
    expect(simplifyClosed(hole, 1.5)).toEqual(expect.arrayContaining([{ x: 4, y: 4 }, { x: 7, y: 4 }, { x: 7, y: 7 }, { x: 4, y: 7 }]));
  });
  it.each([
    { background: 0, line: 255, object: 160 },
    { background: 255, line: 0, object: 90 },
    { background: 0, line: 255, object: 255 },
  ])('removes a partial grid and keeps an object and its hole for $background/$line', ({ background, line, object }) => {
    const grid = { quad: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 140, y: 120 }, { x: 20, y: 120 }] as Quad, columns: 6, rows: 5 };
    const image = raster(160, 140, (x, y) => {
      const onGrid = x >= 20 && x <= 140 && y >= 20 && y <= 120 && ((x - 20) % 20 === 0 || (y - 20) % 20 === 0);
      const inObject = x >= 46 && x < 114 && y >= 42 && y < 102;
      const hole = x >= 70 && x < 86 && y >= 64 && y < 80;
      return inObject && !hole ? object : onGrid ? line : background;
    });
    const rings = traceImage(image, { sensitivity: 55, minArea: 25, cleanup: 0, lassos: [], grid });
    expect(rings).toHaveLength(2);
    expect(insidePolygon({ x: 55, y: 50 }, rings[0])).toBe(true);
    expect(insidePolygon({ x: 10, y: 10 }, rings[0])).toBe(false);
    expect(insidePolygon({ x: 78, y: 72 }, rings[1])).toBe(true);
    expect(Math.min(...rings[0].map(p => p.x))).toBeGreaterThanOrEqual(42);
    expect(Math.max(...rings[0].map(p => p.x))).toBeLessThanOrEqual(118);
  });
  it('reports an indistinguishable grid instead of silently tracing it', () => {
    const image = raster(100, 100, () => 255);
    expect(() => traceImage(image, { sensitivity: 55, minArea: 25, cleanup: 0, lassos: [],
      grid: { quad: options.quad, columns: 4, rows: 4 } })).toThrow(/distinguish the grid/);
  });
  it('does not suppress grid-colored detail away from calibrated grid lines', () => {
    const grid = { quad: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 140, y: 120 }, { x: 20, y: 120 }] as Quad,
      columns: 6, rows: 5, colorHint: '#dc0000' };
    const image = raster(160, 140, (x, y) => {
      const onGrid = x >= 20 && x <= 140 && y >= 20 && y <= 120 &&
        ((x - 20) % 20 === 0 || (y - 20) % 20 === 0);
      const inObject = x >= 50 && x < 110 && y >= 48 && y < 96;
      return onGrid || inObject ? 220 : 255;
    });
    for (let y = 0; y < 140; y++) for (let x = 0; x < 160; x++) {
      if (image.data[(y * 160 + x) * 4] === 220) {
        const i = (y * 160 + x) * 4;
        image.data[i] = 220; image.data[i + 1] = 0; image.data[i + 2] = 0;
      }
    }
    const rings = traceImage(image, { sensitivity: 55, minArea: 25, cleanup: 0, lassos: [], grid });
    expect(rings).toHaveLength(1);
    expect(insidePolygon({ x: 78, y: 72 }, rings[0])).toBe(true);
  });
  it('can retain a broad object matching the hinted grid color', () => {
    const grid = { quad: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 140, y: 120 }, { x: 20, y: 120 }] as Quad,
      columns: 6, rows: 5, colorHint: '#dc0000' };
    const image = raster(160, 140, () => 255);
    for (let y = 20; y <= 120; y++) for (let x = 20; x <= 140; x++) {
      if ((x - 20) % 20 !== 0 && (y - 20) % 20 !== 0 && !(x >= 48 && x < 112 && y >= 42 && y < 102)) continue;
      const i = (y * 160 + x) * 4;
      image.data[i] = 220; image.data[i + 1] = 0; image.data[i + 2] = 0;
    }
    const rings = traceImage(image, { sensitivity: 55, minArea: 25, cleanup: 0, lassos: [], grid });
    expect(rings).toHaveLength(1);
    expect(insidePolygon({ x: 70, y: 70 }, rings[0])).toBe(true);
    expect(insidePolygon({ x: 30, y: 30 }, rings[0])).toBe(false);
  });
  it('does not restore a thick grid merely because it lies inside a lasso', () => {
    const grid = { quad: [{ x: 20, y: 20 }, { x: 180, y: 20 }, { x: 180, y: 180 }, { x: 20, y: 180 }] as Quad, columns: 4, rows: 4 };
    const image = raster(200, 200, (x, y) => x >= 20 && x <= 180 && y >= 20 && y <= 180 &&
      ((x - 20) % 40 < 9 || (y - 20) % 40 < 9) ? 0 : 255);
    for (let y = 35; y < 52; y++) for (let x = 35; x < 52; x++) {
      const i = (y * image.width + x) * 4;
      image.data[i] = 220; image.data[i + 1] = 20; image.data[i + 2] = 20;
    }
    const lassos = [[{ x: 30, y: 30 }, { x: 115, y: 30 }, { x: 115, y: 115 }, { x: 30, y: 115 }]];
    const rings = traceImage(image, { sensitivity: 55, minArea: 25, cleanup: 0, lassos, grid });
    expect(rings).toHaveLength(1);
    expect(insidePolygon({ x: 43, y: 43 }, rings[0])).toBe(true);
    expect(insidePolygon({ x: 101, y: 100 }, rings[0])).toBe(false);
  });
  it('lets users retain small edge objects when filtering border marks', () => {
    const grid = { quad: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 140, y: 120 }, { x: 20, y: 120 }] as Quad, columns: 6, rows: 5 };
    const image = raster(160, 140, (x, y) => x >= 20 && x <= 140 && y >= 20 && y <= 120 && ((x - 20) % 20 === 0 || (y - 20) % 20 === 0) ? 255 : 0);
    for (let y = 50; y < 58; y++) for (let x = 2; x < 9; x++) {
      const i = (y * image.width + x) * 4;
      image.data[i] = 255; image.data[i + 1] = 0; image.data[i + 2] = 0;
    }
    const settings = { sensitivity: 55, minArea: 25, cleanup: 0, lassos: [], grid };
    expect(traceImage(image, { ...settings, ignoreBorderMarks: true })).toHaveLength(0);
    expect(traceImage(image, { ...settings, ignoreBorderMarks: false })).toHaveLength(1);
    expect(traceImage(image, { ...settings, ignoreBorderMarks: true,
      lassos: [[{ x: 0, y: 45 }, { x: 15, y: 45 }, { x: 15, y: 65 }, { x: 0, y: 65 }]] })).toHaveLength(1);
  });
});

describe('calibration', () => {
  it('uses a grid color as a structural hint even when luminance is nearly identical', () => {
    const image = raster(200, 200, () => 66);
    for (let y = 20; y <= 180; y++) for (let x = 20; x <= 180; x++) {
      if ((x - 20) % 40 !== 0 && (y - 20) % 40 !== 0) continue;
      const i = (y * 200 + x) * 4;
      image.data[i] = 220; image.data[i + 1] = 0; image.data[i + 2] = 0;
    }
    expect(detectGrid(image)).toBeNull();
    const grid = detectGrid(image, '#dc0000');
    expect(grid?.columns).toBe(4);
    expect(grid?.rows).toBe(4);
  });
  it('does not classify a solid area as a grid just because its color matches the hint', () => {
    const image = raster(200, 200, () => 66);
    for (let y = 40; y < 160; y++) for (let x = 40; x < 160; x++) {
      const i = (y * 200 + x) * 4;
      image.data[i] = 220; image.data[i + 1] = 0; image.data[i + 2] = 0;
    }
    expect(detectGrid(image, '#dc0000')).toBeNull();
  });
  it('maps pointer coordinates through a zoomed and panned image view', () => {
    const bounds = { left: -40, top: 30, width: 400, height: 200 };
    expect(imagePointFromClient({ x: 60, y: 80 }, bounds, { x: 200, y: 100 })).toEqual({ x: 50, y: 25 });
    expect(imagePointFromClient({ x: -80, y: 300 }, bounds, { x: 200, y: 100 })).toEqual({ x: 0, y: 100 });
  });
  it('maps a perspective quadrilateral to the specified millimeter rectangle', () => {
    const quad: Quad = [{ x: 20, y: 10 }, { x: 90, y: 20 }, { x: 80, y: 90 }, { x: 10, y: 80 }];
    const map = imageToPlane(quad, 40, 30), expected = [[0, 0], [40, 0], [40, 30], [0, 30]];
    quad.forEach((point, i) => { expect(map(point).x).toBeCloseTo(expected[i][0]); expect(map(point).y).toBeCloseTo(expected[i][1]); });
    expect(validQuad(quad)).toBe(true);
    expect(validQuad([quad[0], quad[2], quad[1], quad[3]])).toBe(false);
  });
  it('detects a clean axis-aligned grid but rejects a blank image', () => {
    const grid = raster(100, 100, (x, y) => (x >= 10 && x <= 90 && (x - 10) % 20 === 0) || (y >= 10 && y <= 90 && (y - 10) % 20 === 0) ? 0 : 255);
    const detected = detectGrid(grid);
    expect(detected?.columns).toBe(4);
    expect(detected?.rows).toBe(4);
    expect(detectGrid(raster(100, 100, () => 255))).toBeNull();
  });
  it.each([
    { base: 240, amplitude: -190, sigma: 1.6, occluded: false },
    { base: 20, amplitude: 200, sigma: 3, occluded: false },
    { base: 240, amplitude: -190, sigma: 2, occluded: true },
  ])('aligns rotated grid lines to their centers after downsampling ($base/$sigma/$occluded)', ({ base, amplitude, sigma, occluded }) => {
    const width = 1200, height = 900, step = 90, sx = .035, sy = -.025, ox = 75.3, oy = 60.7;
    const distance = (value: number) => Math.abs(value - Math.round(value / step) * step);
    const image = raster(width, height, (x, y) => {
      const xx = x + .5, yy = y + .5;
      if (occluded && x > 380 && x < 720 && y > 240 && y < 580) return 120;
      const d = Math.min(distance(xx - ox - sx * (yy - height / 2)), distance(yy - oy - sy * (xx - width / 2)));
      return base + amplitude * Math.exp(-d * d / (2 * sigma ** 2));
    });
    const grid = detectGrid(image);
    expect(grid).not.toBeNull();
    if (!grid) return;
    const map = imageToPlane(grid.quad, grid.columns, grid.rows);
    const errors: number[] = [];
    for (const y of [220, 450, 680]) for (let i = 1; i < 11; i++) {
      const value = map({ x: ox + i * step + sx * (y - height / 2), y }).x;
      errors.push(Math.abs(value - Math.round(value)) * step);
    }
    for (const x of [300, 600, 900]) for (let i = 1; i < 8; i++) {
      const value = map({ x, y: oy + i * step + sy * (x - width / 2) }).y;
      errors.push(Math.abs(value - Math.round(value)) * step);
    }
    expect(Math.max(...errors)).toBeLessThan(2);
    expect(errors.reduce((sum, error) => sum + error, 0) / errors.length).toBeLessThan(.8);
  });
  it('detects a perspective grid despite an occluding object', () => {
    const quad: Quad = [{ x: 25, y: 25 }, { x: 210, y: 35 }, { x: 220, y: 180 }, { x: 10, y: 170 }];
    const toPlane = imageToPlane(quad, 8, 6);
    const image = raster(240, 200, (x, y) => {
      const p = toPlane({ x, y });
      if (x > 80 && x < 150 && y > 70 && y < 130) return 120;
      return p.x >= 0 && p.x <= 8 && p.y >= 0 && p.y <= 6 &&
        (Math.abs(p.x - Math.round(p.x)) < .035 || Math.abs(p.y - Math.round(p.y)) < .035) ? 255 : 0;
    });
    const detected = detectGrid(image);
    expect(detected).not.toBeNull();
    if (!detected) return;
    const output = imageToPlane(detected.quad, detected.columns, detected.rows);
    const toImage = projectiveMap([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 6 }, { x: 0, y: 6 }], quad);
    const p = output(toImage({ x: 4, y: 3 }));
    expect(Math.abs(p.x - Math.round(p.x))).toBeLessThan(.15);
    expect(Math.abs(p.y - Math.round(p.y))).toBeLessThan(.15);
  });
});

describe('SVG export', () => {
  const square: Point[][] = [[{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 6 }, { x: 2, y: 6 }]];
  it('exports physical dimensions including stroke padding', () => {
    const svg = createSvg(square, options);
    expect(svg).toContain('width="41mm" height="41mm"');
    expect(svg).toContain('fill-rule="evenodd"');
  });
  it('scales grid-calibrated output using the supplied physical spacing', () => {
    expect(createSvg(square, { ...options, grid: true, spacing: 10 })).toContain('width="41mm" height="41mm"');
    expect(createSvg(square, { ...options, grid: true, spacing: 20 })).toContain('width="81mm" height="81mm"');
  });
  it('rejects unknown scale and invalid grids', () => {
    expect(() => createSvg(square, { ...options, imageWidthMm: 0 })).toThrow(/width/);
    expect(() => createSvg(square, { ...options, grid: true, quad: [options.quad[0], options.quad[2], options.quad[1], options.quad[3]] })).toThrow(/quadrilateral/);
    expect(() => createSvg(square, { ...options, grid: true, quad: [{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 9, y: 8 }, { x: 1, y: 8 }] })).toThrow(/horizon/);
  });
  it('outputs cubic curves and engineering hatches when requested', () => {
    const svg = createSvg(square, { ...options, smooth: true, fill: 'cross' });
    expect(svg).toContain('<pattern');
    expect(svg).toMatch(/ C[-\d]/);
    expect(Number(svg.match(/width="([\d.]+)mm"/)?.[1])).toBeGreaterThan(41);
  });
  it('exports internal edges as unfilled open paths, including with curves', () => {
    const edge = [[{ x: 3, y: 3 }, { x: 4, y: 4 }, { x: 5, y: 3 }]];
    for (const smooth of [false, true]) {
      const svg = createSvg(square, { ...options, smooth, fill: '#d8e8e4' }, edge);
      const paths = [...svg.matchAll(/<path d="([^"]*)" fill="([^"]*)"/g)];
      expect(paths).toHaveLength(2);
      expect(paths[0][2]).toBe('#d8e8e4');
      expect(paths[1][2]).toBe('none');
      expect(paths[1][1]).not.toMatch(/Z/);
      expect(paths[1][1]).toContain(smooth ? ' C' : ' L');
    }
  });
  it('smooths ragged paths while preserving open endpoints', () => {
    const points = [{ x: 0, y: 0 }, { x: 1, y: 2 }, { x: 2, y: 0 }];
    expect(smoothPath(points, 0, false)).toEqual(points);
    expect(smoothPath(points, 1, false)).toEqual([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 0 }]);
    expect(createSvg(square, { ...options, smoothing: 2 })).not.toEqual(createSvg(square, options));
  });
});
