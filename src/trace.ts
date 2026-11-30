import { insidePolygon, projectiveMap, validQuad, type Point, type Quad } from './geometry';
import { parseImageColor } from './detection';
import { findInteriorEdges } from './edges';

export interface Raster { width: number; height: number; data: Uint8ClampedArray }
export interface TraceOptions {
  mode?: 'silhouette' | 'edges';
  sensitivity: number; minArea: number; cleanup: number; lassos: Point[][];
  ignoredColors?: string[]; blendColors?: string[]; colorTolerance?: number; fillHoleArea?: number;
  ignoreBorderMarks?: boolean;
  grid?: { quad: Quad; columns: number; rows: number; colorHint?: string };
}

type Color = { r: number; g: number; b: number };

// Probe narrow high-contrast ridges near the calibrated grid lines. Voting
// across many cells avoids treating an occasional object edge as grid color.
function gridLineColor(image: Raster, grid: NonNullable<TraceOptions['grid']>, base: Color): Color | undefined {
  if (!validQuad(grid.quad) || ![grid.columns, grid.rows].every(n => Number.isInteger(n) && n > 0 && n <= 100)) {
    throw new Error('Grid corners and square counts must be valid before tracing.');
  }
  const project = projectiveMap([{ x: 0, y: 0 }, { x: grid.columns, y: 0 },
    { x: grid.columns, y: grid.rows }, { x: 0, y: grid.rows }], grid.quad);
  const bins = new Map<string, { r: number; g: number; b: number; count: number }>();
  const hint = grid.colorHint ? parseImageColor(grid.colorHint) : undefined;
  const hintWeight = (color: Color) => {
    if (!hint) return 1;
    const distance = Math.hypot(color.r - hint.r, color.g - hint.g, color.b - hint.b);
    return .5 + 1.5 * Math.exp(-(distance * distance) / (2 * 80 * 80));
  };
  const pixel = (x: number, y: number): Color | undefined => {
    const xx = Math.round(x), yy = Math.round(y);
    if (xx < 0 || xx >= image.width || yy < 0 || yy >= image.height) return;
    const i = (yy * image.width + xx) * 4;
    if (image.data[i + 3] < 128) return;
    return { r: image.data[i], g: image.data[i + 1], b: image.data[i + 2] };
  };
  for (const vertical of [true, false]) {
    const lines = vertical ? grid.columns : grid.rows, cells = vertical ? grid.rows : grid.columns;
    const lineStep = Math.max(1, Math.ceil(lines / 40)), cellStep = Math.max(1, Math.ceil(cells / 30));
    for (let line = 0; line <= lines; line += lineStep) for (let cell = 0; cell < cells; cell += cellStep) {
      const u = vertical ? line : cell + .5, v = vertical ? cell + .5 : line;
      const p = project({ x: u, y: v }), q = project({ x: u + (vertical ? .1 : 0), y: v + (vertical ? 0 : .1) });
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (!Number.isFinite(length) || length < .1) continue;
      const nx = (q.x - p.x) / length, ny = (q.y - p.y) / length;
      const radius = Math.min(10, Math.max(2, Math.ceil(length * 2.5)));
      let strongest = 0, chosen: Color | undefined;
      for (let offset = -radius; offset <= radius; offset++) {
        const x = p.x + nx * offset, y = p.y + ny * offset;
        const c = pixel(x, y), a = pixel(x - nx * 2.5, y - ny * 2.5), b = pixel(x + nx * 2.5, y + ny * 2.5);
        if (!c || !a || !b) continue;
        const contrast = Math.hypot(2 * c.r - a.r - b.r, 2 * c.g - a.g - b.g, 2 * c.b - a.b - b.b);
        const score = contrast * hintWeight(c);
        if (contrast > 45 && score > strongest) { strongest = score; chosen = c; }
      }
      if (!chosen || Math.hypot(chosen.r - base.r, chosen.g - base.g, chosen.b - base.b) < 35) continue;
      const key = `${chosen.r >> 5},${chosen.g >> 5},${chosen.b >> 5}`;
      const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, count: 0 };
      bin.r += chosen.r; bin.g += chosen.g; bin.b += chosen.b; bin.count++;
      bins.set(key, bin);
    }
  }
  const best = [...bins.values()].filter(bin => bin.count >= 3).sort((a, b) =>
    b.count * hintWeight({ r: b.r / b.count, g: b.g / b.count, b: b.b / b.count }) -
    a.count * hintWeight({ r: a.r / a.count, g: a.g / a.count, b: a.b / a.count }))[0];
  return best && { r: best.r / best.count, g: best.g / best.count, b: best.b / best.count };
}

export function traceImage(image: Raster, options: TraceOptions): Point[][] {
  return traceImageWithEdges(image, options).rings;
}

export function traceImageWithEdges(image: Raster, options: TraceOptions): { rings: Point[][]; edges: Point[][] } {
  const { width, height, data } = image;
  const bins = new Map<string, { count: number; r: number; g: number; b: number }>();
  const sample = (x: number, y: number) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] < 128) return;
    const key = `${data[i] >> 5},${data[i + 1] >> 5},${data[i + 2] >> 5}`;
    const bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bin.count++; bin.r += data[i]; bin.g += data[i + 1]; bin.b += data[i + 2];
    bins.set(key, bin);
  };
  for (let x = 0; x < width; x++) { sample(x, 0); sample(x, height - 1); }
  for (let y = 1; y < height - 1; y++) { sample(0, y); sample(width - 1, y); }
  let transparentBorder = 0, borderSamples = 0;
  for (let x = 0; x < width; x++) {
    transparentBorder += Number(data[x * 4 + 3] < 128) + Number(data[((height - 1) * width + x) * 4 + 3] < 128);
    borderSamples += 2;
  }
  for (let y = 1; y < height - 1; y++) {
    transparentBorder += Number(data[y * width * 4 + 3] < 128) + Number(data[(y * width + width - 1) * 4 + 3] < 128);
    borderSamples += 2;
  }
  const hasTransparency = transparentBorder > borderSamples / 2;
  if (options.grid && hasTransparency) throw new Error('Grid removal is not supported on images with a mostly transparent border.');
  const background = [...bins.values()].sort((a, b) => b.count - a.count)[0];
  const colors = [...bins.values()].filter(bin => bin.count >= 2).map(bin => ({
    r: bin.r / bin.count, g: bin.g / bin.count, b: bin.b / bin.count, count: bin.count,
  }));
  const base = background && { r: background.r / background.count, g: background.g / background.count, b: background.b / background.count };
  const distanceTo = (a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
  const borderLine = base && colors.reduce<(typeof colors)[number] | undefined>((best, color) =>
    !best || color.count * distanceTo(color, base) ** 2 > best.count * distanceTo(best, base) ** 2 ? color : best, undefined);
  const line = options.grid && base ? gridLineColor(image, options.grid, base) ?? borderLine : undefined;
  if (options.grid && base && (!line || distanceTo(line, base) < 35)) throw new Error('Could not distinguish the grid from the background. Adjust the grid calibration or use an image without a grid.');
  const palette = options.grid && base && line ? colors.filter(color => {
    const r = line.r - base.r, g = line.g - base.g, b = line.b - base.b;
    const length = r * r + g * g + b * b;
    const t = length ? Math.max(0, Math.min(1, ((color.r - base.r) * r + (color.g - base.g) * g + (color.b - base.b) * b) / length)) : 0;
    return distanceTo(color, { r: base.r + t * r, g: base.g + t * g, b: base.b + t * b }) < 35;
  }) : [];
  const gridProject = options.grid ? projectiveMap(
    [{ x: 0, y: 0 }, { x: options.grid.columns, y: 0 },
      { x: options.grid.columns, y: options.grid.rows }, { x: 0, y: options.grid.rows }],
    options.grid.quad,
  ) : undefined;
  const gridLineBand = .055;
  const mask = new Uint8Array(width * height);
  const rawMask = options.grid && !hasTransparency ? new Uint8Array(width * height) : undefined;
  const threshold = 150 - options.sensitivity * 1.35;
  const ignoredColors = (options.ignoredColors ?? []).map(parseImageColor);
  const blendColors = (options.blendColors ?? []).map(parseImageColor);
  const blendMask = blendColors.length ? new Uint8Array(width * height) : undefined;
  const validMask = blendMask ? new Uint8Array(width * height) : undefined;
  const matches = (i: number, colors: Color[]) => colors.some(color =>
    Math.hypot(data[i] - color.r, data[i + 1] - color.g, data[i + 2] - color.b) <= (options.colorTolerance ?? 0));
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    const inHint = options.lassos.length === 0 || options.lassos.some(p => insidePolygon({ x: x + 0.5, y: y + 0.5 }, p));
    if (!inHint || data[i + 3] < 128 || matches(i, ignoredColors)) continue;
    if (validMask && blendMask) {
      validMask[y * width + x] = 1;
      if (matches(i, blendColors)) blendMask[y * width + x] = 1;
    }
    let distance = background ? Math.hypot(data[i] - background.r / background.count, data[i + 1] - background.g / background.count, data[i + 2] - background.b / background.count) : 0;
    if (rawMask) rawMask[y * width + x] = distance > threshold ? 1 : 0;
    let onGridLine = false;
    if (gridProject) {
      const plane = gridProject({ x, y });
      onGridLine = Math.abs(plane.x - Math.round(plane.x)) <= gridLineBand ||
        Math.abs(plane.y - Math.round(plane.y)) <= gridLineBand;
    }
    if (palette.length && base && line && onGridLine) {
      const r = line.r - base.r, g = line.g - base.g, b = line.b - base.b, length = r * r + g * g + b * b;
      const t = length ? Math.max(0, Math.min(1, ((data[i] - base.r) * r + (data[i + 1] - base.g) * g + (data[i + 2] - base.b) * b) / length)) : 0;
      distance = Math.min(distance, Math.hypot(data[i] - base.r - t * r, data[i + 1] - base.g - t * g, data[i + 2] - base.b - t * b));
    }
    if (palette.length) for (const color of palette) {
      distance = Math.min(distance, Math.hypot(data[i] - color.r, data[i + 1] - color.g, data[i + 2] - color.b));
      if (distance <= threshold) break;
    }
    mask[y * width + x] = hasTransparency || distance > threshold ? 1 : 0;
  }
  if (rawMask) {
    // Restore broad objects that resemble grid colors; thin indistinguishable
    // marks cannot safely be separated from the grid without a better hint.
    let cores: Uint8Array = rawMask;
    for (let i = 0; i < 3; i++) cores = morph(cores, width, height, false);
    for (let i = 0; i < 3; i++) cores = morph(cores, width, height, true);
    const minCore = Math.max(options.minArea, 100, Math.round(width * height * .0005));
    const hasDistinctForeground = mask.reduce((sum, pixel) => sum + pixel, 0) >= minCore;
    forEachComponent(cores, width, height, (pixels, touchesBorder) => {
      if (touchesBorder || pixels.length < minCore) return;
      const overlap = pixels.reduce((sum, i) => sum + mask[i], 0);
      if (!hasDistinctForeground || overlap >= Math.max(25, pixels.length * .1)) {
        for (const i of pixels) mask[i] = 1;
      }
    });
  }
  if (blendMask && validMask) blendSurroundedRegions(mask, blendMask, validMask, width, height);
  let cleaned: Uint8Array = mask;
  for (let i = 0; i < options.cleanup; i++) cleaned = morph(cleaned, width, height, false);
  for (let i = 0; i < options.cleanup; i++) cleaned = morph(cleaned, width, height, true);
  removeSmallComponents(cleaned, width, height, options.minArea);
  if ((options.fillHoleArea ?? 0) > 0) {
    const inverse = cleaned.map(value => value ? 0 : 1);
    forEachComponent(inverse, width, height, (pixels, touchesBorder) => {
      if (!touchesBorder && pixels.length <= options.fillHoleArea!) {
        for (const i of pixels) cleaned[i] = 1;
      }
    });
  }
  if (options.grid && options.ignoreBorderMarks && !options.lassos.length) {
    const margin = Math.ceil(Math.min(width, height) * .04);
    const maxArea = Math.max(options.minArea, 100, Math.round(width * height * .0005));
    forEachComponent(cleaned, width, height, pixels => {
      if (pixels.length >= maxArea) return;
      if (pixels.some(i => i % width < margin || i % width >= width - margin ||
        Math.floor(i / width) < margin || Math.floor(i / width) >= height - margin)) {
        for (const i of pixels) cleaned[i] = 0;
      }
    });
  }
  return { rings: contours(cleaned, width, height),
    edges: options.mode === 'edges' ? findInteriorEdges(image, cleaned, options.sensitivity, options.minArea) : [] };
}

// Only change a matching component when its entire boundary agrees. Unknown
// pixels (transparent, excluded or outside a lasso) make the result ambiguous.
function blendSurroundedRegions(mask: Uint8Array, blend: Uint8Array, valid: Uint8Array, width: number, height: number): void {
  const queue = new Uint32Array(blend.length);
  for (let start = 0; start < blend.length; start++) {
    if (blend[start] !== 1) continue;
    let head = 0, tail = 0, neighborValue = -1, ambiguous = false;
    queue[tail++] = start; blend[start] = 2;
    const visit = (next: number) => {
      if (blend[next] === 1) { blend[next] = 2; queue[tail++] = next; }
      else if (blend[next] === 0) {
        if (!valid[next]) ambiguous = true;
        else if (neighborValue < 0) neighborValue = mask[next];
        else if (neighborValue !== mask[next]) ambiguous = true;
      }
    };
    while (head < tail) {
      const pos = queue[head++], x = pos % width, y = Math.floor(pos / width);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) ambiguous = true;
      if (x > 0) visit(pos - 1);
      if (x + 1 < width) visit(pos + 1);
      if (y > 0) visit(pos - width);
      if (y + 1 < height) visit(pos + width);
    }
    if (!ambiguous && neighborValue >= 0) for (let i = 0; i < tail; i++) mask[queue[i]] = neighborValue;
  }
}

function morph(mask: Uint8Array, width: number, height: number, dilate: boolean): Uint8Array {
  const result = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let value = !dilate;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      const set = xx >= 0 && xx < width && yy >= 0 && yy < height && mask[yy * width + xx] === 1;
      value = dilate ? value || set : value && set;
    }
    result[y * width + x] = value ? 1 : 0;
  }
  return result;
}

function forEachComponent(mask: Uint8Array, width: number, height: number, visit: (pixels: number[], touchesBorder: boolean) => void): void {
  const visited = new Uint8Array(mask.length);
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || visited[start]) continue;
    const queue = [start]; visited[start] = 1;
    let touchesBorder = false;
    for (let i = 0; i < queue.length; i++) {
      const pos = queue[i], x = pos % width, y = Math.floor(pos / width);
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) touchesBorder = true;
      for (const [xx, yy] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        const next = yy * width + xx;
        if (xx >= 0 && xx < width && yy >= 0 && yy < height && mask[next] && !visited[next]) {
          visited[next] = 1; queue.push(next);
        }
      }
    }
    visit(queue, touchesBorder);
  }
}

function removeSmallComponents(mask: Uint8Array, width: number, height: number, minArea: number): void {
  forEachComponent(mask, width, height, pixels => {
    if (pixels.length < minArea) for (const pos of pixels) mask[pos] = 0;
  });
}

// Follow directed pixel edges, keeping foreground on the right. At diagonal
// contacts the rightmost turn keeps separate components and hole rings apart.
export function contours(mask: Uint8Array, width: number, height: number): Point[][] {
  type Edge = { x: number; y: number; direction: number; used: boolean };
  const edges: Edge[] = [], starts = new Map<string, number[]>();
  const add = (x: number, y: number, direction: number) => {
    const index = edges.push({ x, y, direction, used: false }) - 1;
    const key = `${x},${y}`, list = starts.get(key) ?? [];
    list.push(index); starts.set(key, list);
  };
  const isSet = (x: number, y: number) => x >= 0 && x < width && y >= 0 && y < height && mask[y * width + x];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!isSet(x, y)) continue;
    if (!isSet(x, y - 1)) add(x, y, 0);
    if (!isSet(x + 1, y)) add(x + 1, y, 1);
    if (!isSet(x, y + 1)) add(x + 1, y + 1, 2);
    if (!isSet(x - 1, y)) add(x, y + 1, 3);
  }
  const delta = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const rings: Point[][] = [];
  for (const first of edges) {
    if (first.used) continue;
    const ring: Point[] = [];
    let edge = first;
    while (!edge.used) {
      edge.used = true; ring.push({ x: edge.x, y: edge.y });
      const [dx, dy] = delta[edge.direction], x = edge.x + dx, y = edge.y + dy;
      if (x === first.x && y === first.y) break;
      const candidates = (starts.get(`${x},${y}`) ?? []).map(i => edges[i]).filter(e => !e.used);
      candidates.sort((a, b) => ((a.direction - edge.direction + 3) % 4) - ((b.direction - edge.direction + 3) % 4));
      if (!candidates.length) break;
      edge = candidates[0];
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}
