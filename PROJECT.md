# Outline Studio

A browser-based, local-first workspace for turning individual photos into
editable, physically sized SVG outlines. Images are processed on the device.
Each image has independent settings.

## Run and verify

Requires Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev
npm test
npm run test:samples
npm run build
```

Open the address printed by Vite. Add one or more images, enter the known
real-world width of the **entire photo** or configure a grid, adjust detection,
then export each image's SVG individually.

### Printing a reference grid

Open **Print a reference grid**, choose A4, A3 or A2 paper and 5, 10 or
20 mm square spacing, and download the PDF. The default minimum margin is
10 mm on each edge and can be changed. The centered grid contains only whole
squares with 0.4 mm lines, so the actual margins may be larger. Print at actual size (100%),
not fit-to-page, then measure the printed squares before using them for scale.
Printer hardware and settings can alter or clip the output. To join copies,
trim at the outer grid lines and align the lines along the joins; use the same
paper, spacing and print settings for each copy.

`npm run test:samples` checks the locally supplied `test-samples/IMG_5773.JPG`
and `IMG_5772.JPG` when present. The sample folder is intentionally ignored by
Git; missing photos are reported as skipped. The tests check grid-line
alignment, adjacent-square scale and expected foreground boundaries, not a
physical measurement of the objects.

### Accessing SVG output in browser tests

The browser's download mechanism may not give automated tools access to the
downloaded file. With `npm run dev`, the test-only publish button is hidden
from the interface. After generating an SVG, browser automation or the browser
console can invoke `document.querySelector('[data-testid="publish-test-svg"]').click()`
to explicitly make the current SVG available as text at:

```sh
curl http://127.0.0.1:5173/__outline_test__/latest.svg
```

Use the port printed by Vite if 5173 is occupied. No SVG is published
automatically, and normal exports still download as before. Publishing replaces
the previous snapshot; later edits do not update it until the button is clicked
again. The endpoint returns 404 before the first publish, stores at most one
32 MiB SVG in memory, and clears it when the dev server stops. It is not
available in production builds or the preview server. The published SVG is
accessible to other local processes/users while the dev server is running; do
not publish sensitive output on a shared machine.

## Detection and scale

- Images are reduced to at most 2400 pixels on the longest side before
  tracing; settings measured in pixels apply to that reduced image. Larger
  images require more processing time and memory.
- Rotate left or right turns the image and exported outline in 90-degree
  increments. Lassos and confirmed grid calibration rotate with the image;
  the assumed full-image width is adjusted to preserve the same pixel scale.
- Image zoom and pan only change the editor view, not the trace or export.
  Select Pan and drag anywhere in the image area, or focus the image and use arrow keys; reset restores
  the fitted view.
- For opaque images, the most common border color is treated as background.
  For images with mostly transparent borders, opacity defines the foreground.
  Sensitivity controls color distance; a freehand lasso restricts detection to
  its interior. Multiple lassos form a union, not separate classifications.
- Advanced detection can treat multiple chosen RGB colors within a shared
  color-distance tolerance. Each defaults to Exclude, treating matching pixels
  as background. Blend instead changes the foreground/background classification
  of a connected matching region only when its entire boundary agrees;
  boundaries touching the image edge, transparent or excluded pixels, or the
  outside of a lasso are ambiguous and left unchanged. Exclude takes precedence
  where colors overlap. Both treatments can remove genuine detail. An optional
  hole-fill limit can also erase genuine holes. Add or replace a color by
  picking a pixel from the processed image or choosing it manually; overlays
  are not sampled, and pixels with alpha below 128 cannot be picked.
- Detection traces connected foreground regions and their holes. Minimum area
  removes small foreground components; edge cleanup performs a morphological
  opening that can remove fine details. Simplification and optional Catmull-Rom
  curves trade precision for fewer points and can change the shape.
- The optional **Silhouette and visible edges** mode keeps those boundaries and
  also finds internal luminance transitions using Gaussian blur, Sobel
  gradients, non-maximum suppression and hysteresis (a Canny-style detector).
  Internal lines are exported as unfilled paths, including open lines. They
  are restricted to the segmented foreground, so they cannot recover an
  object that silhouette detection missed. Sensitivity controls both foreground
  classification and edge thresholds; minimum area also filters edge groups by
  pixel count. Lassos and color treatments affect foreground segmentation.
  Texture, lighting, grid remnants and shadows can create unwanted edges;
  faint or equal-brightness color transitions may be missed.
- Edge smoothing averages neighboring path points before simplification and
  scaling; zero leaves paths unchanged. It affects the entire outline and
  internal edges, may round corners or shift dimensions, and is not a
  substitute for calibrated measurements. Open path endpoints stay fixed.
- Detection runs in a background worker. When the last run for an image took
  at least 0.5 seconds, object-detection setting changes wait for Apply; faster
  runs update automatically. Export is disabled while changes are pending.
- Without a grid, the entered width is an assumed scale of the whole photo, not
  the object width. This assumes a front-facing plane and no lens distortion.
  No export is generated until a valid width is entered.
- Grid spacing is the user-supplied physical size of one square in millimeters,
  defaulting to 10 mm for each image. Automatic detection locates grid lines
  and estimates their spacing in the image; it does not determine their
  real-world size. The four
  handles represent the outer corners of the specified number of columns and
  rows. A projective transform maps this quadrilateral to a rectangle, assuming
  a flat object and a flat grid in the same plane. It does not compensate for
  curved paper, lens distortion, or height differences. The flat-object
  checkbox records the assumption and controls the warning; it does not change
  the trace or correct the shape of a raised or curved object.
- Automatic detection fits two families of narrow straight grid lines, including
  modest rotation, perspective and gaps. It refines the outer fitted lines
  against full-resolution cross-sections to better center them; unclear or
  occluded sections are rejected. Strong rotation, severe perspective,
  blurred lines or irregular spacing can require manual calibration. A detected
  grid is a candidate, not a measurement guarantee: verify the handles, square
  counts and spacing, then confirm. On the supplied samples, annotated grid
  lines had mean fitting errors below 0.13 grid squares and maximum errors below
  0.25 squares; this is not a guarantee of physical accuracy.
  It uses a dedicated repeated-line fitting method rather than Canny: a single
  edge map alone cannot establish square spacing or distinguish grid lines
  reliably from object edges.
- An optional grid-line color can be sampled from the photo. It weights local
  line candidates in automatic grid detection and removal; geometry, contrast
  and repeated evidence are still required. Redetect and verify the calibration
  after choosing a hint. Similar-colored object details may still be affected.
- When a grid is confirmed, tracing estimates background and line colors,
  suppresses their contributions and tries to retain broad objects of similar
  color. It works best when the image border represents the background and the
  grid contrasts with it. Thin features, objects touching the image edge, and
  objects or holes resembling the grid/background may be lost or altered;
  artifacts can remain with glare, complex backgrounds or incorrect calibration.
  Small components near the image edge are filtered by default in grid mode;
  disable that option or draw a lasso to avoid this filter. If a distinct-color object
  is already detected, a separate grid-colored object may not be recovered,
  even inside a lasso, because doing so can also restore the grid.
  Grid removal is not supported on images with mostly transparent borders and
  will report an error rather than include their grid silently.
- The SVG is cropped to the outline with half a stroke width of padding on
  each side; dimensions are in millimeters. Internal holes use even-odd fill.
  Check exports against a known reference before making physical parts.
- The outline preview is sized to match the image editor. Use the preview zoom buttons and drag or arrow keys to pan; reset restores
  the fitted view. Preview navigation does not change the exported SVG.

## Architecture

Preact manages the workspace and settings. `CanvasEditor` bridges the image
editor to the app, and `SvgPreview` inserts generated SVG outside Preact's
managed SVG tree. The pure tracing, geometry, grid and SVG modules are tested
with synthetic raster fixtures via Vitest.

## Follow-up work

- Improve automatic grid detection for severe perspective, partial occlusion
  and uneven illumination, and add stronger confidence verification.
- Continue grid-removal work for fine-detail preservation and segmentation of
  busy backgrounds and objects that match the background.
- Flexible-edge/mesh calibration for warped grids and lens correction; the
  current four-corner net models perspective only.
- Physical minimum feature size and better fuzzy-edge regularization.
- Richer fill controls, persistent workspaces, accessible non-pointer lasso
  editing and large-image performance.
