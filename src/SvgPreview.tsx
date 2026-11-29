import { useEffect, useRef, useState } from 'preact/hooks';

// SVG is created and updated outside Preact's managed tree.
export function SvgPreview({ svg }: { svg: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; panX: number; panY: number } | null>(null);
  const [view, setView] = useState({ zoom: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = svg;
    return () => { if (ref.current) ref.current.innerHTML = ''; };
  }, [svg]);
  const zoomBy = (factor: number) => setView(current => ({ ...current, zoom: Math.min(8, Math.max(.5, current.zoom * factor)) }));
  const stopDrag = (id: number) => {
    if (drag.current?.id === id) { drag.current = null; setDragging(false); }
  };
  return <div class="preview-viewer">
    <div class="preview-controls">
      <button type="button" class="button outline" aria-label="Zoom out" disabled={view.zoom <= .5} onClick={() => zoomBy(1 / 1.25)}>−</button>
      <span>{Math.round(view.zoom * 100)}%</span>
      <button type="button" class="button outline" aria-label="Zoom in" disabled={view.zoom >= 8} onClick={() => zoomBy(1.25)}>+</button>
      <button type="button" class="button outline" onClick={() => setView({ zoom: 1, x: 0, y: 0 })}>Reset view</button>
    </div>
    <div class={`svg-preview${dragging ? ' dragging' : ''}`} role="region" aria-label="SVG preview" aria-describedby="preview-help" tabIndex={0}
      onPointerDown={e => {
        if (e.button !== 0 || drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, panX: view.x, panY: view.y };
        setDragging(true);
      }}
      onPointerMove={e => {
        const start = drag.current;
        if (start?.id === e.pointerId) setView(current => ({ ...current, x: start.panX + e.clientX - start.x, y: start.panY + e.clientY - start.y }));
      }}
      onPointerUp={e => stopDrag(e.pointerId)} onPointerCancel={e => stopDrag(e.pointerId)} onLostPointerCapture={e => stopDrag(e.pointerId)}
      onKeyDown={e => {
        const movement: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
        const delta = movement[e.key];
        if (delta) { e.preventDefault(); setView(current => ({ ...current, x: current.x + delta[0], y: current.y + delta[1] })); }
      }}>
      <div ref={ref} class="svg-preview-art" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }} />
    </div>
    <small id="preview-help" class="preview-help">Drag or use arrow keys to pan; use the buttons to zoom. Reset view fits the outline.</small>
  </div>;
}
