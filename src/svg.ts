import { curveExtrema, imageToPlane, pathData, simplifyClosed, simplifyOpen, smoothPath, validQuad, type Point, type Quad } from './geometry';

export interface SvgOptions {
  width: number; height: number; imageWidthMm: number;
  grid: boolean; quad: Quad; columns: number; rows: number; spacing: number;
  tolerance: number; smooth: boolean; tension: number;
  smoothing?: number;
  stroke: string; strokeWidth: number; dash: string; fill: string; hatchColor: string;
}

export function createSvg(rings: Point[][], options: SvgOptions, edges: Point[][] = []): string {
  if (!rings.length) throw new Error('No outline found. Adjust sensitivity or draw a lasso.');
  if (!Number.isFinite(options.strokeWidth) || options.strokeWidth <= 0) throw new Error('Stroke width must be greater than zero.');
  let transform: (p: Point) => Point;
  if (options.grid) {
    if (!validQuad(options.quad)) throw new Error('Calibration corners must form a clockwise, non-crossing quadrilateral.');
    if (![options.columns, options.rows].every(n => Number.isInteger(n) && n > 0 && n <= 100) || !Number.isFinite(options.spacing) || options.spacing <= 0) throw new Error('Grid spacing must be positive; columns and rows must be whole numbers from 1 to 100.');
    transform = imageToPlane(options.quad, options.columns * options.spacing, options.rows * options.spacing, { x: options.width, y: options.height });
  } else {
    if (!Number.isFinite(options.imageWidthMm) || options.imageWidthMm <= 0) throw new Error('Enter a known image width in millimeters.');
    const scale = options.imageWidthMm / options.width;
    transform = p => ({ x: p.x * scale, y: p.y * scale });
  }
  const mapped = rings.map(ring => simplifyClosed(smoothPath(ring, options.smoothing ?? 0, true), options.tolerance).map(transform));
  const mappedEdges = edges.map(edge => simplifyOpen(smoothPath(edge, options.smoothing ?? 0, false), options.tolerance).map(transform));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [paths, closed] of [[mapped, true], [mappedEdges, false]] as const) for (const ring of paths) for (const p of options.smooth ? curveExtrema(ring, options.tension, closed) : ring) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new Error('Calibration produced invalid coordinates.');
    minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
  }
  const margin = options.strokeWidth / 2;
  const w = maxX - minX + margin * 2, h = maxY - minY + margin * 2;
  const translated = mapped.map(ring => ring.map(p => ({ x: p.x - minX + margin, y: p.y - minY + margin })));
  const translatedEdges = mappedEdges.map(edge => edge.map(p => ({ x: p.x - minX + margin, y: p.y - minY + margin })));
  const num = (n: number) => Number(n.toFixed(3));
  const patterns: Record<string, string> = {
    hatch: '<path d="M-2 2L2 -2 M0 4L4 0 M2 6L6 2"/>',
    cross: '<path d="M-2 2L2 -2 M0 4L4 0 M2 6L6 2 M-2 2L2 6 M0 0L4 4 M2 -2L6 2"/>',
    dots: '<circle cx="2" cy="2" r=".35" fill="currentColor" stroke="none"/>',
    horizontal: '<path d="M0 2H4"/>',
  };
  const hatch = patterns[options.fill];
  const defs = hatch ? `<defs><pattern id="engineering-hatch" width="4" height="4" patternUnits="userSpaceOnUse" color="${options.hatchColor}" stroke="currentColor" stroke-width=".2" fill="none">${hatch}</pattern></defs>` : '';
  const fill = hatch ? 'url(#engineering-hatch)' : options.fill;
  const dash = options.dash === 'dashed' ? ' stroke-dasharray="3 2"' : options.dash === 'dotted' ? ' stroke-dasharray=".5 1.5" stroke-linecap="round"' : '';
  const edgePath = translatedEdges.length ? `<path d="${pathData(translatedEdges, options.smooth, options.tension, false)}" fill="none" stroke="${options.stroke}" stroke-width="${options.strokeWidth}" stroke-linejoin="round"${dash}/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${num(w)}mm" height="${num(h)}mm" viewBox="0 0 ${num(w)} ${num(h)}">${defs}<path d="${pathData(translated, options.smooth, options.tension)}" fill="${fill}" fill-rule="evenodd" stroke="${options.stroke}" stroke-width="${options.strokeWidth}" stroke-linejoin="round"${dash}/>${edgePath}</svg>`;
}
