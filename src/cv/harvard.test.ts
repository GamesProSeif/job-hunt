import { describe, expect, it } from "vitest";
import { estimatePageCount, harvardMarkup } from "./harvard";
import type { Cv } from "./schema";

// An A4 page is 297mm ≈ 1122.5px tall at 96px/in; less two 0.5in margins leaves ≈ 1026.5px of content per page.
describe("estimating how many pages a rendered CV fills", () => {
  it("counts content up to one page's printable height as one page", () => {
    expect(estimatePageCount(0)).toBe(1);
    expect(estimatePageCount(900)).toBe(1);
    expect(estimatePageCount(1026)).toBe(1);
  });

  it("counts each page started past that", () => {
    expect(estimatePageCount(1030)).toBe(2);
    expect(estimatePageCount(2100)).toBe(3);
  });
});

describe("rendering list and languages sections", () => {
  const header = { name: "Jane Doe", title: "Engineer", email: "jane@example.com" };

  it("renders each list entry's title, subtitle, date or date range and bullets", () => {
    const cv: Cv = {
      header,
      sections: [
        {
          kind: "list",
          heading: "Certifications",
          entries: [
            { title: "AWS Certified Developer", subtitle: "Amazon Web Services", start: { year: 2024, month: 3 }, bullets: [] },
            { title: "Volunteer mentor", start: { year: 2023 }, end: "present", bullets: ["Mentor two students a term"] },
          ],
        },
      ],
    };
    const html = harvardMarkup(cv);
    expect(html).toContain("<h2>Certifications</h2>");
    expect(html).toContain('<div class="row"><span class="strong">AWS Certified Developer</span><span class="right">Mar 2024</span></div>');
    expect(html).toContain('<div class="row"><span>Amazon Web Services</span></div>');
    expect(html).toContain('<span class="strong">Volunteer mentor</span><span class="right">2023 – Present</span>');
    expect(html).toContain("<ul><li>Mentor two students a term</li></ul>");
  });

  it("renders languages on one line, with the proficiency in brackets only when there is one", () => {
    const cv: Cv = {
      header,
      sections: [{ kind: "languages", heading: "Languages", entries: [{ language: "English", proficiency: "Native" }, { language: "Arabic" }] }],
    };
    const html = harvardMarkup(cv);
    expect(html).toContain('<p class="languages">English (Native)<span class="sep"> • </span>Arabic</p>');
  });
});
