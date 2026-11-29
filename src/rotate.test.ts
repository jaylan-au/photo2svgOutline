import { expect, it } from 'vitest';
import { rotateImage } from './rotate';
import type { SvgOptions } from './svg';

it('rotates pixels, selections, calibration and assumed scale together', () => {
  const raster = { width: 3, height: 2, data: new Uint8ClampedArray([
    1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255,
    4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255,
  ]) };
  const options: SvgOptions = { width: 3, height: 2, imageWidthMm: 30, grid: true,
    quad: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }, { x: 0, y: 2 }],
    columns: 3, rows: 2, spacing: 10, tolerance: 0, smooth: false, tension: .5,
    stroke: '#000000', strokeWidth: 1, dash: 'solid', fill: 'none', hatchColor: '#000000' };
  const lassos = [[{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }]];
  const right = rotateImage(raster, lassos, options, 'right');
  expect([right.raster.width, right.raster.height]).toEqual([2, 3]);
  expect(Array.from(right.raster.data).filter((_, i) => i % 4 === 0)).toEqual([4, 1, 5, 2, 6, 3]);
  expect(right.options.quad).toEqual([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 3 }, { x: 0, y: 3 }]);
  expect([right.options.columns, right.options.rows, right.options.imageWidthMm]).toEqual([2, 3, 20]);
  expect(right.lassos[0][0]).toEqual({ x: 2, y: 0 });
  const restored = rotateImage(right.raster, right.lassos, right.options, 'left');
  expect(restored).toEqual({ raster, lassos, options });
});
