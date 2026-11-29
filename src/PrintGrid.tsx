import { useState } from 'preact/hooks';
import { createGridPdf, gridLayout, type GridPaper, type GridSpacing } from './gridPdf';

export function PrintGrid() {
  const [paper, setPaper] = useState<GridPaper>('A4');
  const [spacing, setSpacing] = useState<GridSpacing>(10);
  const [marginText, setMarginText] = useState('10');
  const [downloadError, setDownloadError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const margin = marginText.trim() ? Number(marginText) : NaN;
  let layout: ReturnType<typeof gridLayout> | undefined;
  let layoutError = '';
  try { layout = gridLayout(paper, spacing, margin); }
  catch (error) { layoutError = error instanceof Error ? error.message : 'Unable to lay out the grid.'; }
  const download = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const pdf = await createGridPdf(paper, spacing, margin);
      const url = URL.createObjectURL(pdf.output('blob'));
      const link = document.createElement('a');
      link.href = url; link.download = `grid-${paper}-${spacing}mm.pdf`; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadError('');
    } catch (error) {
      setDownloadError(`Could not create the PDF: ${error instanceof Error ? error.message : 'Unknown error.'}`);
    } finally { setDownloading(false); }
  };
  return <details class="print-grid panel">
    <summary><span>⊞</span> Print a reference grid</summary>
    <div class="print-grid-content">
      <p>Download a one-page grid PDF; print multiple copies to make a larger grid.</p>
      <div class="print-grid-fields">
        <label class="field"><span>Paper size</span><select value={paper} disabled={downloading} onChange={e => {
          const value = e.currentTarget.value;
          setDownloadError('');
          if (value === 'A4' || value === 'A3' || value === 'A2') setPaper(value);
        }}><option value="A4">A4</option><option value="A3">A3</option><option value="A2">A2</option></select></label>
        <label class="field"><span>Square size</span><select value={spacing} disabled={downloading} onChange={e => {
          const value = e.currentTarget.value;
          setDownloadError('');
          if (value === '5') setSpacing(5);
          else if (value === '10') setSpacing(10);
          else if (value === '20') setSpacing(20);
        }}><option value="5">5 mm</option><option value="10">10 mm</option><option value="20">20 mm</option></select></label>
        <label class="field"><span>Minimum margin (mm)</span><input type="number" min="0" step="0.5" value={marginText} disabled={downloading}
          onInput={e => { setDownloadError(''); setMarginText(e.currentTarget.value); }} /></label>
      </div>
      {layout && <p>{layout.columns} × {layout.rows} whole squares ({layout.gridWidth} × {layout.gridHeight} mm). The grid is centered; margins may be larger than requested.</p>}
      {layoutError && <p class="print-grid-error" role="alert">{layoutError}</p>}
      {downloadError && <p class="print-grid-error" role="alert">{downloadError}</p>}
      <p>Print at 100% / actual size, not “fit to page”. Measure a square on the printout before use; printer scaling can change it. Trim at the outer grid lines and align adjoining lines when joining sheets.</p>
      <button class="button primary" disabled={!layout || downloading} onClick={() => void download()}>{downloading ? 'Creating PDF…' : 'Download grid PDF'}</button>
    </div>
  </details>;
}
