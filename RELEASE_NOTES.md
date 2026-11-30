# Release notes

## Unreleased

- Added an optional Canny-style internal-edge mode alongside silhouette tracing,
  and a whole-path smoothing control. Both can alter or miss real details.
- Collection export skips images with unapplied detection settings.
- Added collection ZIP export for every export-ready image, with collision-safe
  filenames and a clear summary of skipped documents.
- Added a portable real-photo fixture manifest and Vitest harness under
  `test-fixtures/real-photo`.
- Restricted grid-color removal to calibrated grid-line neighborhoods to
  preserve grid-colored detail away from the grid.
- Added an optional per-color Blend treatment for consistently surrounded
  regions, alongside the existing Exclude treatment.
- Increased printed grid line thickness to 0.4 mm.
- Refined automatic grid fits against full-resolution line centers.
- Added an optional sampled grid-line color hint for detection and grid removal.
- Added printable reference-grid PDFs for A4, A3 and A2 paper with configurable
  margins and whole 5, 10 or 20 mm squares.
- Added an image eyedropper to add or replace ignored colors.
- Fixed slow image panning on large photos and allowed dragging from the
  surrounding image area in Pan mode.
- Added zoom, pan and reset controls to the input image editor.
- Enlarged the outline preview to match the image editor.
- Added left and right image rotation, retaining lasso and grid alignment.
- Moved tracing to a background worker with progress feedback and an Apply
  button for object-detection settings when the previous trace was slow.
- Hid the development-only publish button from the interface while retaining
  programmatic access for browser tests.
- Added advanced color exclusions and an optional maximum hole-fill area for
  mottled objects.
- Avoid restoring grid-colored components solely because they are inside a lasso
  when distinct foreground has already been found.
- Added pan, zoom and reset controls to the SVG preview, and increased the
  maximum processed image dimension from 1200 to 2400 pixels.
- Improved automatic detection of rotated and perspective grids, added
  grid-aware outline extraction and a flat-object measurement hint.
- Clarified that the user supplies physical grid spacing, which defaults to 10 mm.
- Added an optional filter for small marks near image edges in grid mode.
- Added synthetic light/dark grid tests and optional regression checks for the
  supplied photographs; fixed oversized SVG previews.
- Added an opt-in, development-only endpoint for retrieving the latest
  explicitly published SVG when browser downloads are inaccessible to tests.

## 0.1.0 — initial workspace

- Added independent image workspaces, lasso hints, silhouette and hole tracing,
  sensitivity and cleanup controls, and line or Catmull-Rom output.
- Added manual four-corner projective grid calibration and conservative
  front-facing automatic grid detection, explicit calibration confirmation,
  plus a known-image-width scale.
- Added line styling, solid and engineering hatch fills, SVG preview and export.
- Added a synthetic algorithm test suite. See PROJECT.md for measurement
  assumptions and explicitly deferred features.
