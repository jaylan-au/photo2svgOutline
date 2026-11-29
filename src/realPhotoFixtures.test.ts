import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import jpeg from 'jpeg-js';
import { imageToPlane, type Point } from './geometry';
import { detectGrid } from './grid';
import { traceImage, type Raster } from './trace';

interface Fixture {
  id: string;
  path: string;
  license: string;
  grid: { xLines: number[]; yLines: number[]; meanSquareError: number; maxSquareError: number };
  objectBounds: number[][];
  objectTolerancePx: number;
}

const manifestPath = resolve('test-fixtures/real-photo/manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { fixtures: Fixture[] };

function readFixture(fixture: Fixture): Raster {
  const path = resolve('test-fixtures/real-photo', fixture.path);
  const image = jpeg.decode(readFileSync(path), { useTArray: true, maxMemoryUsageInMB: 512 });
  const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const source = (Math.min(image.height - 1, Math.floor(y / scale)) * image.width +
      Math.min(image.width - 1, Math.floor(x / scale))) * 4;
    data.set(image.data.subarray(source, source + 4), (y * width + x) * 4);
  }
  return { width, height, data };
}

function signedArea(ring: Point[]): number {
  return ring.reduce((sum, p, i) =>
    sum + p.x * ring[(i + 1) % ring.length].y - ring[(i + 1) % ring.length].x * p.y, 0) / 2;
}

describe('portable real-photo fixtures', () => {
  for (const fixture of manifest.fixtures) {
    const path = resolve('test-fixtures/real-photo', fixture.path);
    it.skipIf(!existsSync(path))(`checks ${fixture.id}: ${fixture.license}`, () => {
      const image = readFixture(fixture);
      const grid = detectGrid(image);
      expect(grid).not.toBeNull();
      if (!grid) return;
      const convert = imageToPlane(grid.quad, grid.columns, grid.rows);
      const points = [
        ...fixture.grid.xLines.map(x => ({ x: x * 2, y: 200, axis: 'x' as const })),
        ...fixture.grid.yLines.map(y => ({ x: 2100, y: y * 2, axis: 'y' as const })),
      ];
      const errors = points.map(point => {
        const position = convert(point)[point.axis];
        return Math.abs(position - Math.round(position));
      });
      expect(errors.reduce((sum, error) => sum + error, 0) / errors.length).toBeLessThan(fixture.grid.meanSquareError);
      expect(Math.max(...errors)).toBeLessThan(fixture.grid.maxSquareError);

      const rings = traceImage(image, {
        sensitivity: 55, minArea: 25, cleanup: 0, lassos: [],
        grid, ignoreBorderMarks: true,
      });
      const outer = rings.filter(ring => signedArea(ring) > 25)
        .sort((a, b) => Math.min(...a.map(p => p.x)) - Math.min(...b.map(p => p.x)));
      expect(outer).toHaveLength(fixture.objectBounds.length);
      outer.forEach((ring, index) => {
        const xs = ring.map(point => point.x), ys = ring.map(point => point.y);
        const measured = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        measured.forEach((value, coordinate) =>
          expect(Math.abs(value - fixture.objectBounds[index][coordinate] * 2)).toBeLessThan(fixture.objectTolerancePx));
      });
    });
  }
});
