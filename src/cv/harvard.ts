import type { Cv, CvDate, CvEntry, CvListEntry, CvSection } from "./schema";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(date: CvDate | "present"): string {
  if (date === "present") return "Present";
  return date.month ? `${MONTHS[date.month - 1]} ${date.year}` : String(date.year);
}

/** "Sep 2025 – Present", "2022 – Present", "Jun 2025", or "" when no dates are set. */
export function formatDateRange(start?: CvDate, end?: CvDate | "present"): string {
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`;
  if (start) return formatDate(start);
  if (end) return formatDate(end);
  return "";
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function href(value: string): string {
  return /^https?:\/\//.test(value) ? value : `https://${value}`;
}

function link(url: string, text: string, className?: string): string {
  const cls = className ? ` class="${className}"` : "";
  return `<a${cls} href="${escapeHtml(url)}">${escapeHtml(text)}</a>`;
}

function contactLine(header: Cv["header"]): string {
  const items = [
    link(`mailto:${header.email}`, header.email),
    header.phone && `<span>${escapeHtml(header.phone)}</span>`,
    header.location && `<span>${escapeHtml(header.location)}</span>`,
    header.website && link(href(header.website), header.website),
    header.linkedin && link(href(header.linkedin), header.linkedin),
    header.github && link(href(header.github), header.github),
  ].filter(Boolean);
  return `<p class="contact">${items.join('<span class="sep"> • </span>')}</p>`;
}

function row(left: string, right: string | undefined, strongLeft: boolean): string {
  const leftHtml = strongLeft ? `<span class="strong">${escapeHtml(left)}</span>` : `<span>${escapeHtml(left)}</span>`;
  const rightHtml = right ? `<span class="right">${escapeHtml(right)}</span>` : "";
  return `<div class="row">${leftHtml}${rightHtml}</div>`;
}

function bulletList(bullets: string[]): string {
  if (bullets.length === 0) return "";
  return `<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`;
}

function entry(e: CvEntry, strongTitle: boolean): string {
  return `<div class="entry">${row(e.organisation, e.location, true)}${row(e.title, formatDateRange(e.start, e.end), strongTitle)}${bulletList(e.bullets)}</div>`;
}

/** Title and dates on one line, the subtitle under it, then the bullets. */
function listEntry(e: CvListEntry): string {
  const subtitle = e.subtitle ? row(e.subtitle, undefined, false) : "";
  return `<div class="entry">${row(e.title, formatDateRange(e.start, e.end), true)}${subtitle}${bulletList(e.bullets)}</div>`;
}

function sectionBody(section: CvSection): string {
  switch (section.kind) {
    case "summary":
      return `<p class="summary">${escapeHtml(section.text)}</p>`;
    case "experience":
      return section.entries.map((e) => entry(e, true)).join("");
    case "education":
      return section.entries.map((e) => entry(e, false)).join("");
    case "projects":
      return section.entries
        .map((p) => {
          const url = p.url ? link(href(p.url), p.url, "right") : "";
          return `<div class="entry project"><div class="row"><span class="strong">${escapeHtml(p.name)}</span>${url}</div>${bulletList(p.bullets)}</div>`;
        })
        .join("");
    case "skills":
      return section.groups
        .map((g) => `<p class="skills"><span class="strong">${escapeHtml(g.label)}:</span> ${escapeHtml(g.items.join(", "))}</p>`)
        .join("");
    case "list":
      return section.entries.map(listEntry).join("");
    case "languages": {
      const items = section.entries.map((l) => escapeHtml(l.proficiency ? `${l.language} (${l.proficiency})` : l.language));
      return `<p class="languages">${items.join('<span class="sep"> • </span>')}</p>`;
    }
  }
}

/** The CV's header: centred name and title over the contact line. Cover letters reuse it. */
export function harvardHeader(header: Cv["header"]): string {
  return `<header><h1>${escapeHtml(header.name)}</h1><p class="title">${escapeHtml(header.title)}</p>${contactLine(header)}</header>`;
}

/** The CV's body markup in the Harvard style of CV 4.0. Pair with `harvardCss`. */
export function harvardMarkup(cv: Cv): string {
  const header = harvardHeader(cv.header);
  const sections = cv.sections
    .map((s) => `<section class="section ${s.kind}"><h2>${escapeHtml(s.heading)}</h2>${sectionBody(s)}</section>`)
    .join("");
  return `<main class="cv">${header}${sections}</main>`;
}

/** Page geometry: A4, with CV 4.0's ~0.5in vertical and 0.6in side margins. */
export const PAGE = { size: "A4", width: "210mm", height: "297mm", marginY: "0.5in", marginX: "0.6in" };

/** A CSS length in mm or in, as CSS pixels (96px per inch). */
function cssPx(length: string): number {
  const value = parseFloat(length);
  return length.endsWith("mm") ? (value / 25.4) * 96 : value * 96;
}

/** The height of a page's content box, in CSS pixels: the page less its top and bottom margins. */
const PAGE_CONTENT_HEIGHT_PX = cssPx(PAGE.height) - 2 * cssPx(PAGE.marginY);

/**
 * How many pages a CV whose rendered content is `contentHeightPx` tall fills when printed. On screen the
 * preview lays the CV out at the page's content width, so its height matches print. An estimate: print can push
 * an entry that would straddle a page break onto the next page.
 */
export function estimatePageCount(contentHeightPx: number): number {
  return Math.max(1, Math.ceil(contentHeightPx / PAGE_CONTENT_HEIGHT_PX));
}

export const harvardCss = /* css */ `
@page { size: ${PAGE.size}; margin: ${PAGE.marginY} ${PAGE.marginX}; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Carlito, Calibri, sans-serif; font-size: 10pt; line-height: 1.3; color: #000; background: #fff;
  font-variant-ligatures: none; font-feature-settings: "liga" 0, "clig" 0; }
a { color: inherit; text-decoration: none; }
.strong { font-weight: 700; }

.cv header { text-align: center; margin-bottom: 4pt; }
.cv h1 { font-size: 10pt; font-weight: 700; }
.cv .contact { margin-top: 10pt; }

.cv h2 {
  display: flex; align-items: center; gap: 6pt;
  font-size: 10pt; font-weight: 700; text-align: center;
  margin: 6pt 0 2pt; break-after: avoid;
}
.cv h2::before, .cv h2::after { content: ""; flex: 1; border-bottom: 0.75pt solid #000; transform: translateY(3pt); }

.cv .summary { text-align: left; }
.cv .entry, .cv .languages { break-inside: avoid; }
.cv .entry + .entry { margin-top: 8pt; }
.cv .project + .project { margin-top: 4pt; }
.cv .row { display: flex; justify-content: space-between; gap: 12pt; }
.cv .row .right { text-align: right; white-space: nowrap; }
.cv ul { list-style: none; }
/* Hanging indent without positioning: positioned boxes paint (and so land in the PDF text) after the flow. */
.cv li { padding-left: 0.5in; text-indent: -0.22in; }
.cv li::before { content: "•"; display: inline-block; width: 0.22in; text-indent: 0; }

@media screen {
  html { background: #e5e5e5; }
  body { width: ${PAGE.width}; min-height: ${PAGE.height}; margin: 16px auto; padding: ${PAGE.marginY} ${PAGE.marginX}; box-shadow: 0 1px 6px rgba(0,0,0,.25); }
}
`;

/**
 * A standalone HTML document around `body` (CV or cover letter markup, or nothing yet), styled with the Harvard CSS and `fontCss`,
 * plus any `css` of its own (a cover letter's).
 */
export function harvardDocument({ title, fontCss, body, css = "" }: { title: string; fontCss: string; body: string; css?: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${fontCss}
${harvardCss}${css}</style>
</head>
<body>${body}</body>
</html>`;
}
