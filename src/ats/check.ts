import { extractText, getDocumentProxy } from "unpdf";
import { renderCvHtml } from "@/cv/render-html";
import { renderPdf } from "@/cv/render-pdf";
import type { Cv } from "@/cv/schema";
import { pageLimitProblem, type PageLimit } from "@/cv/page-limit";
import { checkStructure, type StructureReport } from "./structure";

/** How well a CV's PDF survives an applicant tracking system: the structure checks and the page limit. */
export type AtsReport = {
  /** True when the structure checks pass and the CV is within the page limit. */
  passed: boolean;
  pageCount: number;
  /** The page limit it was checked against. */
  pageLimit: PageLimit;
  /** One line per failed check: the structure's problems, then the page limit's. Empty when it passed. */
  problems: string[];
  structure: StructureReport;
  /** The text an ATS reads from the PDF. */
  text: string;
};

/** Run the structure checks on a PDF rendered from `cv`, failing it past `pageLimit` pages. */
export async function checkCvPdf(cv: Cv, pdf: Uint8Array, pageLimit: PageLimit): Promise<AtsReport> {
  const doc = await getDocumentProxy(pdf.slice());
  const { text } = await extractText(doc, { mergePages: true });
  const structure = checkStructure(cv, text);
  const pageProblem = pageLimitProblem(doc.numPages, pageLimit);
  const problems = pageProblem ? [...structure.problems, pageProblem] : structure.problems;
  return { passed: structure.passed && !pageProblem, pageCount: doc.numPages, pageLimit, problems, structure, text };
}

/** Render `cv` to its Harvard PDF and run the structure checks on it against `pageLimit`. */
export async function checkCv(cv: Cv, pageLimit: PageLimit): Promise<AtsReport> {
  const { pdf } = await renderPdf(renderCvHtml(cv));
  return checkCvPdf(cv, pdf, pageLimit);
}
