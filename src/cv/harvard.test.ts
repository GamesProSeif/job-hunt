import { describe, expect, it } from "vitest";
import { estimatePageCount } from "./harvard";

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
