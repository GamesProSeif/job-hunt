import { getDb } from "@/db/client";
import { cvPdfFileName, findCvVersion } from "@/cv/versions";
import { renderCvHtml } from "@/cv/render-html";
import { renderPdf } from "@/cv/render-pdf";

/** The CV version as a PDF. The `X-Page-Count` header reports how many pages it fills. */
export async function GET(_request: Request, ctx: RouteContext<"/cv/[id]/pdf">) {
  const { id } = await ctx.params;
  const version = findCvVersion(getDb(), id);
  if (!version) return new Response("CV version not found", { status: 404 });

  const { pdf, pageCount } = await renderPdf(renderCvHtml(version.cv));
  const fileName = cvPdfFileName(version);
  return new Response(Buffer.from(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "X-Page-Count": String(pageCount),
      "Cache-Control": "no-store",
    },
  });
}
