export interface Point { x: number; y: number }
export type Quad = [Point, Point, Point, Point];

export function imagePointFromClient(point: Point, bounds: { left: number; top: number; width: number; height: number }, size: Point): Point {
  return { x: Math.max(0, Math.min(size.x, (point.x - bounds.left) * size.x / bounds.width)),
    y: Math.max(0, Math.min(size.y, (point.y - bounds.top) * size.y / bounds.height)) };
}

export function insidePolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) &&
      point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

// Solve the projective transform from four image corners to a rectangular plane.
// Keeping the calculation in image coordinates avoids assuming affine perspective.
export function imageToPlane(quad: Quad, width: number, height: number, imageSize?: Point): (point: Point) => Point {
  const targets: Quad = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  return projectiveMap(quad, targets, imageSize);
}

export function projectiveMap(quad: Quad, targets: Quad, imageSize?: Point): (point: Point) => Point {
  const rows: number[][] = [];
  quad.forEach(({ x, y }, i) => {
    const { x: u, y: v } = targets[i];
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let col = 0; col < 8; col++) {
    let pivot = col;
    for (let row = col + 1; row < 8; row++) if (Math.abs(rows[row][col]) > Math.abs(rows[pivot][col])) pivot = row;
    [rows[col], rows[pivot]] = [rows[pivot], rows[col]];
    if (Math.abs(rows[col][col]) < 1e-10) throw new Error('Calibration corners are invalid or too close together.');
    const divisor = rows[col][col];
    for (let j = col; j <= 8; j++) rows[col][j] /= divisor;
    for (let row = 0; row < 8; row++) {
      if (row === col) continue;
      const factor = rows[row][col];
      for (let j = col; j <= 8; j++) rows[row][j] -= factor * rows[col][j];
    }
  }
  const h = rows.map(row => row[8]);
  if (imageSize) {
    const denominators = [1, 1 + h[6] * imageSize.x, 1 + h[7] * imageSize.y, 1 + h[6] * imageSize.x + h[7] * imageSize.y];
    if (denominators.some(d => d < 1e-8)) throw new Error('Calibration crosses the perspective horizon within the image. Adjust the corners.');
  }
  return ({ x, y }) => {
    const d = h[6] * x + h[7] * y + 1;
    if (Math.abs(d) < 1e-9) throw new Error('Calibration cannot project the entire outline. Adjust the corners.');
    return { x: (h[0] * x + h[1] * y + h[2]) / d, y: (h[3] * x + h[4] * y + h[5]) / d };
  };
}

export function validQuad(quad: Quad): boolean {
  const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  return quad.every((p, i) => cross(p, quad[(i + 1) % 4], quad[(i + 2) % 4]) > 1e-4);
}

export function simplifyClosed(points: Point[], tolerance: number): Point[] {
  if (points.length <= 4 || tolerance <= 0) return points;
  const corners = points.filter((p, i) => {
    const a = points[(i - 1 + points.length) % points.length], b = points[(i + 1) % points.length];
    return (p.x - a.x) * (b.y - p.y) !== (p.y - a.y) * (b.x - p.x);
  });
  if (corners.length >= 3) points = corners;
  if (points.length <= 4) return points;
  // Split the ring at a distant point so Douglas-Peucker never sees identical endpoints.
  let far = 1;
  for (let i = 2; i < points.length; i++) {
    if (distanceSquared(points[0], points[i]) > distanceSquared(points[0], points[far])) far = i;
  }
  const simplify = (part: Point[]): Point[] => {
    if (part.length <= 2) return part;
    const a = part[0], b = part[part.length - 1];
    const len = distanceSquared(a, b);
    let max = 0, index = 0;
    for (let i = 1; i < part.length - 1; i++) {
      const p = part[i];
      const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len)) : 0;
      const d = distanceSquared(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      if (d > max) { max = d; index = i; }
    }
    if (max <= tolerance * tolerance) return [a, b];
    return [...simplify(part.slice(0, index + 1)).slice(0, -1), ...simplify(part.slice(index))];
  };
  const result = [...simplify(points.slice(0, far + 1)).slice(0, -1), ...simplify([...points.slice(far), points[0]]).slice(0, -1)];
  return result.length >= 3 ? result : points;
}

function distanceSquared(a: Point, b: Point): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

export function simplifyOpen(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2 || tolerance <= 0) return points;
  const keep = new Uint8Array(points.length), ranges: [number, number][] = [[0, points.length - 1]];
  keep[0] = keep[points.length - 1] = 1;
  while (ranges.length) {
    const [start, end] = ranges.pop()!;
    const a = points[start], b = points[end], length = distanceSquared(a, b);
    let max = tolerance * tolerance, index = -1;
    for (let i = start + 1; i < end; i++) {
      const p = points[i];
      const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length)) : 0;
      const d = distanceSquared(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
      if (d > max) { max = d; index = i; }
    }
    if (index >= 0) { keep[index] = 1; ranges.push([start, index], [index, end]); }
  }
  return points.filter((_, i) => keep[i]);
}

export function smoothPath(points: Point[], iterations: number, closed: boolean): Point[] {
  let result = points;
  for (let pass = 0; pass < iterations; pass++) {
    result = result.map((p, i) => {
      if (!closed && (i === 0 || i === result.length - 1)) return p;
      const a = result[(i - 1 + result.length) % result.length], b = result[(i + 1) % result.length];
      return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
    });
  }
  return result;
}

function controls(points: Point[], i: number, tension: number, closed: boolean): [Point, Point] {
  const p0 = points[closed ? (i - 1 + points.length) % points.length : Math.max(0, i - 1)], p1 = points[i];
  const p2 = points[(i + 1) % points.length], p3 = points[closed ? (i + 2) % points.length : Math.min(points.length - 1, i + 2)];
  const k = (1 - tension) / 6;
  return [{ x: p1.x + (p2.x - p0.x) * k, y: p1.y + (p2.y - p0.y) * k },
    { x: p2.x - (p3.x - p1.x) * k, y: p2.y - (p3.y - p1.y) * k }];
}

// Cubic extrema can lie outside the points being interpolated, so compute them
// before cropping the SVG rather than clipping smoothed parts at the viewBox.
export function curveExtrema(points: Point[], tension: number, closed = true): Point[] {
  const extrema = [...points];
  for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
    const p0 = points[i], p3 = points[(i + 1) % points.length], [p1, p2] = controls(points, i, tension, closed);
    const roots = (v0: number, v1: number, v2: number, v3: number): number[] => {
      const a = -v0 + 3 * v1 - 3 * v2 + v3, b = 2 * (v0 - 2 * v1 + v2), c = v1 - v0;
      if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : [-c / b];
      const d = b * b - 4 * a * c;
      return d < 0 ? [] : [(-b + Math.sqrt(d)) / (2 * a), (-b - Math.sqrt(d)) / (2 * a)];
    };
    for (const t of [...roots(p0.x, p1.x, p2.x, p3.x), ...roots(p0.y, p1.y, p2.y, p3.y)]) {
      if (t <= 0 || t >= 1) continue;
      const u = 1 - t;
      extrema.push({ x: u ** 3 * p0.x + 3 * u ** 2 * t * p1.x + 3 * u * t ** 2 * p2.x + t ** 3 * p3.x,
        y: u ** 3 * p0.y + 3 * u ** 2 * t * p1.y + 3 * u * t ** 2 * p2.y + t ** 3 * p3.y });
    }
  }
  return extrema;
}

export function pathData(rings: Point[][], smooth: boolean, tension: number, closed = true): string {
  const n = (value: number) => Number(value.toFixed(3)).toString();
  return rings.map(points => {
    if (points.length < (closed ? 3 : 2)) return '';
    let path = `M${n(points[0].x)} ${n(points[0].y)}`;
    for (let i = 0; i < points.length - (closed ? 0 : 1); i++) {
      const p2 = points[(i + 1) % points.length];
      if (smooth) {
        const [a, b] = controls(points, i, tension, closed);
        path += ` C${n(a.x)} ${n(a.y)} ${n(b.x)} ${n(b.y)} ${n(p2.x)} ${n(p2.y)}`;
      } else path += ` L${n(p2.x)} ${n(p2.y)}`;
    }
    return closed ? `${path} Z` : path;
  }).join(' ');
}
