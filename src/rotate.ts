import type { Point, Quad } from './geometry';
import type { SvgOptions } from './svg';
import type { Raster } from './trace';

export function rotateImage(raster: Raster, lassos: Point[][], options: SvgOptions, direction: 'left' | 'right') {
  const { width, height, data } = raster;
  const rotated = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const newX = direction === 'right' ? height - 1 - y : y;
    const newY = direction === 'right' ? x : width - 1 - x;
    const source = (y * width + x) * 4, target = (newY * height + newX) * 4;
    rotated.set(data.subarray(source, source + 4), target);
  }
  const rotatePoint = (p: Point): Point => direction === 'right' ? { x: height - p.y, y: p.x } : { x: p.y, y: width - p.x };
  const points = options.quad.map(rotatePoint);
  const order = direction === 'right' ? [3, 0, 1, 2] : [1, 2, 3, 0];
  const quad: Quad = [points[order[0]], points[order[1]], points[order[2]], points[order[3]]];
  return {
    raster: { width: height, height: width, data: rotated },
    lassos: lassos.map(lasso => lasso.map(rotatePoint)),
    options: { ...options, width: height, height: width, quad, columns: options.rows, rows: options.columns,
      imageWidthMm: options.imageWidthMm * height / width },
  };
}
