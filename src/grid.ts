import { imageToPlane, validQuad, type Point, type Quad } from './geometry';
import type { Raster } from './trace';
import { parseImageColor } from './detection';

export interface DetectedGrid { quad: Quad; columns: number; rows: number }
interface Line { position: number; slope: number; strength: number }

// Vote for light and dark narrow ridges independently. Each line is fitted
// separately, rather than forcing parallel lines, so modest perspective and
// rotation can be represented by the resulting quadrilateral.
function findLines(gray: Float32Array, width: number, height: number, vertical: boolean, hint?: Float32Array): Line[] {
  const across = vertical ? width : height, along = vertical ? height : width;
  const padding = Math.ceil(along * .65), bins = across + padding * 2 + 1;
  const best = new Float32Array(bins), angles = new Float32Array(bins);
  const candidates: { across: number; along: number; value: number }[] = [];
  for (let y = 2; y < height - 2; y++) for (let x = 2; x < width - 2; x++) {
    const i = y * width + x;
    const offset = vertical ? 2 : 2 * width;
    const delta = gray[i] * 2 - gray[i - offset] - gray[i + offset];
    const colorRidge = hint ? Math.max(0, 2 * hint[i] - hint[i - offset] - hint[i + offset]) : 0;
    const strength = hint ? Math.abs(delta) * (.5 + 1.5 * hint[i]) + 70 * colorRidge : Math.abs(delta);
    if (strength > 24) candidates.push({ across: vertical ? x : y, along: (vertical ? y : x) - along / 2, value: (delta < 0 ? -1 : 1) * strength });
  }
  for (let angle = -30; angle <= 30; angle++) {
    const slope = angle * .02, light = new Float32Array(bins), dark = new Float32Array(bins);
    for (const point of candidates) {
      const bin = Math.round(point.across - slope * point.along) + padding;
      const value = Math.min(140, Math.abs(point.value));
      if (point.value > 0) light[bin] += value;
      else dark[bin] += value;
    }
    for (let i = 1; i < bins - 1; i++) {
      const score = Math.max(light[i], dark[i]) + .5 * Math.max(light[i - 1], dark[i - 1]) + .5 * Math.max(light[i + 1], dark[i + 1]);
      if (score > best[i]) { best[i] = score; angles[i] = slope; }
    }
  }
  const max = Math.max(...best);
  if (max < along * 5) return [];
  const peaks: Line[] = [];
  for (let i = padding + 2; i < padding + across - 2; i++) {
    if (best[i] >= max * .18 && best[i] >= best[i - 1] && best[i] > best[i + 1]) {
      peaks.push({ position: i - padding, slope: angles[i], strength: best[i] });
    }
  }
  peaks.sort((a, b) => b.strength - a.strength);
  const distinct: Line[] = [];
  for (const line of peaks) if (distinct.every(other => Math.abs(other.position - line.position) >= 4)) distinct.push(line);
  return distinct.sort((a, b) => a.position - b.position);
}

// Lines in one perspective-projected family converge at a vanishing point;
// their slopes vary linearly with their position at the image centre. Reject
// object edges and unrelated texture before estimating the grid spacing.
function fitPencil(lines: Line[]): Line[] {
  let best: Line[] = [], bestScore = 0;
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const delta = lines[j].position - lines[i].position;
    if (delta < 30) continue;
    const slope = (lines[j].slope - lines[i].slope) / delta;
    if (Math.abs(slope) > .003) continue;
    const intercept = lines[i].slope - slope * lines[i].position;
    const matches = lines.filter(line => Math.abs(line.slope - (slope * line.position + intercept)) <= .025);
    const score = matches.reduce((sum, line) => sum + line.strength, 0);
    if (matches.length >= 4 && score > bestScore) { best = matches; bestScore = score; }
  }
  if (best.length < 4) return [];
  const weight = best.reduce((sum, line) => sum + line.strength, 0);
  const meanX = best.reduce((sum, line) => sum + line.position * line.strength, 0) / weight;
  const meanY = best.reduce((sum, line) => sum + line.slope * line.strength, 0) / weight;
  const variance = best.reduce((sum, line) => sum + line.strength * (line.position - meanX) ** 2, 0);
  const gradient = variance ? best.reduce((sum, line) => sum + line.strength * (line.position - meanX) * (line.slope - meanY), 0) / variance : 0;
  return best.map(line => ({ ...line, slope: meanY + gradient * (line.position - meanX) }));
}

function regularLines(lines: Line[], length: number): Line[] {
  let best: Line[] = [], bestScore = 0;
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    let step = lines[j].position - lines[i].position;
    if (step < 6 || step > length / 3) continue;
    const sequence = [lines[i], lines[j]];
    let misses = 0, expected = lines[j].position + step;
    while (expected < length && misses < 4) {
      const next = lines.reduce<Line | undefined>((current, line) => {
        if (line.position <= sequence[sequence.length - 1].position + step * .55 || Math.abs(line.position - expected) > step * .33) return current;
        return !current || Math.abs(line.position - expected) < Math.abs(current.position - expected) ? line : current;
      }, undefined);
      if (next) {
        const previous = sequence[sequence.length - 1];
        const measured = (next.position - previous.position) / (misses + 1);
        step = step * .3 + measured * .7;
        for (let missing = 1; missing <= misses; missing++) {
          const fraction = missing / (misses + 1);
          sequence.push({ position: previous.position + (next.position - previous.position) * fraction,
            slope: previous.slope + (next.slope - previous.slope) * fraction, strength: 0 });
        }
        sequence.push(next); misses = 0; expected = next.position + step;
      } else { misses++; expected += step * (1 + misses * .035); }
    }
    const score = sequence.reduce((sum, line) => sum + (line.strength ? 1 : -.5), 0);
    if (sequence.length >= 4 && score > bestScore) { best = sequence; bestScore = score; }
  }
  return best;
}

function intersection(vertical: Line, horizontal: Line, width: number, height: number): Point {
  const x = (vertical.position - vertical.slope * height / 2 + vertical.slope * (horizontal.position - horizontal.slope * width / 2)) / (1 - vertical.slope * horizontal.slope);
  return { x, y: horizontal.position + horizontal.slope * (x - width / 2) };
}

// Refine coarse line fits against full-resolution cross-sections. Requiring
// similar backgrounds on both sides and rejecting outliers avoids pulling a
// line toward object edges, crossings or isolated marks.
function refineLine(image: Raster, line: Line, vertical: boolean, scale: number, reducedAlong: number,
  reducedAcross: number, crossings: Line[], step: number, hint?: ReturnType<typeof parseImageColor>): Line {
  const across = vertical ? image.width : image.height, along = vertical ? image.height : image.width;
  const predict = (value: number) => (line.position + line.slope * (value * scale - .5 - reducedAlong / 2) + .5) / scale;
  const fallback: Line = { ...line, position: predict(along / 2) };
  if (!line.strength) return fallback;
  const radius = Math.max(2, Math.min(20, Math.floor(step / scale * .22)));
  const observations: { along: number; center: number }[] = [];
  const signal = (acrossPixel: number, alongPixel: number): number | undefined => {
    const x = vertical ? acrossPixel : alongPixel, y = vertical ? alongPixel : acrossPixel;
    if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
    const i = (y * image.width + x) * 4;
    if (image.data[i + 3] < 128) return;
    const r = image.data[i], g = image.data[i + 1], b = image.data[i + 2];
    if (hint) {
      const distance = Math.hypot(r - hint.r, g - hint.g, b - hint.b);
      return 255 * Math.exp(-(distance * distance) / (2 * 80 * 80));
    }
    return r * .299 + g * .587 + b * .114;
  };
  for (let sample = 1; sample < 80; sample++) {
    const alongPixel = Math.floor(sample * along / 80), alongPosition = alongPixel + .5;
    const expected = predict(alongPosition), center = Math.floor(expected);
    if (center - radius < 0 || center + radius >= across) continue;
    const reducedPosition = alongPosition * scale - .5, reducedOther = expected * scale - .5;
    if (crossings.some(other => Math.abs(reducedPosition - other.position - other.slope * (reducedOther - reducedAcross / 2)) < 3)) continue;
    const profile: number[] = [];
    for (let offset = -radius; offset <= radius; offset++) {
      const value = signal(center + offset, alongPixel);
      if (value === undefined) break;
      profile.push(value);
    }
    if (profile.length !== radius * 2 + 1) continue;
    const left = profile[0], right = profile[profile.length - 1];
    if (Math.abs(left - right) > 35) continue;
    const base = (left + right) / 2;
    let peak = 0;
    for (let i = 1; i < profile.length - 1; i++) if (Math.abs(profile[i] - base) > Math.abs(peak)) peak = profile[i] - base;
    if (Math.abs(peak) < 20) continue;
    let weighted = 0, total = 0;
    for (let i = 1; i < profile.length - 1; i++) {
      const weight = Math.max(0, Math.sign(peak) * (profile[i] - base) - Math.abs(peak) * .2);
      weighted += (center - radius + i + .5) * weight; total += weight;
    }
    if (total) observations.push({ along: alongPosition - along / 2, center: weighted / total });
  }
  if (observations.length < 8) return fallback;
  const median = (values: number[]) => {
    const sorted = values.slice().sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const offsets = observations.map(p => p.center - predict(p.along + along / 2));
  const middle = median(offsets);
  let candidates = observations.filter((_, i) => Math.abs(offsets[i] - middle) <= Math.max(2, radius * .7));
  const fit = (points: typeof observations) => {
    const x = points.reduce((sum, p) => sum + p.along, 0) / points.length;
    const y = points.reduce((sum, p) => sum + p.center, 0) / points.length;
    const variance = points.reduce((sum, p) => sum + (p.along - x) ** 2, 0);
    const slope = variance ? points.reduce((sum, p) => sum + (p.along - x) * (p.center - y), 0) / variance : line.slope;
    return { position: y - slope * x, slope };
  };
  if (candidates.length < 8) return fallback;
  let result = fit(candidates);
  const errors = candidates.map(p => Math.abs(p.center - result.position - result.slope * p.along));
  const limit = Math.max(1, median(errors) * 3);
  candidates = candidates.filter((_, i) => errors[i] <= limit);
  if (candidates.length < 8) return fallback;
  const span = Math.max(...candidates.map(p => p.along)) - Math.min(...candidates.map(p => p.along));
  if (span < along * .4) return fallback;
  result = fit(candidates);
  if (Math.abs(result.position - fallback.position) > radius ||
      Math.abs(result.slope - fallback.slope) * along / 2 > radius) return fallback;
  return { ...line, ...result };
}

export function detectGrid(image: Raster, colorHint?: string): DetectedGrid | null {
  const scale = Math.min(1, 600 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale)), height = Math.max(1, Math.round(image.height * scale));
  if (width < 30 || height < 30) return null;
  const gray = new Float32Array(width * height);
  const color = colorHint ? parseImageColor(colorHint) : undefined;
  const hint = color ? new Float32Array(width * height) : undefined;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const xx = Math.min(image.width - 1, Math.round((x + .5) / scale - .5));
    const yy = Math.min(image.height - 1, Math.round((y + .5) / scale - .5));
    const i = (yy * image.width + xx) * 4;
    gray[y * width + x] = image.data[i] * .299 + image.data[i + 1] * .587 + image.data[i + 2] * .114;
    if (color && hint) {
      const distance = Math.hypot(image.data[i] - color.r, image.data[i + 1] - color.g, image.data[i + 2] - color.b);
      hint[y * width + x] = Math.exp(-(distance * distance) / (2 * 80 * 80));
    }
  }
  const xs = regularLines(fitPencil(findLines(gray, width, height, true, hint)), width);
  const ys = regularLines(fitPencil(findLines(gray, width, height, false, hint)), height);
  if (xs.length < 4 || ys.length < 4) return null;
  const xStep = (xs[xs.length - 1].position - xs[0].position) / (xs.length - 1);
  const yStep = (ys[ys.length - 1].position - ys[0].position) / (ys.length - 1);
  if (Math.abs(xStep - yStep) / Math.max(xStep, yStep) > .3) return null;
  const corners = (): Quad => [intersection(xs[0], ys[0], width, height), intersection(xs[xs.length - 1], ys[0], width, height),
    intersection(xs[xs.length - 1], ys[ys.length - 1], width, height), intersection(xs[0], ys[ys.length - 1], width, height)];
  let quad = corners();
  while (xs.length > 4 && (quad[0].x < 0 || quad[3].x < 0)) { xs.shift(); quad = corners(); }
  while (xs.length > 4 && (quad[1].x >= width || quad[2].x >= width)) { xs.pop(); quad = corners(); }
  while (ys.length > 4 && (quad[0].y < 0 || quad[1].y < 0)) { ys.shift(); quad = corners(); }
  while (ys.length > 4 && (quad[2].y >= height || quad[3].y >= height)) { ys.pop(); quad = corners(); }
  if (!validQuad(quad) || quad.some(p => p.x < 0 || p.y < 0 || p.x >= width || p.y >= height)) return null;
  const project = imageToPlane(quad, xs.length - 1, ys.length - 1);
  const residuals = [
    ...xs.flatMap((line, i) => line.strength ? [Math.abs(project({ x: line.position, y: height / 2 }).x - i)] : []),
    ...ys.flatMap((line, i) => line.strength ? [Math.abs(project({ x: width / 2, y: line.position }).y - i)] : []),
  ];
  if (residuals.reduce((sum, error) => sum + error, 0) / residuals.length > .18 ||
      residuals.filter(error => error > .3).length > residuals.length * .25) return null;
  const left = refineLine(image, xs[0], true, scale, height, width, ys, xStep, color);
  const right = refineLine(image, xs[xs.length - 1], true, scale, height, width, ys, xStep, color);
  const top = refineLine(image, ys[0], false, scale, width, height, xs, yStep, color);
  const bottom = refineLine(image, ys[ys.length - 1], false, scale, width, height, xs, yStep, color);
  const refined: Quad = [intersection(left, top, image.width, image.height), intersection(right, top, image.width, image.height),
    intersection(right, bottom, image.width, image.height), intersection(left, bottom, image.width, image.height)];
  if (validQuad(refined) && refined.every(p => p.x >= 0 && p.y >= 0 && p.x < image.width && p.y < image.height)) quad = refined;
  else quad = quad.map(p => ({ x: (p.x + .5) / scale, y: (p.y + .5) / scale })) as Quad;
  return { quad, columns: xs.length - 1, rows: ys.length - 1 };
}
