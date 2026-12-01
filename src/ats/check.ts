import { extractText, getDocumentProxy } from "unpdf";
import { renderCvHtml } from "@/cv/render-html";
import { renderPdf } from "@/cv/render-pdf";
import type { Cv } from "@/cv/schema";
import { pageLimitProblem, type PageLimit } from "@/cv/page-limit";
import { scoreKeywords, type KeywordReport } from "./keywords";
import { checkStructure, type StructureReport } from "./structure";

/** How well a CV's PDF survives an applicant tracking system. */
export type AtsReport = {
  /** True when the structural check passes and the CV is within the page limit; the keyword score is advice, not pass/fail. */
  passed: boolean;
  pageCount: number;
  /** The page limit it was checked against. */
  pageLimit: PageLimit;
  /** One line per failed check: the structure's problems, then the page limit's. Empty when it passed. */
  problems: string[];
  structure: StructureReport;
  /** Keyword coverage against the job description; null when none was given. */
  keywords: KeywordReport | null;
  /** The text an ATS reads from the PDF. */
  text: string;
};

/**
 * Run the ATS check on a PDF rendered from `cv`, failing it past `pageLimit` pages, and score keywords when a job
 * description is given.
 */
export async function checkCvPdf(cv: Cv, pdf: Uint8Array, pageLimit: PageLimit, jobDescription?: string): Promise<AtsReport> {
  const doc = await getDocumentProxy(pdf.slice());
  const { text } = await extractText(doc, { mergePages: true });
  const structure = checkStructure(cv, text);
  const keywords = jobDescription?.trim() ? scoreKeywords(jobDescription, text) : null;
  const pageProblem = pageLimitProblem(doc.numPages, pageLimit);
  const problems = pageProblem ? [...structure.problems, pageProblem] : structure.problems;
  return { passed: structure.passed && !pageProblem, pageCount: doc.numPages, pageLimit, problems, structure, keywords, text };
}

/** Render `cv` to its Harvard PDF and run the ATS check on it against `pageLimit`. */
export async function checkCv(cv: Cv, pageLimit: PageLimit, jobDescription?: string): Promise<AtsReport> {
  const { pdf } = await renderPdf(renderCvHtml(cv));
  return checkCvPdf(cv, pdf, pageLimit, jobDescription);
}
