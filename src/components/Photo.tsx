"use client";

import { useEffect, useState } from "react";
import { call } from "@/lib/db/client";
import { useDb } from "@/lib/useDb";

export function BytesImage({
  bytes,
  mime = "image/jpeg",
  alt,
  className,
}: {
  bytes: Uint8Array;
  mime?: string;
  alt: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [bytes, mime]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt={alt} className={className} /> : <div className={className} />;
}

export function StoredPhoto({ id, alt }: { id: string; alt: string }) {
  const { data } = useDb(() => call("getPhoto", id), [id]);
  if (data === null)
    return <p className="text-sm text-stone-500">This photo hasn&apos;t arrived on this device yet.</p>;
  if (!data) return null;
  return (
    <BytesImage
      bytes={data.bytes}
      mime={data.mime}
      alt={alt}
      className="mx-auto max-h-[70vh] max-w-full rounded-xl"
    />
  );
}
