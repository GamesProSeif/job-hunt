// `yarn electron:check [posting URL...]`: checks that the packaged app's Electron printer and page reader agree with
// the development (Playwright) ones. It renders the sample CVs and a cover letter with both and compares their page
// counts and extracted text, reads posting pages with both and compares the job descriptions, and exits 1 on any
// difference. Posting URLs given as arguments are fetched from the web by both.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { build } from "esbuild";
import { extractText, getDocumentProxy } from "unpdf";
import { renderCoverLetterHtml } from "../src/cover-letters/render";
import { renderCvHtml } from "../src/cv/render-html";
import { closePdfRenderer, renderPdf } from "../src/cv/render-pdf";
import { cvSchema } from "../src/cv/schema";
import { sampleCv, twoPageCv } from "../src/cv/test-fixtures";
import { fetchJobDescription, readJobDescriptionFromHtml } from "../src/leads/job-description";

const root = process.cwd();
const checkDir = path.join(root, "dist", "check");
const docsDir = path.join(checkDir, "docs");
fs.rmSync(checkDir, { recursive: true, force: true });
fs.mkdirSync(docsDir, { recursive: true });

const bullets = Array.from({ length: 4 }, (_, i) => `<li>Ship LLM feature number ${i + 1} to production.</li>`).join("");
const documents: Record<string, string> = {
  "sample-cv": renderCvHtml(cvSchema.parse(sampleCv)),
  "two-page-cv": renderCvHtml(cvSchema.parse(twoPageCv)),
  "cover-letter": renderCoverLetterHtml({
    sender: { name: "Alex Morgan", title: "Full-Stack Engineer", email: "me@example.com", phone: "+1 555 010 0199", location: "Springfield, USA" },
    date: "2026-11-30",
    letter: {
      recipient: { name: "Jane Doe", company: "Acme & Co" },
      greeting: "Dear Jane,",
      paragraphs: Array.from({ length: 4 }, (_, i) => `Paragraph ${i + 1}: I build LLM applications quickly and carefully, and would like to build them at Acme.`),
      signOff: "Kind regards,",
    },
  }),
};
const postings: Record<string, string> = {
  "json-ld": `<html><head><script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@type": "JobPosting",
    title: "AI Engineer",
    description: `<p>Acme builds AI tools for lawyers.</p><h3>What you will do</h3><ul>${bullets}</ul>`,
  })}</script></head><body><nav>Jobs</nav><main>Apply now</main></body></html>`,
  "main-text": `<html><body><nav>Jobs · About</nav><main><h1>Acme | AI Engineer | REMOTE</h1><ul>${bullets}</ul></main><footer>© Acme</footer></body></html>`,
};
const urls = process.argv.slice(2);

for (const [name, html] of Object.entries(documents)) fs.writeFileSync(path.join(docsDir, `${name}.html`), html);
for (const [name, html] of Object.entries(postings)) fs.writeFileSync(path.join(docsDir, `${name}.posting.html`), html);
urls.forEach((url, i) => fs.writeFileSync(path.join(docsDir, `url-${i + 1}.posting.url`), url));

await build({
  entryPoints: [path.join(root, "electron", "check.ts")],
  outfile: path.join(checkDir, "app", "main.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["electron", "playwright"],
  alias: { "@": path.join(root, "src") },
  logLevel: "warning",
});
fs.writeFileSync(path.join(checkDir, "app", "package.json"), JSON.stringify({ name: "job-hunt-check", main: "main.js" }));
const electronBinary = createRequire(import.meta.url)("electron") as unknown as string;
execFileSync(electronBinary, [path.join(checkDir, "app"), docsDir], { stdio: "inherit" });

async function pdfFacts(pdf: Uint8Array): Promise<{ pages: number; text: string }> {
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  const { text } = await extractText(doc, { mergePages: true });
  return { pages: doc.numPages, text: text.replace(/\s+/g, " ").trim() };
}

let failures = 0;
function report(ok: boolean, line: string): void {
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${line}`);
}

try {
  for (const [name, html] of Object.entries(documents)) {
    const dev = await pdfFacts((await renderPdf(html)).pdf);
    const electron = await pdfFacts(new Uint8Array(fs.readFileSync(path.join(docsDir, `${name}.pdf`))));
    report(dev.pages === electron.pages, `${name}: ${dev.pages} page(s) with Playwright, ${electron.pages} with Electron`);
    report(dev.text === electron.text, `${name}: same extracted text`);
  }
  for (const name of Object.keys(postings)) {
    const dev = (await readJobDescriptionFromHtml(postings[name])) ?? "<null>";
    const electron = fs.readFileSync(path.join(docsDir, `${name}.posting.txt`), "utf8");
    report(dev === electron, `posting ${name}: ${dev === electron ? "same job description" : `differs:\n--- Playwright\n${dev}\n--- Electron\n${electron}`}`);
  }
  for (const [i, url] of urls.entries()) {
    const dev = (await fetchJobDescription(url).catch((error: unknown) => `<error> ${String(error)}`)) ?? "<null>";
    const electron = fs.readFileSync(path.join(docsDir, `url-${i + 1}.posting.txt`), "utf8");
    report(dev === electron, `${url}: ${dev === electron ? `same job description (${dev.length} chars)` : `differs:\n--- Playwright\n${dev.slice(0, 600)}\n--- Electron\n${electron.slice(0, 600)}`}`);
  }
} finally {
  await closePdfRenderer();
}
process.exit(failures ? 1 : 0);
