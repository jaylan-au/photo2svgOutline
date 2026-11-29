import type { jsPDF } from 'jspdf';

export type GridPaper = 'A4' | 'A3' | 'A2';
export type GridSpacing = 5 | 10 | 20;

const paperSizes: Record<GridPaper, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  A2: { width: 420, height: 594 },
};

export function gridLayout(paper: GridPaper, spacing: GridSpacing, margin: number) {
  const size = paperSizes[paper];
  if (!size) throw new Error('Choose a supported paper size.');
  if (![5, 10, 20].includes(spacing)) throw new Error('Choose a supported grid spacing.');
  if (!Number.isFinite(margin) || margin < 0) throw new Error('Enter a non-negative margin in millimeters.');
  const columns = Math.floor((size.width - 2 * margin) / spacing);
  const rows = Math.floor((size.height - 2 * margin) / spacing);
  if (columns < 1 || rows < 1) throw new Error('The margin leaves no room for a complete grid square.');
  const width = columns * spacing, height = rows * spacing;
  return { ...size, columns, rows, gridWidth: width, gridHeight: height,
    left: (size.width - width) / 2, top: (size.height - height) / 2 };
}

export async function createGridPdf(paper: GridPaper, spacing: GridSpacing, margin: number): Promise<jsPDF> {
  const layout = gridLayout(paper, spacing, margin);
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: [layout.width, layout.height], orientation: 'portrait', precision: 5 });
  pdf.setDrawColor(0);
  pdf.setLineWidth(.4);
  // Clip outer strokes to the grid boundary so the requested margins remain
  // clear while the line centers stay exactly one square apart at the seams.
  pdf.saveGraphicsState();
  pdf.rect(layout.left, layout.top, layout.gridWidth, layout.gridHeight, null);
  pdf.clip();
  pdf.discardPath();
  for (let x = 0; x <= layout.columns; x++) {
    const position = layout.left + x * spacing;
    pdf.line(position, layout.top, position, layout.top + layout.gridHeight);
  }
  for (let y = 0; y <= layout.rows; y++) {
    const position = layout.top + y * spacing;
    pdf.line(layout.left, position, layout.left + layout.gridWidth, position);
  }
  pdf.restoreGraphicsState();
  return pdf;
}
