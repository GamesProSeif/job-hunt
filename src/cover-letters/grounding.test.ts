import { describe, expect, it } from "vitest";
import type { CoverLetter } from "./schema";
import { findUngroundedNumbers, numbersIn } from "./grounding";

const letter = (paragraphs: string[], rest: Partial<CoverLetter> = {}): CoverLetter => ({
  recipient: { company: "Acme" },
  greeting: "Dear Hiring Manager,",
  paragraphs,
  signOff: "Kind regards,",
  ...rest,
});

describe("numbersIn", () => {
  it("finds numbers written as digits, as the reader sees them", () => {
    expect(numbersIn("5 years, 40% faster, $120,000, 3.5 million, 2020-2023, 10x, 5+")).toEqual(["5", "40", "120000", "3.5", "2020", "2023", "10", "5"]);
  });

  it("ignores digits inside names and words", () => {
    expect(numbersIn("ES6, Web3, H2O and S3 are not counts")).toEqual([]);
  });

  it("reads thousands separators and a trailing full stop", () => {
    expect(numbersIn("1,000 users in 2024.")).toEqual(["1000", "2024"]);
  });
});

describe("findUngroundedNumbers", () => {
  it("is empty when the letter has no numbers, or every number is in a source", () => {
    expect(findUngroundedNumbers(letter(["I build LLM features."]), [])).toEqual([]);
    expect(findUngroundedNumbers(letter(["I cut latency by 40% over 3 years."]), ["Reduced latency by 40%", "3 years at Initech"])).toEqual([]);
  });

  it("lists each number no source has, with where the letter states it", () => {
    const found = findUngroundedNumbers(letter(["Fine.", "I served 2 million users and led 12 engineers."]), ["Served 2 million users"]);
    expect(found).toEqual([{ value: "12", path: "paragraphs.1" }]);
  });

  it("checks every part of the letter", () => {
    const found = findUngroundedNumbers(letter(["Fine."], { greeting: "Dear Team 42,", recipient: { name: "Jo 7", company: "Acme 9" }, signOff: "Best 3," }), []);
    expect(found.map((item) => [item.path, item.value])).toEqual([
      ["recipient.name", "7"],
      ["recipient.company", "9"],
      ["greeting", "42"],
      ["signOff", "3"],
    ]);
  });

  it("matches a number however the source writes it", () => {
    expect(findUngroundedNumbers(letter(["Grew revenue from $1,200,000 to 3.50 million."]), ["1200000 revenue", "3.5 million"])).toEqual([]);
    expect(findUngroundedNumbers(letter(["Over 50 clients."]), ["150 clients"])).toEqual([{ value: "50", path: "paragraphs.0" }]);
  });

  it("does not take part of a longer number for a match", () => {
    expect(findUngroundedNumbers(letter(["I have 20 years."]), ["2020 to 2024"])).toEqual([{ value: "20", path: "paragraphs.0" }]);
  });

  it("lists a number once per place, however often it repeats there", () => {
    expect(findUngroundedNumbers(letter(["9 of 9 and 9"]), [])).toEqual([{ value: "9", path: "paragraphs.0" }]);
  });
});
