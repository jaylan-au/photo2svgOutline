import { traceImage, type Raster, type TraceOptions } from './trace';

self.onmessage = (event: MessageEvent<{ raster: Raster; options: TraceOptions }>) => {
  const start = performance.now();
  try {
    const rings = traceImage(event.data.raster, event.data.options);
    self.postMessage({ rings, error: '', duration: performance.now() - start });
  } catch (error) {
    self.postMessage({ rings: [], error: error instanceof Error ? error.message : 'Unable to trace the image.', duration: performance.now() - start });
  }
};
