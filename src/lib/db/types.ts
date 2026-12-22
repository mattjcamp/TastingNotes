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
  summary: Record<SummarySlot, string | null>; // field ids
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

// What's inside a file someone picked to import, before anything is saved.
export type ImportPreview = {
  kind: "iphone" | "backup";
  notebooks: {
    key: string;
    name: string;
    icon: string;
    noteCount: number;
    // For a backup, whether this same notebook is on this device. For an iPhone
    // file, whether a notebook with this name is: importing makes a second one.
    exists: boolean;
  }[];
};

export type ImportResult = {
  notebooks: number;
  notes: number;
  photos: number;
  // Leftovers the iPhone app kept but no longer showed, after a field's type
  // was changed.
  skipped: number;
};
