export type QuestionImportPart = {
  /** Stable key for React and local editing; never used to locate server-side data. */
  id: string;
  /** Index of the source answer in the server-parsed DOCX, or null for a new blank choice. */
  sourceIndex: number | null;
  text: string;
  rich: unknown;
  imageUrl: string | null;
  /** Prompt only: number of top-level blocks before the image in the DOCX; null means below all text. */
  imageIndex?: number | null;
};

export type QuestionImportIssue = { id: string; field: string; message: string };

export type QuestionImportQuestion = {
  number: number;
  prompt: QuestionImportPart;
  options: QuestionImportPart[];
  /** The selected zero-based choice index; null when the DOCX key is missing or ambiguous. */
  correctIndex: number | null;
  issues: QuestionImportIssue[];
  reviewed: boolean;
  included: boolean;
};

export type QuestionImportPreview = {
  operationId: string;
  token: string;
  topicId: string;
  topicName: string;
  questions: QuestionImportQuestion[];
};

/** Editable fields sent back at save time. Images and rich documents stay server-owned. */
export type QuestionImportReviewQuestion = {
  number: number;
  included: boolean;
  reviewed: boolean;
  prompt: string;
  /** Rich document from the review editor; sanitized on save, plain text derived from it. */
  promptRich?: unknown;
  options: { sourceIndex: number | null; text: string; rich?: unknown }[];
  correctIndex: number | null;
};

export type QuestionImportPreviewResult = { ok: true; preview: QuestionImportPreview } | { ok: false; error: string };
export type QuestionImportSaveResult = { ok: true; count: number; alreadySaved: boolean } | { ok: false; error: string };
