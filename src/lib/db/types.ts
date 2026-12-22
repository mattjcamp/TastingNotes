export type FieldType =
  | "text"
  | "longtext"
  | "number"
  | "currency"
  | "date"
  | "list"
  | "photo"
  | "stars"
  | "points100"
  | "link";

// Where a field shows up in the notebook's list of notes.
export type SummarySlot = "title" | "photo" | "detail1" | "detail2" | "detail3";

export type StarterField = {
  title: string;
  type: FieldType;
  summary?: SummarySlot;
  options?: string[];
};

export type StarterNotebook = {
  key: string;
  icon: string;
  name: string;
  sections: { name: string; fields: StarterField[] }[];
};

export type NotebookSummary = {
  id: string;
  name: string;
  icon: string;
  noteCount: number;
};

export type Option = { id: string; label: string };

export type Field = {
  id: string;
  title: string;
  type: FieldType;
  options: Option[]; // empty unless type is "list"
};

export type Section = { id: string; name: string; fields: Field[] };

export type Notebook = {
  id: string;
  name: string;
  icon: string;
  titleFieldId: string | null;
  sections: Section[];
};

// What one field holds in one note. Only the members that suit the field's type
// are used: `text` for text, links and dates ("YYYY-MM-DD"), `number` for
// numbers, prices and ratings, `optionIds` for lists, `photoId` for photos.
export type FieldValue = {
  text: string | null;
  number: number | null;
  optionIds: string[];
  photoId: string | null;
};

export type Note = {
  id: string;
  notebookId: string;
  title: string;
  values: Record<string, FieldValue>; // by field id
};

export type SummaryDetail = {
  type: FieldType;
  text: string | null;
  number: number | null;
};

export type NoteSummary = {
  id: string;
  title: string;
  details: SummaryDetail[];
  thumb: Uint8Array | null;
};

export type NoteSort = "newest" | "title" | "rating";

export type Photo = { bytes: Uint8Array; mime: string };
