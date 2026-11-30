import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CanvasEditor } from './CanvasEditor';
import { SvgPreview } from './SvgPreview';
import { PrintGrid } from './PrintGrid';
import { detectGrid } from './grid';
import { createSvg, type SvgOptions } from './svg';
import type { Raster, TraceOptions } from './trace';
import { isSlowDetection, sampleImageColor, updateDetection, type DetectionSettings } from './detection';
import { rotateImage } from './rotate';
import type { Point, Quad } from './geometry';
import { TEST_SVG_PATH } from './testSvgPath';
import { createCollectionZip, type CollectionSvg } from './collectionExport';

interface Document {
  id: string; name: string; url: string; raster: Raster; rotation: number;
  detection: DetectionSettings; appliedDetection: DetectionSettings; slowDetection: boolean;
  lassos: Point[][]; gridConfirmed: boolean; flatObject: boolean; ignoreBorderMarks: boolean;
  gridColor: string | null;
  options: SvgOptions;
}

async function loadDocument(file: File): Promise<Document> {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name}: select an image file.`);
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = window.document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable in this browser.');
    ctx.drawImage(bitmap, 0, 0, width, height);
    const data = ctx.getImageData(0, 0, width, height).data;
    const quad: Quad = [{ x: width * .1, y: height * .1 }, { x: width * .9, y: height * .1 }, { x: width * .9, y: height * .9 }, { x: width * .1, y: height * .9 }];
    const detection: DetectionSettings = { mode: 'silhouette', sensitivity: 55, minArea: 25, cleanup: 0, ignoredColors: [], colorTolerance: 30, fillHoleArea: 0 };
    return {
      id: crypto.randomUUID(), name: file.name, url: URL.createObjectURL(file), raster: { width, height, data }, rotation: 0,
      detection, appliedDetection: detection, slowDetection: false, lassos: [], gridConfirmed: false, flatObject: false, ignoreBorderMarks: true, gridColor: null,
      options: { width, height, imageWidthMm: 0, grid: false, quad, columns: 10, rows: 10, spacing: 10,
        tolerance: 1.5, smoothing: 0, smooth: false, tension: .5, stroke: '#172c35', strokeWidth: .25,
        dash: 'solid', fill: 'none', hatchColor: '#172c35' },
    };
  } finally { bitmap.close(); }
}

function NumberField({ label, value, onChange, min = 0, step = 1, unit }: {
  label: string; value: number; onChange: (value: number) => void; min?: number; step?: number; unit?: string;
}) {
  return <label class="field"><span>{label}</span><div class="input-unit"><input type="number" min={min} step={step} value={value || ''} onInput={e => onChange(e.currentTarget.valueAsNumber || 0)} />{unit && <span>{unit}</span>}</div></label>;
}

function RangeField({ label, value, onChange, min, max, step = 1, hint }: {
  label: string; value: number; onChange: (value: number) => void; min: number; max: number; step?: number; hint?: string;
}) {
  return <label class="range-field"><span class="range-label"><span>{label}</span><strong>{value}</strong></span>
    <input type="range" min={min} max={max} step={step} value={value} onInput={e => onChange(e.currentTarget.valueAsNumber)} />
    {hint && <small>{hint}</small>}</label>;
}

export function App() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [activeId, setActiveId] = useState('');
  const [mode, setMode] = useState<'lasso' | 'grid' | 'pan'>('lasso');
  const [picker, setPicker] = useState<({ documentId: string } & ({ kind: 'ignored'; index: number | null } | { kind: 'grid' })) | null>(null);
  const [pickerMessage, setPickerMessage] = useState('');
  const [notice, setNotice] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [exportingCollection, setExportingCollection] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const active = documents.find(doc => doc.id === activeId);
  const update = (patch: Partial<Document>) => setDocuments(docs => docs.map(doc => doc.id === activeId ? { ...doc, ...patch } : doc));
  const changeDetection = (patch: Partial<DetectionSettings>) => {
    if (active) update(updateDetection(active.detection, active.appliedDetection, active.slowDetection, patch));
  };
  const startPicking = (index: number | null) => {
    if (!active) return;
    setPicker({ documentId: active.id, kind: 'ignored', index });
    setPickerMessage('');
  };
  const pickColor = (point: Point) => {
    if (!active || !picker || picker.documentId !== active.id) return;
    const color = sampleImageColor(active.raster, point);
    if (!color) {
      setPickerMessage('That pixel is too transparent. Choose a pixel with at least 50% opacity.');
      return;
    }
    if (picker.kind === 'grid') update({ gridColor: color });
    else {
      const ignoredColors = picker.index === null ? [...active.detection.ignoredColors, { color, mode: 'exclude' as const }]
        : active.detection.ignoredColors.map((item, index) => index === picker.index ? { ...item, color } : item);
      changeDetection({ ignoredColors });
    }
    setPicker(null);
    setPickerMessage('');
  };
  const updateOptions = (patch: Partial<SvgOptions>) => {
    if (active) {
      const calibrationChanged = ['grid', 'quad', 'columns', 'rows', 'spacing'].some(key => key in patch && patch[key as keyof SvgOptions] !== active.options[key as keyof SvgOptions]);
      update({ options: { ...active.options, ...patch }, gridConfirmed: calibrationChanged ? false : active.gridConfirmed });
    }
  };
  const request = useMemo(() => {
    if (!active || (active.options.grid && !active.gridConfirmed)) return null;
    const grid = active.options.grid ? { quad: active.options.quad, columns: active.options.columns, rows: active.options.rows,
      colorHint: active.gridColor ?? undefined } : undefined;
    const { ignoredColors, ...detection } = active.appliedDetection;
    const options: TraceOptions = { ...detection, lassos: active.lassos, grid, ignoreBorderMarks: active.ignoreBorderMarks,
      ignoredColors: ignoredColors.filter(rule => rule.mode === 'exclude').map(rule => rule.color),
      blendColors: ignoredColors.filter(rule => rule.mode === 'blend').map(rule => rule.color) };
    return { id: active.id, raster: active.raster, options };
  }, [active?.id, active?.raster, active?.appliedDetection, active?.lassos, active?.options.grid, active?.gridConfirmed,
    active?.options.quad, active?.options.columns, active?.options.rows, active?.ignoreBorderMarks, active?.gridColor]);
  const [traceState, setTraceState] = useState<{ request: typeof request; rings: Point[][]; edges: Point[][]; error: string } | null>(null);
  useEffect(() => {
    if (!request) return;
    let worker: Worker;
    try { worker = new Worker(new URL('./traceWorker.ts', import.meta.url), { type: 'module' }); }
    catch (error) {
      setTraceState({ request, rings: [], edges: [], error: `Could not start detection: ${error instanceof Error ? error.message : 'worker unavailable'}` });
      return;
    }
    worker.onmessage = (event: MessageEvent<{ rings: Point[][]; edges: Point[][]; error: string; duration: number }>) => {
      setTraceState({ request, rings: event.data.rings, edges: event.data.edges, error: event.data.error });
      setDocuments(docs => docs.map(doc => doc.id === request.id ? { ...doc, slowDetection: isSlowDetection(event.data.duration) } : doc));
    };
    worker.onerror = event => setTraceState({ request, rings: [], edges: [], error: `Detection failed: ${event.message || 'worker error'}` });
    worker.postMessage({ raster: request.raster, options: request.options });
    return () => worker.terminate();
  }, [request]);
  const running = !!request && traceState?.request !== request;
  const trace = !running && traceState?.request === request ? traceState : { rings: [], edges: [], error: '' };
  const pendingDetection = !!active && active.detection !== active.appliedDetection;
  const result = useMemo(() => {
    if (!active) return { svg: '', error: '' };
    if (active.options.grid && !active.gridConfirmed) return { svg: '', error: 'Confirm the grid calibration before exporting.' };
    if (running) return { svg: '', error: 'Detecting objects…' };
    if (trace.error) return { svg: '', error: trace.error };
    try { return { svg: createSvg(trace.rings, active.options, trace.edges), error: '' }; }
    catch (error) { return { svg: '', error: error instanceof Error ? error.message : 'Unable to create SVG.' }; }
  }, [trace, running, active?.options, active?.gridConfirmed]);

  const addFiles = async (files: FileList | File[]) => {
    const loaded: Document[] = [], errors: string[] = [];
    for (const file of Array.from(files)) {
      try { loaded.push(await loadDocument(file)); }
      catch (error) { errors.push(`${file.name}: ${error instanceof Error ? error.message : 'Could not load image.'}`); }
    }
    if (loaded.length) { setDocuments(docs => [...docs, ...loaded]); setActiveId(loaded[0].id); setMode('lasso'); setPicker(null); }
    setNotice(errors.join(' '));
  };
  const remove = (doc: Document) => {
    setPicker(null);
    URL.revokeObjectURL(doc.url);
    const remaining = documents.filter(item => item.id !== doc.id);
    setDocuments(remaining);
    if (activeId === doc.id) setActiveId(remaining[0]?.id ?? '');
  };
  const exportSvg = () => {
    if (!active || !result.svg) return;
    const url = URL.createObjectURL(new Blob([result.svg], { type: 'image/svg+xml' }));
    const link = window.document.createElement('a');
    link.href = url; link.download = `${active.name.replace(/\.[^.]+$/, '') || 'outline'}.svg`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportCollection = async () => {
    if (exportingCollection) return;
    setExportingCollection(true);
    setNotice('');
    const items: CollectionSvg[] = [];
    const skipped: string[] = [];
    for (const doc of documents) {
      if (doc.detection !== doc.appliedDetection) {
        skipped.push(`${doc.name}: apply detection settings`);
        continue;
      }
      if (doc.options.grid && !doc.gridConfirmed) {
        skipped.push(`${doc.name}: confirm the grid calibration`);
        continue;
      }
      if (doc.options.imageWidthMm <= 0 && !doc.options.grid) {
        skipped.push(`${doc.name}: enter a full image width`);
        continue;
      }
      const grid = doc.options.grid ? { quad: doc.options.quad, columns: doc.options.columns, rows: doc.options.rows,
        colorHint: doc.gridColor ?? undefined } : undefined;
      const { ignoredColors, ...detection } = doc.appliedDetection;
      const options: TraceOptions = { ...detection, lassos: doc.lassos, grid, ignoreBorderMarks: doc.ignoreBorderMarks,
        ignoredColors: ignoredColors.filter(rule => rule.mode === 'exclude').map(rule => rule.color),
        blendColors: ignoredColors.filter(rule => rule.mode === 'blend').map(rule => rule.color) };
      try {
        const svg = await new Promise<string>((resolve, reject) => {
          let worker: Worker;
          try { worker = new Worker(new URL('./traceWorker.ts', import.meta.url), { type: 'module' }); }
          catch (error) { reject(error); return; }
          worker.onmessage = event => {
            worker.terminate();
            if (event.data.error) reject(new Error(event.data.error));
            else {
              try { resolve(createSvg(event.data.rings, doc.options, event.data.edges)); }
              catch (error) { reject(error); }
            }
          };
          worker.onerror = event => { worker.terminate(); reject(new Error(event.message || 'Detection failed')); };
          worker.postMessage({ raster: doc.raster, options });
        });
        items.push({ name: doc.name, svg });
      } catch (error) {
        skipped.push(`${doc.name}: ${error instanceof Error ? error.message : 'could not trace image'}`);
      }
    }
    try {
      const blob = await createCollectionZip(items);
      const url = URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url; link.download = 'outline-studio-collection.zip'; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(skipped.length ? `Exported ${items.length} SVG${items.length === 1 ? '' : 's'}; skipped ${skipped.length}: ${skipped.join('; ')}` :
        `Exported ${items.length} SVG${items.length === 1 ? '' : 's'} in a ZIP archive.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not create the collection archive.');
    } finally {
      setExportingCollection(false);
    }
  };
  const publishTestSvg = async () => {
    if (!result.svg || publishing) return;
    setPublishing(true);
    try {
      const response = await fetch(TEST_SVG_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'image/svg+xml', 'X-Outline-Test-Publish': '1' },
        body: result.svg,
      });
      if (!response.ok) throw new Error(await response.text() || `HTTP ${response.status}`);
      setNotice(`Current SVG published locally for testing at ${TEST_SVG_PATH}.`);
    } catch (error) {
      setNotice(`Could not publish SVG for testing: ${error instanceof Error ? error.message : 'Unknown error.'}`);
    } finally { setPublishing(false); }
  };
  const autoGrid = () => {
    if (!active) return;
    setPicker(null);
    const found = detectGrid(active.raster, active.gridColor ?? undefined);
    if (!found) {
      setNotice('No reliable straight grid found. Drag the four corners to match the grid and enter its dimensions.');
      updateOptions({ grid: true }); setMode('grid'); return;
    }
    updateOptions({ grid: true, ...found }); setMode('grid');
    setNotice('Grid candidate found. Verify the corners, square count and spacing before using the measurements.');
  };
  const rotate = (direction: 'left' | 'right') => {
    if (!active) return;
    update({ ...rotateImage(active.raster, active.lassos, active.options, direction),
      rotation: (active.rotation + (direction === 'right' ? 90 : 270)) % 360 });
  };
  const o = active?.options;
  const pickingColor = !!active && picker?.documentId === active.id;

  return <div class="app">
    <header class="topbar"><div class="brand"><div class="brand-icon">◈</div><div><strong>outline<span>studio</span></strong><small>PHOTO TO VECTOR</small></div></div>
      <div class="top-note"><span class="status-dot" /> Your images stay on this device</div>
      <button class="button secondary top-add" onClick={() => inputRef.current?.click()}><span>＋</span> Add images</button>
      <input ref={inputRef} type="file" accept="image/*" multiple hidden onChange={e => { if (e.currentTarget.files) void addFiles(e.currentTarget.files); e.currentTarget.value = ''; }} />
    </header>
    <main>
      <div class="page-heading"><div><div class="eyebrow">YOUR WORKSPACE <span>/</span> IMAGE TO OUTLINE</div><h1>Make a little more <em>precise.</em></h1>
        <p>Turn photos into editable, scaled SVG outlines.</p></div><div class="heading-mark">✳</div></div>
      <PrintGrid />
      {notice && <div class="notice" role="status">{notice}<button onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}
      {!active ? <div class="empty" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (e.dataTransfer) void addFiles(e.dataTransfer.files); }}>
        <div class="empty-icon">⌁</div><h2>Start with an image</h2><p>Drop photos here or browse your files.<br />Each image gets its own workspace.</p>
        <button class="button primary" onClick={() => inputRef.current?.click()}>＋ &nbsp; Choose images</button><small>PNG, JPG, WEBP and other browser-supported images</small>
      </div> : <div class="workspace">
        <aside class="files-panel panel"><div class="panel-heading"><div><span class="section-kicker">01 / COLLECTION</span><h2>Images <span class="count">{documents.length}</span></h2></div>
          <button class="icon-button" onClick={() => inputRef.current?.click()} aria-label="Add images">＋</button></div>
          <div class="file-list">{documents.map((doc, index) => <div class={`file-card ${activeId === doc.id ? 'selected' : ''}`} key={doc.id}>
            <button class="file-select" onClick={() => { setActiveId(doc.id); setPicker(null); setNotice(''); }}><img src={doc.url} alt="" style={{ transform: `rotate(${doc.rotation}deg)` }} /><span><strong>{doc.name}</strong><small>IMAGE {String(index + 1).padStart(2, '0')} · {doc.raster.width} × {doc.raster.height}</small></span></button>
            <button class="remove" onClick={() => remove(doc)} aria-label={`Remove ${doc.name}`}>×</button></div>)}</div>
          <div class="files-foot"><span>◉</span> Processed locally<br /><small>Images stay on this device.</small></div></aside>
        <section class="canvas-panel panel"><div class="panel-heading canvas-heading"><div><span class="section-kicker">02 / EDIT IMAGE</span><h2>Define your outline</h2></div>
          <div class="tool-group"><button class={!pickingColor && mode === 'lasso' ? 'active' : ''} onClick={() => { setPicker(null); setMode('lasso'); }}>◌ &nbsp; Lasso</button>
            <button class={!pickingColor && mode === 'grid' ? 'active' : ''} onClick={() => { setPicker(null); setMode('grid'); updateOptions({ grid: true }); }}>⊞ &nbsp; Grid</button>
            <button class={!pickingColor && mode === 'pan' ? 'active' : ''} aria-pressed={!pickingColor && mode === 'pan'} onClick={() => { setPicker(null); setMode('pan'); }}>✋ &nbsp; Pan</button></div></div>
          <div class="canvas-meta"><span class="filename">{active.name}</span><span>{active.raster.width} × {active.raster.height} px</span></div>
          <div class="image-controls"><button class="button outline" onClick={() => rotate('left')}>↶ Rotate left</button><button class="button outline" onClick={() => rotate('right')}>↷ Rotate right</button></div>
          <CanvasEditor key={active.id} raster={active.raster} mode={pickingColor ? 'pick' : mode} grid={o!.grid} quad={o!.quad} columns={o!.columns} rows={o!.rows} lassos={active.lassos}
            onQuad={quad => updateOptions({ quad })} onLasso={points => update({ lassos: [...active.lassos, points] })}
            onPickColor={pickColor} onCancelColor={() => setPicker(null)} pickPurpose={picker?.kind} />
          <div class="canvas-help"><span class="help-icon">✳</span><span role={pickingColor ? 'status' : undefined}>{pickingColor ? pickerMessage || (picker?.kind === 'grid' ? 'Click a grid line to choose its color, or press Escape to cancel.' : 'Click a color on the image to ignore it, or press Escape to cancel.') : mode === 'lasso' ? 'Draw around each object to focus the trace. Leave empty to use the whole image. Select Pan to move the view.' : mode === 'grid' ? 'Drag the numbered corners to align the virtual grid with your photo. Select Pan to move the view.' : 'Drag anywhere in the image area to pan, or focus the image and use the arrow keys.'}</span>
            {pickingColor && <button class="text-button" onClick={() => setPicker(null)}>Cancel color selection</button>}
            {active.lassos.length > 0 && <button class="text-button" onClick={() => update({ lassos: [] })}>Clear lassos ({active.lassos.length})</button>}</div>
          <div class="preview-header"><div><span class="section-kicker">03 / OUTPUT</span><h2>Outline preview</h2></div><div class="output-actions">
            {import.meta.env.DEV && <button hidden data-testid="publish-test-svg" disabled={!result.svg || pendingDetection || publishing} onClick={() => void publishTestSvg()}>{publishing ? 'Publishing…' : 'Publish for testing'}</button>}
            <button class="button outline" disabled={!documents.length || exportingCollection} onClick={() => void exportCollection()}>{exportingCollection ? 'Creating ZIP…' : 'Export collection'}</button>
            <button class="button primary" disabled={!result.svg || pendingDetection} onClick={exportSvg}>↓ &nbsp; Export SVG</button></div></div>
          <div class="preview-stage">{result.svg ? <SvgPreview key={active.id} svg={result.svg} /> : <div class="preview-placeholder">◇<p>{result.error}</p></div>}</div>
          <p class="preview-caption">Dimensions include half the stroke width as padding. Review scale and shape before fabrication.</p>
        </section>
        <aside class="settings panel"><div class="panel-heading"><div><span class="section-kicker">04 / FINE TUNE</span><h2>Trace settings</h2></div><span class="sliders-icon">☷</span></div>
          <div class="setting-section"><div class="setting-title"><span>01</span> Object detection</div><p>Isolate objects against a mostly solid background.</p>
            <label class="field"><span>Detection mode</span><select value={active.detection.mode} onChange={e => {
              const mode = e.currentTarget.value;
              if (mode === 'silhouette' || mode === 'edges') changeDetection({ mode });
            }}><option value="silhouette">Silhouette and holes</option><option value="edges">Silhouette and visible edges</option></select></label>
            {active.detection.mode === 'edges' && <small>Finds contrast edges inside the detected silhouette. Texture and lighting may produce extra lines; faint details can be missed.</small>}
            <RangeField label="Sensitivity" value={active.detection.sensitivity} min={0} max={100} onChange={sensitivity => changeDetection({ sensitivity })} hint="Higher values detect subtler color differences." />
            <RangeField label="Minimum object area" value={active.detection.minArea} min={1} max={500} onChange={minArea => changeDetection({ minArea })} hint="Remove small foreground regions; in edge mode also remove edge groups with fewer pixels." />
            <RangeField label="Edge cleanup" value={active.detection.cleanup} min={0} max={3} onChange={cleanup => changeDetection({ cleanup })} hint="Remove thin protrusions; may also remove fine features." />
            <details><summary>Advanced color and texture</summary>
              <small>Exclude treats a color as background. Blend uses the surrounding classification when it is unambiguous. Either can remove real details.</small>
              {active.detection.ignoredColors.map((rule, index) => <div class="ignored-color" key={index}>
                <label class="field"><span>Ignored color {index + 1}</span><input type="color" value={rule.color} onInput={e => { setPicker(null); changeDetection({ ignoredColors: active.detection.ignoredColors.map((item, i) => i === index ? { ...item, color: e.currentTarget.value } : item) }); }} /><small aria-hidden="true">{rule.color}</small></label>
                <div class="ignored-color-actions"><button class="text-button" aria-label={`Pick ignored color ${index + 1} from image`} onClick={() => startPicking(index)}>Pick from image</button>
                  <button class="text-button" aria-label={`Remove ignored color ${index + 1}`} onClick={() => { setPicker(null); changeDetection({ ignoredColors: active.detection.ignoredColors.filter((_, i) => i !== index) }); }}>Remove</button>
                  <label class="field"><span>Color {index + 1} treatment</span><select value={rule.mode} onChange={e => {
                    const mode = e.currentTarget.value;
                    if (mode === 'exclude' || mode === 'blend') changeDetection({ ignoredColors: active.detection.ignoredColors.map((item, i) => i === index ? { ...item, mode } : item) });
                  }}><option value="exclude">Exclude</option><option value="blend">Blend with surroundings</option></select></label></div>
              </div>)}
              <button class="button outline wide" onClick={() => startPicking(null)}>Add ignored color from image</button>
              <button class="button outline wide" onClick={() => { setPicker(null); changeDetection({ ignoredColors: [...active.detection.ignoredColors, { color: '#808080', mode: 'exclude' }] }); }}>Add ignored color manually</button>
              {active.detection.ignoredColors.length > 0 && <RangeField label="Color tolerance" value={active.detection.colorTolerance} min={0} max={200} onChange={colorTolerance => changeDetection({ colorTolerance })} hint="Larger values match more similar colors." />}
              <NumberField label="Fill holes up to" value={active.detection.fillHoleArea} unit="px²" min={0} onChange={fillHoleArea => changeDetection({ fillHoleArea })} />
              <small>Zero leaves all detected holes intact.</small>
            </details>
            <button class="button outline wide" disabled={!pendingDetection || running} onClick={() => update({ appliedDetection: active.detection })}>Apply detection settings</button>
            <small role="status">{running ? 'Detecting objects…' : pendingDetection ? 'Settings changed. Apply to update the outline.' : active.slowDetection ? 'Detection is slow; changes require Apply.' : 'Detection updates automatically.'}</small>
          </div>
          <div class="setting-section"><div class="setting-title"><span>02</span> Scale & perspective</div>
            <label class="check"><input type="checkbox" checked={active.flatObject} onChange={e => update({ flatObject: e.currentTarget.checked })} /> Object is flat and lies in the reference plane</label>
            {!active.flatObject && <small>Measurements assume the object lies in the reference plane. Raised or curved objects can have inaccurate dimensions.</small>}
            <label class="check"><input type="checkbox" checked={o!.grid} onChange={e => updateOptions({ grid: e.currentTarget.checked })} /> Image contains a grid</label>
            {!o!.grid ? <><NumberField label="Known full image width" value={o!.imageWidthMm} unit="mm" min={0.01} step={1} onChange={imageWidthMm => updateOptions({ imageWidthMm })} />
              <small>Enter the real-world width represented by the entire image. No perspective correction is applied.</small></> : <>
              <button class="button outline wide" onClick={() => { setPickerMessage(''); setPicker({ documentId: active.id, kind: 'grid' }); }}>Pick grid line color from image</button>
              {active.gridColor && <div class="grid-color-hint"><label class="field"><span>Grid color hint</span><input type="color" value={active.gridColor} onInput={e => update({ gridColor: e.currentTarget.value })} /></label>
                <span>{active.gridColor}</span><button class="text-button" onClick={() => update({ gridColor: null })}>Clear hint</button></div>}
              <small>Optional hint for detection and grid removal, not proof that every matching pixel is a grid line. After choosing it, detect the grid again and verify the result.</small>
              <button class="button outline wide" onClick={autoGrid}>✧ &nbsp; Detect grid automatically</button>
              <div class="field-grid"><NumberField label="Grid spacing" value={o!.spacing} unit="mm" min={0.01} step={0.1} onChange={spacing => updateOptions({ spacing })} />
                <NumberField label="Columns" value={o!.columns} min={1} onChange={columns => updateOptions({ columns })} />
                <NumberField label="Rows" value={o!.rows} min={1} onChange={rows => updateOptions({ rows })} /></div>
              <small>Enter the real-world size of one grid square. Detection finds the grid lines, not their physical spacing.</small>
              <small>Set the number of grid squares between the four corner handles. Verify before confirming. Thin details resembling the grid may be lost, and grid artifacts can remain.</small>
              <label class="check"><input type="checkbox" checked={active.ignoreBorderMarks} onChange={e => update({ ignoreBorderMarks: e.currentTarget.checked })} /> Ignore small marks near image edges</label>
              <small>Disable or draw a lasso to avoid filtering small objects near the edge.</small>
              <button class="button outline wide" onClick={() => update({ gridConfirmed: true })}>{active.gridConfirmed ? '✓ Grid calibration confirmed' : 'Confirm grid calibration'}</button>
              <small>Adjusting the handles, spacing or counts requires confirmation again.</small></>}
          </div>
          <div class="setting-section"><div class="setting-title"><span>03</span> Path geometry</div>
            <label class="field"><span>Path type</span><select value={o!.smooth ? 'curves' : 'lines'} onChange={e => updateOptions({ smooth: e.currentTarget.value === 'curves' })}><option value="lines">Straight lines</option><option value="curves">Catmull-Rom curves</option></select></label>
            <RangeField label="Edge smoothing" value={o!.smoothing ?? 0} min={0} max={10} onChange={smoothing => updateOptions({ smoothing })} hint="Smooth all paths; higher values can round corners and alter dimensions." />
            <RangeField label="Simplification" value={o!.tolerance} min={0} max={10} step={0.5} onChange={tolerance => updateOptions({ tolerance })} hint="Higher values use fewer points." />
            {o!.smooth && <RangeField label="Curve tension" value={o!.tension} min={0} max={1} step={0.1} onChange={tension => updateOptions({ tension })} />}
          </div>
          <div class="setting-section"><div class="setting-title"><span>04</span> SVG styling</div>
            <div class="field-grid two"><label class="field"><span>Line color</span><input type="color" value={o!.stroke} onInput={e => updateOptions({ stroke: e.currentTarget.value })} /></label>
              <NumberField label="Line width" value={o!.strokeWidth} unit="mm" min={0.01} step={0.05} onChange={strokeWidth => updateOptions({ strokeWidth })} /></div>
            <label class="field"><span>Line pattern</span><select value={o!.dash} onChange={e => updateOptions({ dash: e.currentTarget.value })}><option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></select></label>
            <label class="field"><span>Fill</span><select value={o!.fill} onChange={e => updateOptions({ fill: e.currentTarget.value })}><option value="none">None</option><option value="#d8e8e4">Solid light teal</option><option value={o!.hatchColor}>Solid chosen color</option><option value="hatch">Diagonal hatch</option><option value="cross">Cross hatch</option><option value="horizontal">Horizontal hatch</option><option value="dots">Stipple</option></select></label>
            <label class="field"><span>Fill / hatch color</span><input type="color" value={o!.hatchColor} onInput={e => {
              const hatchColor = e.currentTarget.value;
              updateOptions({ hatchColor, fill: o!.fill === o!.hatchColor ? hatchColor : o!.fill });
            }} /></label>
          </div>
        </aside>
      </div>}
      <footer><span>OUTLINE STUDIO <b>✳</b> BUILT FOR MAKING</span><span>Careful traces start with a clear photo.</span></footer>
    </main>
  </div>;
}
