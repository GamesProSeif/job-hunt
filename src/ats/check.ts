import { extractText, getDocumentProxy } from "unpdf";
import { renderCvHtml } from "@/cv/render-html";
import { renderPdf } from "@/cv/render-pdf";
import type { Cv } from "@/cv/schema";
import { scoreKeywords, type KeywordReport } from "./keywords";
import { checkStructure, type StructureReport } from "./structure";

/** How well a CV's PDF survives an applicant tracking system. */
export type AtsReport = {
  /** True when the structural check passes; the keyword score is advice, not pass/fail. */
  passed: boolean;
  pageCount: number;
  structure: StructureReport;
  /** Keyword coverage against the job description; null when none was given. */
  keywords: KeywordReport | null;
  /** The text an ATS reads from the PDF. */
  text: string;
};

/** Run the ATS check on a PDF rendered from `cv`, scoring keywords when a job description is given. */
export async function checkCvPdf(cv: Cv, pdf: Uint8Array, jobDescription?: string): Promise<AtsReport> {
  const doc = await getDocumentProxy(pdf.slice());
  const { text } = await extractText(doc, { mergePages: true });
  const structure = checkStructure(cv, text);
  const keywords = jobDescription?.trim() ? scoreKeywords(jobDescription, text) : null;
  return { passed: structure.passed, pageCount: doc.numPages, structure, keywords, text };
}

/** Render `cv` to its Harvard PDF and run the ATS check on it. */
export async function checkCv(cv: Cv, jobDescription?: string): Promise<AtsReport> {
  const { pdf } = await renderPdf(renderCvHtml(cv));
  return checkCvPdf(cv, pdf, jobDescription);
}
