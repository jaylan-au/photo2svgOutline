# Outline Studio

Outline Studio turns photos into editable SVG outlines with dimensions in
millimeters. It runs in your browser and processes images locally on your
device. Each image has its own tracing and scale settings.

## Getting started

You'll need Node.js 20.19+ or 22.12+ and npm.

```sh
npm install
npm run dev
```

Open the address printed in the terminal, then add images using **Choose
images** or **Add images**. You can also drag images onto the empty workspace.
PNG, JPEG, WebP and other browser-supported formats can be used.

## Create an outline

1. **Prepare the image.** Select an image from the collection. Rotate it if
   needed, and use zoom or **Pan** to inspect it. Optionally draw a **Lasso**
   around the object; leave it empty to trace the whole image.
2. **Set the scale.** Either enter the real-world width represented by the
   **entire image**, or use a reference grid as described below.
3. **Adjust detection.** Change sensitivity, minimum object area and edge
   cleanup while checking the preview. If detection is slow, changes wait for
   **Apply detection settings** before the outline updates.
4. **Refine and export.** Choose the path geometry, line and fill styles.
   Inspect the preview, then select **Export SVG** for the active image or
   **Export collection** to download a ZIP of every export-ready image.
   Collection export skips images that need a valid width or grid confirmation
   and reports which documents were skipped.

Under **Advanced color and texture**, pick colors directly from the image or
choose them manually. **Exclude** treats matching colors as background;
**Blend with surroundings** changes a matching region only when its boundary
has a consistent foreground or background classification. Color tolerance
controls how closely pixels must match. These options and hole filling can
remove genuine details, so review the outline.

## Using a reference grid

Photograph the object on a flat grid in the same plane. Under **Scale &
perspective**, select **Image contains a grid**, enter the actual size of one
square in millimeters, and choose **Detect grid automatically**. If helpful,
pick a grid-line color from the image and run detection again; the color is a
hint, not proof that every matching pixel is a grid line.

Check the four corner handles and the number of columns and rows between
them. Adjust them if needed, then select **Confirm grid calibration**. Changes
to the handles, spacing or counts require confirmation again.

### Print a grid

Open **Print a reference grid**, choose A4, A3 or A2 and 5, 10 or 20 mm square
spacing, then download the PDF. The default minimum margin is 10 mm on each
side. The grid contains whole squares only; actual margins may be larger.
Print at actual size (100%), not fit-to-page, and measure the printed squares.
To join sheets, trim and align their outer grid lines.

## Measurement limitations

Grid detection estimates line positions; it does not determine the physical
size of a square or guarantee accuracy. Without a grid, the entered image width
is an assumed scale and no perspective correction is applied. Both approaches
assume a flat object in the reference plane; curved objects, lens distortion,
warped paper and height differences can affect the result. Inspect the trace
and check exported dimensions against a known reference before fabrication.

Images are reduced to at most 2400 pixels on their longest side before
tracing. Fine details or grid-colored features may be lost, and grid
artifacts can remain.

## Development

```sh
npm test              # Run tests
npm run test:samples  # Run optional local-photo regressions
npm run test:fixtures # Run the portable real-photo fixture harness
npm run build         # Type-check and create a production build
```

See [PROJECT.md](./PROJECT.md) for detailed behavior, assumptions and
development notes, and [RELEASE_NOTES.md](./RELEASE_NOTES.md) for changes.
