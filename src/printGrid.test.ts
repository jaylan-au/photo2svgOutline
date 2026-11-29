import { describe, expect, it } from 'vitest';
import { createGridPdf, gridLayout, type GridPaper, type GridSpacing } from './gridPdf';

const mmPerPoint = 25.4 / 72;
const cases: [GridPaper, GridSpacing][] = [
  ['A4', 5], ['A4', 10], ['A4', 20],
  ['A3', 5], ['A3', 10], ['A3', 20],
  ['A2', 5], ['A2', 10], ['A2', 20],
];

describe('printable grid PDF', () => {
  it.each(cases)('writes a correctly sized %s page with complete %i mm squares', async (paper, spacing) => {
    const layout = gridLayout(paper, spacing, 10);
    const pdf = (await createGridPdf(paper, spacing, 10)).output();
    expect(pdf.startsWith('%PDF-')).toBe(true);
    const mediaBox = pdf.match(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/);
    expect(mediaBox).not.toBeNull();
    expect(Number(mediaBox![1]) * mmPerPoint).toBeCloseTo(layout.width, 4);
    expect(Number(mediaBox![2]) * mmPerPoint).toBeCloseTo(layout.height, 4);
    expect(layout.left).toBeGreaterThanOrEqual(10);
    expect(layout.top).toBeGreaterThanOrEqual(10);
    expect(layout.width - layout.left - layout.gridWidth).toBeGreaterThanOrEqual(10);
    expect(layout.height - layout.top - layout.gridHeight).toBeGreaterThanOrEqual(10);

    const stream = pdf.match(/stream\n([\s\S]*?)\nendstream/)?.[1];
    expect(stream).toBeDefined();
    const widths = [...stream!.matchAll(/(?:^|\n)([\d.]+) w(?=\n)/g)];
    expect(Number(widths[widths.length - 1][1]) * mmPerPoint).toBeCloseTo(.4, 4);
    const clip = stream!.match(/([\d.]+) ([\d.]+) ([\d.]+) (-[\d.]+) re\nW\nn/);
    expect(clip).not.toBeNull();
    expect(Number(clip![1]) * mmPerPoint).toBeCloseTo(layout.left, 4);
    expect(Number(clip![2]) * mmPerPoint).toBeCloseTo(layout.height - layout.top, 4);
    expect(Number(clip![3]) * mmPerPoint).toBeCloseTo(layout.gridWidth, 4);
    expect(-Number(clip![4]) * mmPerPoint).toBeCloseTo(layout.gridHeight, 4);

    const lines = [...stream!.matchAll(/([\d.]+) ([\d.]+) m\n([\d.]+) ([\d.]+) l\nS/g)]
      .map(match => match.slice(1).map(value => Number(value) * mmPerPoint));
    expect(lines).toHaveLength(layout.columns + layout.rows + 2);
    for (let x = 0; x <= layout.columns; x++) {
      expect(lines[x][0]).toBeCloseTo(layout.left + x * spacing, 4);
      expect(lines[x][2]).toBeCloseTo(layout.left + x * spacing, 4);
      expect(lines[x][1]).toBeCloseTo(layout.height - layout.top, 4);
      expect(lines[x][3]).toBeCloseTo(layout.top, 4);
    }
    for (let y = 0; y <= layout.rows; y++) {
      const line = lines[layout.columns + 1 + y];
      expect(line[0]).toBeCloseTo(layout.left, 4);
      expect(line[2]).toBeCloseTo(layout.width - layout.left, 4);
      expect(line[1]).toBeCloseTo(layout.height - layout.top - y * spacing, 4);
      expect(line[3]).toBeCloseTo(layout.height - layout.top - y * spacing, 4);
    }
  });

  it('handles custom margins and rejects invalid or unusable margins', () => {
    const layout = gridLayout('A4', 20, 12.5);
    expect(layout.left).toBeGreaterThanOrEqual(12.5);
    expect(layout.top).toBeGreaterThanOrEqual(12.5);
    expect(() => gridLayout('A4', 10, -1)).toThrow(/non-negative/);
    expect(() => gridLayout('A4', 10, NaN)).toThrow(/non-negative/);
    expect(() => gridLayout('A4', 20, 100)).toThrow(/complete grid square/);
  });
});
