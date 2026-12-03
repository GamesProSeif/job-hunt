import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closePdfRenderer, renderPdf } from "@/cv/render-pdf";
import { MAX_CV_FILE_BYTES, readCvText } from "./read-cv-text";
import { docxBytes } from "./test-fixtures";

describe("reading the text of an imported CV", () => {
  let textPdf: Uint8Array;
  let blankPdf: Uint8Array;
  beforeAll(async () => {
    textPdf = (await renderPdf("<html><body><h1>Jane Doe</h1><p>Software Engineer at Initech 2020 to 2025</p></body></html>")).pdf;
    blankPdf = (await renderPdf("<html><body></body></html>")).pdf;
  });
  afterAll(closePdfRenderer);

  it("reads the text of a PDF", async () => {
    const result = await readCvText({ bytes: textPdf, name: "cv.pdf" });

    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.text).toContain("Jane Doe");
    expect(result.ok && result.text).toContain("Software Engineer at Initech");
  });

  it("reads the text of a DOCX", async () => {
    const result = await readCvText({ bytes: await docxBytes(["Jane Doe", "Software Engineer at Initech"]), name: "cv.docx" });

    expect(result).toMatchObject({ ok: true });
    expect(result.ok && result.text).toContain("Jane Doe");
    expect(result.ok && result.text).toContain("Software Engineer at Initech");
  });

  it("recognises the type by its content, not only its name", async () => {
    const result = await readCvText({ bytes: textPdf, name: "cv" });

    expect(result).toMatchObject({ ok: true });
  });

  it("says a PDF with no text (a scan) has none, so the user can paste it instead", async () => {
    expect(await readCvText({ bytes: blankPdf, name: "scan.pdf" })).toEqual({ ok: false, error: "no-text" });
  });

  it("says a DOCX with no text has none", async () => {
    expect(await readCvText({ bytes: await docxBytes([""]), name: "empty.docx" })).toEqual({ ok: false, error: "no-text" });
  });

  it("rejects any other file type", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
    expect(await readCvText({ bytes: png, name: "cv.png" })).toEqual({ ok: false, error: "unsupported-type" });
    expect(await readCvText({ bytes: new TextEncoder().encode("plain"), name: "cv.txt" })).toEqual({ ok: false, error: "unsupported-type" });
    // A PDF's name on other content is not a PDF.
    expect(await readCvText({ bytes: png, name: "cv.pdf" })).toEqual({ ok: false, error: "unsupported-type" });
  });

  it("rejects a file over 10 MB without reading it", async () => {
    const big = new Uint8Array(MAX_CV_FILE_BYTES + 1);
    big.set(textPdf.slice(0, 5));

    expect(await readCvText({ bytes: big, name: "cv.pdf" })).toEqual({ ok: false, error: "too-large" });
  });

  it("explains each error in words", async () => {
    const { describeReadError } = await import("./read-cv-text");
    expect(describeReadError("no-text")).toMatch(/paste/i);
    expect(describeReadError("unsupported-type")).toMatch(/PDF or DOCX/);
    expect(describeReadError("too-large")).toMatch(/10 MB/);
  });
});
