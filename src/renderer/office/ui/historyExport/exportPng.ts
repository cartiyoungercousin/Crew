import { svgDataUrl } from '@shared/historyExport/svg';

// Load an SVG as an image (an image cannot run scripts or fetch anything).
function loadSvg(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The flowchart could not be drawn.'));
    img.src = svgDataUrl(svg);
  });
}

export async function svgToPng(svg: string, width: number, height: number): Promise<Uint8Array> {
  const img = await loadSvg(svg);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The picture could not be made.');
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The picture could not be made.');
  return new Uint8Array(await blob.arrayBuffer());
}
