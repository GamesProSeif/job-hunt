/** The most text a setup extraction run takes. */
export const MAX_IMPORT_TEXT_CHARS = 200_000;

/** The imported file's text and the pasted text as one text, the file's first; undefined when both are blank. */
export function joinImportedText(fileText: string | undefined, pasted: string): string | undefined {
  const parts = [fileText, pasted].map((part) => part?.trim()).filter((part): part is string => Boolean(part));
  return parts.length === 0 ? undefined : parts.join("\n\n");
}
