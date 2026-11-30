import type { Point } from './geometry';
import type { Raster } from './trace';

// Canny-style detection: Gaussian blur, Sobel gradients, non-maximum
// suppression and hysteresis. Restrict edges to the segmented object so the
// grid/background is not exported as internal detail.
export function findInteriorEdges(image: Raster, mask: Uint8Array, sensitivity: number, minArea: number): Point[][] {
  const { width, height, data } = image;
  const size = width * height;
  if (width < 5 || height < 5) return [];
  const gray = new Float32Array(size), horizontal = new Float32Array(size), blurred = new Float32Array(size);
  for (let i = 0; i < size; i++) gray[i] = data[i * 4] * .299 + data[i * 4 + 1] * .587 + data[i * 4 + 2] * .114;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    horizontal[i] = (gray[y * width + Math.max(0, x - 1)] + 2 * gray[i] + gray[y * width + Math.min(width - 1, x + 1)]) / 4;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x;
    blurred[i] = (horizontal[Math.max(0, y - 1) * width + x] + 2 * horizontal[i] + horizontal[Math.min(height - 1, y + 1) * width + x]) / 4;
  }
  const magnitude = new Float32Array(size), direction = new Uint8Array(size);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    const gx = (-blurred[i - width - 1] + blurred[i - width + 1] - 2 * blurred[i - 1] + 2 * blurred[i + 1] - blurred[i + width - 1] + blurred[i + width + 1]) / 4;
    const gy = (-blurred[i - width - 1] - 2 * blurred[i - width] - blurred[i - width + 1] + blurred[i + width - 1] + 2 * blurred[i + width] + blurred[i + width + 1]) / 4;
    magnitude[i] = Math.hypot(gx, gy);
    direction[i] = (Math.round(Math.atan2(gy, gx) * 4 / Math.PI) + 4) % 4;
  }
  const candidates = new Uint8Array(size), queue = new Uint32Array(size);
  const high = 80 - Math.max(0, Math.min(100, sensitivity)) * .7, low = high / 2;
  let head = 0, tail = 0;
  const offsets = [1, width + 1, width, width - 1];
  for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) {
    const i = y * width + x;
    if (!mask[i] || !mask[i - 1] || !mask[i + 1] || !mask[i - width] || !mask[i + width] ||
        !mask[i - width - 1] || !mask[i - width + 1] || !mask[i + width - 1] || !mask[i + width + 1]) continue;
    const m = magnitude[i], d = offsets[direction[i]];
    if (m < low || m <= magnitude[i - d] || m < magnitude[i + d]) continue;
    candidates[i] = m >= high ? 2 : 1;
    if (candidates[i] === 2) queue[tail++] = i;
  }
  while (head < tail) {
    const i = queue[head++], x = i % width, y = Math.floor(i / width);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || xx >= width || yy < 0 || yy >= height) continue;
      const next = yy * width + xx;
      if (candidates[next] === 1) { candidates[next] = 2; queue[tail++] = next; }
    }
  }
  for (let i = 0; i < size; i++) candidates[i] = candidates[i] === 2 ? 1 : 0;

  const neighbors = (i: number): number[] => {
    const x = i % width, y = Math.floor(i / width), result: number[] = [];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || xx >= width || yy < 0 || yy >= height || !candidates[yy * width + xx]) continue;
      // Avoid diagonal shortcuts across an existing orthogonal connection.
      if (dx && dy && (candidates[y * width + xx] || candidates[yy * width + x])) continue;
      result.push(yy * width + xx);
    }
    return result;
  };
  const visited = new Uint8Array(size), paths: Point[][] = [];
  for (let start = 0; start < size; start++) {
    if (!candidates[start] || visited[start]) continue;
    const component: number[] = [start];
    visited[start] = 1;
    for (let n = 0; n < component.length; n++) for (const next of neighbors(component[n])) {
      if (!visited[next]) { visited[next] = 1; component.push(next); }
    }
    if (component.length < minArea) continue;
    const used = new Set<string>();
    const key = (a: number, b: number) => a < b ? `${a},${b}` : `${b},${a}`;
    const walk = (first: number, second: number) => {
      const points: Point[] = [{ x: first % width + .5, y: Math.floor(first / width) + .5 }];
      let prev = first, current = second;
      used.add(key(prev, current));
      while (true) {
        points.push({ x: current % width + .5, y: Math.floor(current / width) + .5 });
        const adjacent = neighbors(current);
        if (adjacent.length !== 2) break;
        const next = adjacent[0] === prev ? adjacent[1] : adjacent[0];
        if (used.has(key(current, next))) break;
        used.add(key(current, next)); prev = current; current = next;
      }
      if (points.length >= 2) paths.push(points);
    };
    for (const i of component) if (neighbors(i).length !== 2) {
      for (const next of neighbors(i)) if (!used.has(key(i, next))) walk(i, next);
    }
    for (const i of component) for (const next of neighbors(i)) if (!used.has(key(i, next))) walk(i, next);
  }
  return paths;
}
