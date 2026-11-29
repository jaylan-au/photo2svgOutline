# Real-photo regression fixtures

Place JPEG photographs in this directory and add metadata to `manifest.json`.
The fixture harness is optional: missing files are reported as skipped.

Each fixture should include:

- A shareable photograph and any relevant source/license note.
- Annotated grid line positions or object bounds.
- Tolerances for grid geometry and outline extraction.
- A short description of lighting, perspective, occlusion and known limitations.

The harness checks geometry and raster output. It does not claim physical
calibration; physical dimensions require a printed and measured reference.
