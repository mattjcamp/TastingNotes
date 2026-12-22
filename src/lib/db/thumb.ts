// Makes list thumbnails for imported photos, inside the worker.
import { THUMB, cropToFill } from "../crop";

function mimeOf(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  return "";
}

// Null if the picture can't be read.
export async function makeThumb(
  bytes: Uint8Array,
): Promise<{ mime: string; thumb: Uint8Array } | null> {
  const mime = mimeOf(bytes);
  if (!mime) return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
  } catch {
    return null;
  }
  const canvas = new OffscreenCanvas(THUMB.width, THUMB.height);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, THUMB.width, THUMB.height);
  ctx.drawImage(
    bitmap,
    ...cropToFill(bitmap.width, bitmap.height),
    0,
    0,
    THUMB.width,
    THUMB.height,
  );
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.75 });
  return { mime, thumb: new Uint8Array(await blob.arrayBuffer()) };
}
