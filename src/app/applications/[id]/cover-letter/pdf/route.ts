import { getDb } from "@/db/client";
import { findApplication } from "@/applications/applications";
import { NoCvForCoverLetterError, printableCoverLetter } from "@/cover-letters/cover-letters";
import { coverLetterPdfFileName } from "@/cover-letters/markup";
import { renderCoverLetterHtml } from "@/cover-letters/render";
import { renderPdf } from "@/cv/render-pdf";

/** The application's cover letter as a PDF. The `X-Page-Count` header reports how many pages it fills. */
export async function GET(_request: Request, ctx: RouteContext<"/applications/[id]/cover-letter/pdf">) {
  const { id } = await ctx.params;
  const db = getDb();
  const application = findApplication(db, id);
  let printable;
  try {
    printable = application && printableCoverLetter(db, application.id);
  } catch (error) {
    if (!(error instanceof NoCvForCoverLetterError)) throw error;
    return new Response(`${error.message}.`, { status: 409, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  if (!application || !printable) return new Response("Cover letter not found", { status: 404 });

  const { pdf, pageCount } = await renderPdf(renderCoverLetterHtml(printable));
  const fileName = coverLetterPdfFileName(printable.sender, application.company);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "X-Page-Count": String(pageCount),
      "Cache-Control": "no-store",
    },
  });
}
