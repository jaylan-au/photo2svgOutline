import JSZip from 'jszip';

export interface CollectionSvg {
  name: string;
  svg: string;
}

export function svgFilename(name: string): string {
  const stem = name.replace(/\.[^.]+$/, '').trim() || 'outline';
  const safe = stem
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/[.\s-]+$/g, '')
    .slice(0, 180);
  return `${safe || 'outline'}.svg`;
}

export function uniqueSvgFilenames(items: CollectionSvg[]): string[] {
  const used = new Map<string, number>();
  return items.map(item => {
    const original = svgFilename(item.name);
    const key = original.toLocaleLowerCase();
    const index = used.get(key) ?? 0;
    used.set(key, index + 1);
    if (index === 0) return original;
    const suffix = `-${index + 1}`;
    return `${original.slice(0, -4).slice(0, 180 - suffix.length)}${suffix}.svg`;
  });
}

export async function createCollectionZip(items: CollectionSvg[]): Promise<Blob> {
  if (!items.length) throw new Error('No export-ready SVGs in the collection.');
  const zip = new JSZip();
  const names = uniqueSvgFilenames(items);
  items.forEach((item, index) => zip.file(names[index], item.svg));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
