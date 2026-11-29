// @vitest-environment happy-dom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { CanvasEditor } from './CanvasEditor';
import type { Quad } from './geometry';

const quad: Quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

function setup(mode: 'pan' | 'lasso' | 'grid') {
  const context: CanvasRenderingContext2D = Object.assign(Object.create(null), {
    putImageData: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
    arc: vi.fn(), fill: vi.fn(), fillText: vi.fn(),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const onLasso = vi.fn(), onQuad = vi.fn();
  act(() => render(<CanvasEditor raster={{ width: 100, height: 100, data: new Uint8ClampedArray(40000) }}
    mode={mode} grid={mode === 'grid'} quad={quad} columns={1} rows={1} lassos={[]} onLasso={onLasso} onQuad={onQuad} />, container));
  const stage = container.querySelector('.canvas-stage')!;
  const canvas = container.querySelector('canvas')!;
  stage.setPointerCapture = vi.fn();
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
  return { container, stage, canvas, context, onLasso, onQuad };
}

function pointer(target: Element, type: string, x: number, y: number) {
  act(() => { target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y })); });
}

afterEach(() => {
  for (const container of Array.from(document.body.children)) act(() => render(null, container));
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('pans from the surrounding stage without repainting the raster on every movement', () => {
  const { stage, canvas, context, onLasso, onQuad } = setup('pan');
  const initialDraws = vi.mocked(context.putImageData).mock.calls.length;
  expect(initialDraws).toBeGreaterThan(0);
  pointer(stage, 'pointerdown', 5, 5);
  pointer(stage, 'pointermove', 25, 15);
  pointer(stage, 'pointermove', 45, 35);
  pointer(stage, 'pointerup', 45, 35);
  expect(canvas.style.transform).toBe('translate(40px, 30px) scale(1)');
  expect(context.putImageData).toHaveBeenCalledTimes(initialDraws);
  expect(onLasso).not.toHaveBeenCalled();
  expect(onQuad).not.toHaveBeenCalled();
});

it('still draws a lasso on the image but not from the surrounding stage', () => {
  const { stage, canvas, onLasso } = setup('lasso');
  pointer(stage, 'pointerdown', 5, 5);
  pointer(stage, 'pointermove', 15, 5);
  pointer(stage, 'pointerup', 15, 15);
  expect(onLasso).not.toHaveBeenCalled();
  pointer(canvas, 'pointerdown', 10, 10);
  pointer(stage, 'pointermove', 30, 10);
  pointer(stage, 'pointermove', 30, 30);
  pointer(stage, 'pointerup', 30, 30);
  expect(onLasso).toHaveBeenCalledWith([{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 30 }]);
});

it('clears an unfinished lasso when its pointer is cancelled', () => {
  const { stage, canvas, context, onLasso } = setup('lasso');
  const initialDraws = vi.mocked(context.putImageData).mock.calls.length;
  pointer(canvas, 'pointerdown', 10, 10);
  pointer(stage, 'pointermove', 30, 10);
  pointer(stage, 'pointercancel', 30, 10);
  expect(context.putImageData).toHaveBeenCalledTimes(initialDraws + 1);
  expect(onLasso).not.toHaveBeenCalled();
});

it('still moves a grid corner when pointer capture belongs to the stage', () => {
  const { stage, canvas, onQuad } = setup('grid');
  pointer(canvas, 'pointerdown', 0, 0);
  pointer(stage, 'pointermove', 10, 15);
  pointer(stage, 'pointerup', 10, 15);
  expect(onQuad).toHaveBeenCalledWith([{ x: 10, y: 15 }, ...quad.slice(1)]);
});
