import { useEffect, useRef } from 'preact/hooks';
import { projectiveMap, validQuad, type Point, type Quad } from './geometry';
import type { Raster } from './trace';

interface Props {
  raster: Raster; mode: 'lasso' | 'grid'; grid: boolean; quad: Quad;
  columns: number; rows: number; lassos: Point[][];
  onQuad: (quad: Quad) => void; onLasso: (points: Point[]) => void;
}

export function CanvasEditor(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const gesture = useRef<{ corner?: number; points?: Point[] } | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = props.raster.width;
    canvas.height = props.raster.height;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(props.raster.data), props.raster.width, props.raster.height), 0, 0);
    const scale = props.raster.width / Math.max(canvas.clientWidth, 1);
    ctx.lineWidth = 2 * scale;
    const drawLasso = (points: Point[]) => {
      if (!points.length) return;
      ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
      points.slice(1).forEach(p => ctx.lineTo(p.x, p.y));
      ctx.closePath(); ctx.fillStyle = 'rgba(27, 194, 167, .15)'; ctx.fill();
      ctx.strokeStyle = '#22dbbd'; ctx.stroke();
    };
    props.lassos.forEach(drawLasso);
    if (gesture.current?.points) drawLasso(gesture.current.points);
    if (props.grid) {
      const { quad, columns, rows } = props;
      if (validQuad(quad) && columns > 0 && rows > 0) {
        try {
          const toImage = projectiveMap([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], quad);
          ctx.strokeStyle = 'rgba(255, 202, 86, .8)';
          for (let x = 0; x <= Math.min(columns, 100); x++) {
            const a = toImage({ x: x / columns, y: 0 }), b = toImage({ x: x / columns, y: 1 });
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
          for (let y = 0; y <= Math.min(rows, 100); y++) {
            const a = toImage({ x: 0, y: y / rows }), b = toImage({ x: 1, y: y / rows });
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        } catch {
          // Invalid corner arrangements are reported by SVG calibration.
        }
      }
      quad.forEach((p, i) => {
        ctx.beginPath(); ctx.arc(p.x, p.y, 7 * scale, 0, Math.PI * 2);
        ctx.fillStyle = '#ffca56'; ctx.fill(); ctx.strokeStyle = '#16212b'; ctx.stroke();
        ctx.fillStyle = '#16212b'; ctx.font = `bold ${9 * scale}px sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), p.x, p.y);
      });
    }
  });

  const position = (event: PointerEvent): Point => {
    const canvas = ref.current!, box = canvas.getBoundingClientRect();
    return { x: Math.max(0, Math.min(canvas.width, (event.clientX - box.left) * canvas.width / box.width)),
      y: Math.max(0, Math.min(canvas.height, (event.clientY - box.top) * canvas.height / box.height)) };
  };
  const down = (event: PointerEvent) => {
    const p = position(event), current = latest.current;
    if (current.mode === 'grid' && current.grid) {
      const radius = current.raster.width / Math.max(ref.current!.clientWidth, 1) * 20;
      const index = current.quad.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) <= radius);
      if (index < 0) return;
      gesture.current = { corner: index };
    } else if (current.mode === 'lasso') gesture.current = { points: [p] };
    else return;
    ref.current!.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    if (!gesture.current) return;
    const p = position(event);
    if (gesture.current.corner !== undefined) {
      const quad = [...latest.current.quad] as Quad;
      quad[gesture.current.corner] = p;
      latest.current.onQuad(quad);
    } else if (gesture.current.points) {
      const points = gesture.current.points;
      if (Math.hypot(p.x - points[points.length - 1].x, p.y - points[points.length - 1].y) > 3) points.push(p);
      // Repaint the in-progress gesture without putting the raster in Preact state.
      const ctx = ref.current!.getContext('2d');
      if (ctx && points.length > 1) {
        ctx.strokeStyle = '#22dbbd'; ctx.lineWidth = currentScale();
        ctx.beginPath(); ctx.moveTo(points[points.length - 2].x, points[points.length - 2].y);
        ctx.lineTo(p.x, p.y); ctx.stroke();
      }
    }
  };
  const currentScale = () => 2 * latest.current.raster.width / Math.max(ref.current!.clientWidth, 1);
  const up = () => {
    const points = gesture.current?.points;
    gesture.current = null;
    if (points && points.length >= 3) latest.current.onLasso(points);
  };
  return <canvas ref={ref} class={`editor-canvas ${props.mode}`} style={{ width: `min(100%, ${510 * props.raster.width / props.raster.height}px)` }}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Image editor: draw a lasso or drag grid corners" />;
}
