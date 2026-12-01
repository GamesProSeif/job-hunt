import { harvardDocument } from "@/cv/harvard";
import { carlitoFontCss } from "@/cv/render-html";
import { coverLetterCss, coverLetterMarkup, type PrintableCoverLetter } from "./markup";

/** A standalone HTML document of the cover letter, styled like the CV: used for both the preview and the PDF. */
export function renderCoverLetterHtml(printable: PrintableCoverLetter): string {
  return harvardDocument({
    title: `${printable.sender.name} – Cover letter`,
    fontCss: carlitoFontCss(),
    body: coverLetterMarkup(printable),
    css: coverLetterCss,
  });
}
