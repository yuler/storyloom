export interface ExtractedImage {
  /** 1-based sequence number in DOM response order */
  index: number;
  /** Original src attribute observed on the page */
  originalUrl: string;
  /** Upgraded full-resolution candidate URL (may equal originalUrl) */
  fullResUrl: string;
  /** Optional alt text from the image element */
  alt: string;
}

export interface ScanResult {
  chatTitle: string;
  chatId: string;
  pageUrl: string;
  images: ExtractedImage[];
}

export type ExtensionMessage =
  | { type: "SCAN_GEMINI_IMAGES" }
  | { type: "FETCH_BLOB_IMAGE"; url: string };

export interface FetchBlobResponse {
  ok: boolean;
  contentType?: string;
  base64?: string;
  error?: string;
}
