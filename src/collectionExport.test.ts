import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { createCollectionZip, svgFilename, uniqueSvgFilenames } from './collectionExport';

describe('collection export', () => {
  it('creates collision-safe SVG names', () => {
    expect(svgFilename(' front.photo.JPG ')).toBe('front.photo.svg');
    expect(svgFilename('')).toBe('outline.svg');
    expect(uniqueSvgFilenames([
      { name: 'part.jpg', svg: '<svg />' },
      { name: 'part.png', svg: '<svg />' },
      { name: 'Part.webp', svg: '<svg />' },
    ])).toEqual(['part.svg', 'part-2.svg', 'Part-3.svg']);
  });

  it('packages SVG documents into a ZIP archive', async () => {
    const blob = await createCollectionZip([
      { name: 'first.jpg', svg: '<svg id="first"/>' },
      { name: 'second.png', svg: '<svg id="second"/>' },
    ]);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(zip.files)).toEqual(['first.svg', 'second.svg']);
    expect(await zip.file('first.svg')?.async('string')).toBe('<svg id="first"/>');
  });

  it('rejects an empty collection', async () => {
    await expect(createCollectionZip([])).rejects.toThrow(/No export-ready SVGs/);
  });
});
