export const THUMB = { width: 180, height: 240 };

// The part of a w × h picture that fills a thumbnail, cropping whichever side
// is too long: x, y, width, height.
export function cropToFill(w: number, h: number): [number, number, number, number] {
  const scale = Math.min(w / THUMB.width, h / THUMB.height);
  const cw = THUMB.width * scale;
  const ch = THUMB.height * scale;
  return [(w - cw) / 2, (h - ch) / 2, cw, ch];
}
