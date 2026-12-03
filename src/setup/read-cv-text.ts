import { extractText, getDocumentProxy } from "unpdf";

/** The largest file the import takes. */
export const MAX_CV_FILE_BYTES = 10 * 1024 * 1024;

/** Why a file gave no text: it has none (a scan), it is not a PDF or DOCX, or it is over `MAX_CV_FILE_BYTES`. */
export type ReadCvTextError = "no-text" | "unsupported-type" | "too-large";

export type ReadCvTextResult = { ok: true; text: string } | { ok: false; error: ReadCvTextError };

const MESSAGES: Record<ReadCvTextError, string> = {
  "no-text": "This file has no text in it (a scanned CV, probably). Paste the text of your CV below instead.",
  "unsupported-type": "Only a PDF or DOCX file can be imported.",
  "too-large": "This file is over 10 MB, which is too big to import.",
};

/** The words to show for a failed read. */
export function describeReadError(error: ReadCvTextError): string {
  return MESSAGES[error];
}

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, i) => bytes[i] === byte);

/** The type of a file by its first bytes: a PDF starts with "%PDF", a DOCX is a zip ("PK") named `.docx`. */
function fileType(bytes: Uint8Array, name: string): "pdf" | "docx" | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "pdf";
  if (startsWith(bytes, [0x50, 0x4b]) && name.toLowerCase().endsWith(".docx")) return "docx";
  return null;
}

/**
 * Read the text out of an uploaded PDF or DOCX, in code (the agent never sees the file). Only the text is kept. A file
 * is judged by its content, with the name only telling a DOCX from another zip. Never throws: an unreadable file is
 * `unsupported-type`.
 */
export async function readCvText({ bytes, name }: { bytes: Uint8Array; name: string }): Promise<ReadCvTextResult> {
  if (bytes.byteLength > MAX_CV_FILE_BYTES) return { ok: false, error: "too-large" };
  const type = fileType(bytes, name);
  if (!type) return { ok: false, error: "unsupported-type" };
  let text: string;
  try {
    if (type === "pdf") {
      const { text: pages } = await extractText(await getDocumentProxy(bytes.slice()), { mergePages: true });
      text = pages;
    } else {
      const { default: mammoth } = await import("mammoth");
      text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
    }
  } catch {
    return { ok: false, error: "unsupported-type" };
  }
  text = text.trim();
  return text ? { ok: true, text } : { ok: false, error: "no-text" };
}
