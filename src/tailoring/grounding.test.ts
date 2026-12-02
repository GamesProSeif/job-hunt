import { describe, expect, it } from "vitest";
import { parseCv, type Cv, type CvInput } from "@/cv/schema";
import { sampleCv } from "@/cv/test-fixtures";
import { findUngroundedItems } from "./grounding";

function cv(input: CvInput): Cv {
  const parsed = parseCv(input);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.issues));
  return parsed.cv;
}

const master = cv(sampleCv);

/** The master profile with `change` applied to a deep copy of it, as a draft. */
function draftWith(change: (draft: CvInput) => void): Cv {
  const draft = structuredClone(sampleCv);
  change(draft);
  return cv(draft);
}

const experience = (draft: CvInput) => draft.sections.find((s) => s.kind === "experience")! as Extract<CvInput["sections"][number], { kind: "experience" }>;
const education = (draft: CvInput) => draft.sections.find((s) => s.kind === "education")! as Extract<CvInput["sections"][number], { kind: "education" }>;

describe("the grounding check", () => {
  it("accepts a draft that is the master profile", () => {
    expect(findUngroundedItems(master, master, [])).toEqual([]);
  });

  it("accepts a draft that selects, reorders and rephrases the master profile's facts", () => {
    const draft = draftWith((d) => {
      d.header.title = "Backend Engineer"; // the title line is rephrased freely
      const section = experience(d);
      section.entries = [section.entries[2], section.entries[0]].map((entry) => ({ ...entry, bullets: entry.bullets?.slice(0, 1).map((b) => `Reworded: ${b}`) }));
      d.sections = [d.sections.find((s) => s.kind === "summary")!, section, education(d)];
    });
    expect(findUngroundedItems(draft, master, [])).toEqual([]);
  });

  it("finds a name or contact detail the master profile does not have", () => {
    const draft = draftWith((d) => {
      d.header.name = "Jane Q. Doe";
      d.header.email = "jane@elsewhere.example.com";
      d.header.phone = "+1 555 010 0000";
      d.header.github = "github.com/jdoe";
    });
    expect(findUngroundedItems(draft, master, []).map((i) => [i.kind, i.value])).toEqual([
      ["name", "Jane Q. Doe"],
      ["email", "jane@elsewhere.example.com"],
      ["phone", "+1 555 010 0000"],
      ["github", "github.com/jdoe"],
    ]);
  });

  it("finds an employer and a job title the master profile does not have, naming where in the draft they are", () => {
    const draft = draftWith((d) => {
      const entry = experience(d).entries[0];
      entry.organisation = "Hooli";
      entry.title = "Chief Architect";
    });
    const found = findUngroundedItems(draft, master, []);
    expect(found).toEqual([
      expect.objectContaining({ kind: "employer", value: "Hooli", path: "sections.1.entries.0.organisation" }),
      expect.objectContaining({ kind: "job title", value: "Chief Architect", path: "sections.1.entries.0.title" }),
    ]);
  });

  it("finds a school and a degree the master profile does not have", () => {
    const draft = draftWith((d) => {
      const entry = education(d).entries[0];
      entry.organisation = "MIT";
      entry.title = "Ph.D. in Physics";
    });
    expect(findUngroundedItems(draft, master, []).map((i) => [i.kind, i.value])).toEqual([
      ["school", "MIT"],
      ["degree", "Ph.D. in Physics"],
    ]);
  });

  it("finds a date the master profile does not have, but accepts the ones it has and 'present'", () => {
    const draft = draftWith((d) => {
      experience(d).entries[0].start = { year: 2019 };
      experience(d).entries[2].end = { year: 2025, month: 9 };
    });
    expect(findUngroundedItems(draft, master, []).map((i) => [i.kind, i.value, i.path])).toEqual([["date", "2019", "sections.1.entries.0.start"]]);
  });

  it("does not treat a different month of a known year as the same date", () => {
    const draft = draftWith((d) => {
      experience(d).entries[2].start = { year: 2020, month: 10 };
    });
    expect(findUngroundedItems(draft, master, []).map((i) => i.value)).toEqual(["Oct 2020"]);
  });

  it("ignores case, spacing and trailing punctuation when matching", () => {
    const draft = draftWith((d) => {
      experience(d).entries[0].organisation = "  globex   corporation. ";
      d.header.website = "https://janedoe.example.com/";
    });
    expect(findUngroundedItems(draft, master, [])).toEqual([]);
  });

  it("accepts facts the user gave in their answers", () => {
    const draft = draftWith((d) => {
      experience(d).entries[0].organisation = "Hooli";
      experience(d).entries[0].start = { year: 2019 };
      education(d).entries[0].title = "Certificate in Data Engineering";
    });
    const answers = ["At Hooli, from 2019, I ran the data platform.", "I did a Certificate in Data Engineering online."];
    expect(findUngroundedItems(draft, master, answers)).toEqual([]);
  });

  it("still finds what the answers do not cover", () => {
    const draft = draftWith((d) => {
      experience(d).entries[0].organisation = "Hooli";
      experience(d).entries[0].title = "Chief Architect";
    });
    const found = findUngroundedItems(draft, master, ["I worked at Hooli."]);
    expect(found.map((i) => [i.kind, i.value])).toEqual([["job title", "Chief Architect"]]);
  });
});
