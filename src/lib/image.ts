// Shrinks a photo before it's stored: a full-size one is several megabytes and
// the notes may hold hundreds. Returns the photo and a small one for lists.
const MAX_SIDE = 1600;
const THUMB = { width: 180, height: 240 };

async function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", quality),
  );
  if (!blob) throw new Error("That photo couldn't be saved.");
  return new Uint8Array(await blob.arrayBuffer());
}

function draw(
  img: HTMLImageElement,
  width: number,
  height: number,
  source: [number, number, number, number],
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("That photo couldn't be read.");
  ctx.fillStyle = "#fff"; // behind transparent images
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, ...source, 0, 0, width, height);
  return canvas;
}

export async function preparePhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {
      throw new Error("This browser can't read that kind of photo.");
    });
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) throw new Error("This browser can't read that kind of photo.");

    const scale = Math.min(1, MAX_SIDE / Math.max(w, h));
    const full = draw(img, Math.round(w * scale), Math.round(h * scale), [0, 0, w, h]);

    // The thumbnail fills its frame, cropping whichever side is too long.
    const crop = Math.min(w / THUMB.width, h / THUMB.height);
    const cw = THUMB.width * crop;
    const ch = THUMB.height * crop;
    const thumb = draw(img, THUMB.width, THUMB.height, [(w - cw) / 2, (h - ch) / 2, cw, ch]);

    return {
      bytes: await toJpeg(full, 0.85),
      thumb: await toJpeg(thumb, 0.75),
      mime: "image/jpeg",
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
