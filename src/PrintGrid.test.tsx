// @vitest-environment happy-dom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { PrintGrid } from './PrintGrid';

afterEach(() => {
  for (const container of Array.from(document.body.children)) act(() => render(null, container));
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it('updates the printable layout, validates margins, and downloads the selected PDF', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  act(() => render(<PrintGrid />, container));
  const selects = container.querySelectorAll('select');
  const margin = container.querySelector<HTMLInputElement>('input[type=number]')!;
  const button = container.querySelector<HTMLButtonElement>('button')!;
  expect([selects[0].value, margin.value]).toEqual(['A4', '10']);
  expect(container.textContent).toContain('19 × 27 whole squares (190 × 270 mm)');
  act(() => {
    selects[0].value = 'A2'; selects[0].dispatchEvent(new Event('change', { bubbles: true }));
    selects[1].value = '20'; selects[1].dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(container.textContent).toContain('20 × 28 whole squares (400 × 560 mm)');
  act(() => { margin.value = '500'; margin.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(button.disabled).toBe(true);
  expect(container.textContent).toContain('no room for a complete grid square');
  act(() => { margin.value = '10'; margin.dispatchEvent(new Event('input', { bubbles: true })); });
  expect(button.disabled).toBe(false);
  const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
  let filename = '';
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { filename = this.download; });
  act(() => { button.click(); });
  await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect(filename).toBe('grid-A2-20mm.pdf');
  expect(createUrl.mock.calls[0][0]).toBeInstanceOf(Blob);
  expect((createUrl.mock.calls[0][0] as Blob).type).toBe('application/pdf');
});
