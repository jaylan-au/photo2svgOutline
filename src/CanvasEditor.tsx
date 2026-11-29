import { useEffect, useRef, useState } from 'preact/hooks';
import { imagePointFromClient, projectiveMap, validQuad, type Point, type Quad } from './geometry';
import type { Raster } from './trace';

interface Props {
  raster: Raster; mode: 'lasso' | 'grid' | 'pan' | 'pick'; grid: boolean; quad: Quad;
  columns: number; rows: number; lassos: Point[][];
  onQuad: (quad: Quad) => void; onLasso: (points: Point[]) => void;
  onPickColor: (point: Point) => void; onCancelColor: () => void;
  pickPurpose?: 'grid' | 'ignored';
}

export function CanvasEditor(props: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; corner?: number; points?: Point[]; pan?: { x: number; y: number; startX: number; startY: number } } | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [redraw, setRedraw] = useState(0);

  useEffect(() => {
    if (props.mode === 'pick' && ref.current) {
      ref.current.focus({ preventScroll: true });
      ref.current.scrollIntoView({ block: 'center' });
    }
  }, [props.mode]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = props.raster.width;
    canvas.height = props.raster.height;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(props.raster.data), props.raster.width, props.raster.height), 0, 0);
    const scale = props.raster.width / Math.max(canvas.getBoundingClientRect().width, 1);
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
  }, [props.raster, props.lassos, props.grid, props.quad, props.columns, props.rows, view.zoom, redraw]);

  const position = (event: PointerEvent): Point => {
    const canvas = ref.current!, box = canvas.getBoundingClientRect();
    return imagePointFromClient({ x: event.clientX, y: event.clientY }, box, { x: canvas.width, y: canvas.height });
  };
  const down = (event: PointerEvent) => {
    if (event.button !== 0 || gesture.current) return;
    const current = latest.current;
    if (current.mode === 'pan') {
      gesture.current = { id: event.pointerId, pan: { x: event.clientX, y: event.clientY, startX: view.x, startY: view.y } };
    } else {
      if (event.target !== ref.current) return;
      const p = position(event);
      if (current.mode === 'pick') {
        current.onPickColor(p);
        return;
      } else if (current.mode === 'grid' && current.grid) {
        const radius = current.raster.width / Math.max(ref.current!.getBoundingClientRect().width, 1) * 20;
        const index = current.quad.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) <= radius);
        if (index < 0) return;
        gesture.current = { id: event.pointerId, corner: index };
      } else if (current.mode === 'lasso') gesture.current = { id: event.pointerId, points: [p] };
      else return;
    }
    stageRef.current!.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent) => {
    if (!gesture.current || gesture.current.id !== event.pointerId) return;
    if (gesture.current.pan) {
      const pan = gesture.current.pan;
      setView(current => ({ ...current, x: pan.startX + event.clientX - pan.x, y: pan.startY + event.clientY - pan.y }));
      return;
    }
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
  const currentScale = () => 2 * latest.current.raster.width / Math.max(ref.current!.getBoundingClientRect().width, 1);
  const up = (event: PointerEvent, cancelled = false) => {
    if (gesture.current?.id !== event.pointerId) return;
    const points = gesture.current?.points;
    gesture.current = null;
    if (points) {
      if (!cancelled && points.length >= 3) latest.current.onLasso(points);
      else setRedraw(current => current + 1);
    }
  };
  const zoomBy = (factor: number) => setView(current => ({ ...current, zoom: Math.min(8, Math.max(.5, current.zoom * factor)) }));
  return <>
    <div class="image-controls">
      <button class="button outline" aria-label="Zoom out image" disabled={view.zoom <= .5} onClick={() => zoomBy(1 / 1.25)}>−</button>
      <span>{Math.round(view.zoom * 100)}%</span>
      <button class="button outline" aria-label="Zoom in image" disabled={view.zoom >= 8} onClick={() => zoomBy(1.25)}>+</button>
      <button class="button outline" onClick={() => setView({ zoom: 1, x: 0, y: 0 })}>Reset image view</button>
    </div>
    <div ref={stageRef} class={`canvas-stage ${props.mode}`} onPointerDown={down} onPointerMove={move}
      onPointerUp={e => up(e)} onPointerCancel={e => up(e, true)} onLostPointerCapture={e => up(e, true)}>
      <canvas ref={ref} class={`editor-canvas ${props.mode}`}
      style={{ width: `min(100%, ${510 * props.raster.width / props.raster.height}px)`, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
      onKeyDown={e => {
        if (e.key === 'Escape' && props.mode === 'pick') { e.preventDefault(); props.onCancelColor(); return; }
        const movement: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
        const delta = movement[e.key];
        if (delta) { e.preventDefault(); setView(current => ({ ...current, x: current.x + delta[0], y: current.y + delta[1] })); }
      }}
      tabIndex={0} aria-label={props.mode === 'pick' ? props.pickPurpose === 'grid' ? 'Image editor: click a grid line color, or press Escape to cancel' : 'Image editor: click a color to ignore, or press Escape to cancel' : 'Image editor: draw a lasso, drag grid corners, or use arrow keys to pan'} /></div>
  </>;
}
