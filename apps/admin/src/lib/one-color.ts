/**
 * Whether a picture is a drawing of a single color on a transparent background:
 * what can be repainted with the text's color. A photo or a logo of several
 * colors can't, and neither can one that can't be read.
 */
export async function isOneColor(url: string): Promise<boolean> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    const w = 96;
    const h = Math.max(1, Math.round((w * img.naturalHeight) / img.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    let clear = 0;
    const low = [255, 255, 255];
    const high = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 40) clear++;
      // The edges are blended: only what is fully painted counts.
      if (data[i + 3]! < 240) continue;
      for (let c = 0; c < 3; c++) {
        low[c] = Math.min(low[c]!, data[i + c]!);
        high[c] = Math.max(high[c]!, data[i + c]!);
      }
    }
    return clear > w * h * 0.05 && high.every((v, c) => v - low[c]! < 48);
  } catch {
    return false;
  }
}
