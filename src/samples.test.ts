import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import jpeg from 'jpeg-js';
import { imageToPlane, type Point } from './geometry';
import { detectGrid } from './grid';
import { traceImage, type Raster } from './trace';

function readSample(path: string): Raster {
  const image = jpeg.decode(readFileSync(path), { useTArray: true, maxMemoryUsageInMB: 512 });
  const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
  const width = Math.round(image.width * scale), height = Math.round(image.height * scale);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const source = (Math.floor(y / scale) * image.width + Math.floor(x / scale)) * 4;
    data.set(image.data.subarray(source, source + 4), (y * width + x) * 4);
  }
  return { width, height, data };
}

const samples = [
  {
    path: 'test-samples/IMG_5773.JPG',
    xs: [35, 70, 105, 141, 177, 214, 250, 286, 323, 359, 395, 431, 467, 504, 540, 576, 613, 649, 685, 721, 758, 794, 830, 866, 902, 938, 974, 1010, 1046, 1082, 1118, 1152, 1187],
    ys: [11, 39, 68, 97, 128, 159, 191, 224, 258, 292, 327, 364, 400, 439, 478, 518, 560, 602, 646, 690, 739, 784, 833, 883],
    boxes: [[180, 162, 1038, 684]],
  },
  {
    path: 'test-samples/IMG_5772.JPG',
    xs: [76, 102, 127, 207, 234, 261, 343, 371, 398, 426, 454, 482, 511, 626, 655, 684, 714, 743, 833, 863, 894, 924, 955, 986, 1018, 1049, 1079, 1111, 1142, 1173],
    ys: [26, 46, 68, 89, 135, 158, 183, 208, 234, 260, 288, 344, 374, 405, 436, 469, 503, 538, 573, 610, 649, 688, 729, 772, 816, 862],
    boxes: [[118, 77, 727, 383], [350, 281, 1062, 691]],
  },
];

function signedArea(ring: Point[]): number {
  return ring.reduce((sum, p, i) => sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0) / 2;
}

describe('supplied photo samples (skipped if the local files are absent)', () => {
  for (const sample of samples) it.skipIf(!existsSync(sample.path))(`calibrates and removes the grid in ${sample.path}`, () => {
    const image = readSample(sample.path);
    const grid = detectGrid(image);
    expect(grid).not.toBeNull();
    if (!grid) return;
    const convert = imageToPlane(grid.quad, grid.columns, grid.rows);
    // Positions were measured on unobscured grid lines in the 1200px raster.
    const points = [
      ...sample.xs.map(x => ({ x: x * 2, y: 200, axis: 'x' as const })),
      ...sample.ys.map(y => ({ x: 2100, y: y * 2, axis: 'y' as const })),
    ];
    const errors = points.map(p => { const position = convert(p)[p.axis]; return Math.abs(position - Math.round(position)); });
    expect(errors.reduce((a, b) => a + b) / errors.length).toBeLessThan(.13);
    expect(Math.max(...errors)).toBeLessThan(.25);
    const xStep = convert({ x: sample.xs[1] * 2, y: 200 }).x - convert({ x: sample.xs[0] * 2, y: 200 }).x;
    const yStep = convert({ x: 2100, y: sample.ys[1] * 2 }).y - convert({ x: 2100, y: sample.ys[0] * 2 }).y;
    expect(Math.abs(Math.abs(xStep) - 1)).toBeLessThan(.12);
    expect(Math.abs(Math.abs(yStep) - 1)).toBeLessThan(.12);
    const rings = traceImage(image, { sensitivity: 55, minArea: 25, cleanup: 0, lassos: [], grid, ignoreBorderMarks: true });
    const outer = rings.filter(ring => signedArea(ring) > 25).sort((a, b) => Math.min(...a.map(p => p.x)) - Math.min(...b.map(p => p.x)));
    expect(outer).toHaveLength(sample.boxes.length);
    outer.forEach((ring, i) => {
      const xs = ring.map(p => p.x), ys = ring.map(p => p.y);
      [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].forEach((value, j) =>
        expect(Math.abs(value - sample.boxes[i][j] * 2)).toBeLessThan(18));
    });
  });
});
