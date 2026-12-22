// Hands a file to the person: the share sheet on phones, where a home-screen
// app may have no downloads, and an ordinary download everywhere else.
// Resolves to false if they backed out.
export async function saveFile(bytes: Uint8Array, name: string): Promise<boolean> {
  const file = new File([bytes as BlobPart], name, { type: "application/octet-stream" });
  if (
    window.matchMedia("(pointer: coarse)").matches &&
    navigator.canShare?.({ files: [file] })
  ) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if ((e as Error).name === "AbortError") return false;
      // Otherwise the share sheet isn't allowed here, so download it.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}
