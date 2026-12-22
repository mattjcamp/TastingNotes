import type { FieldType } from "./db/types";

const price = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { dateStyle: "long" });
}

export function today(): string {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function stars(n: number): string {
  const full = Math.max(0, Math.min(5, Math.round(n)));
  return "★".repeat(full) + "☆".repeat(5 - full);
}

// "12.50", "12,50" and "$12.50" are all 12.5. Undefined means not a number.
export function parseNumber(input: string): number | null | undefined {
  let s = input.replace(/[\s$€£]/g, "");
  if (!s) return null;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else s = s.replace(",", ".");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : undefined;
}

// Only ever a web address, so a note can't hold a javascript: link.
export function safeUrl(input: string): string | null {
  const s = input.trim();
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

// A value as one line of text, or null when there is nothing to show.
export function formatValue(
  type: FieldType,
  text: string | null,
  number: number | null,
): string | null {
  switch (type) {
    case "number":
      return number == null ? null : String(number);
    case "currency":
      return number == null ? null : price.format(number);
    case "stars":
      return number == null ? null : stars(number);
    case "points100":
      return number == null ? null : `${number} out of 100`;
    case "date":
      return text ? formatDate(text) : null;
    default:
      return text || null;
  }
}
