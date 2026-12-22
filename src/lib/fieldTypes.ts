import type { FieldType } from "./db/types";

export const FIELD_TYPES: { type: FieldType; label: string }[] = [
  { type: "text", label: "Short text" },
  { type: "longtext", label: "Long text" },
  { type: "list", label: "List of choices" },
  { type: "photo", label: "Photo" },
  { type: "stars", label: "5-star rating" },
  { type: "points100", label: "100-point rating" },
  { type: "date", label: "Date" },
  { type: "number", label: "Number" },
  { type: "currency", label: "Price" },
  { type: "link", label: "Web link" },
];

export const typeLabel = (type: FieldType) =>
  FIELD_TYPES.find((t) => t.type === type)?.label ?? type;

// Types a field can switch between without losing what's in its notes.
const COMPATIBLE: FieldType[][] = [
  ["text", "longtext", "link"],
  ["number", "currency"],
];
export const compatibleTypes = (type: FieldType): FieldType[] =>
  COMPATIBLE.find((g) => g.includes(type)) ?? [type];
