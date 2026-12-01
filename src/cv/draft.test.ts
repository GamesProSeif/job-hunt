import { describe, expect, it } from "vitest";
import { cvToDraft, checkDraft, describePath, draftToCvInput, emptyDraft, issuesAt, moveItem, newSection, type CvDraft } from "./draft";
import { parseCv, type Cv } from "./schema";
import { sampleCv } from "@/cv/test-fixtures";

function parsed(input: unknown): Cv {
  const result = parseCv(input);
  if (!result.success) throw new Error(JSON.stringify(result.issues));
  return result.cv;
}

const sample = parsed(sampleCv);

describe("an editor draft of a CV", () => {
  it("round-trips a CV unchanged", () => {
    expect(parsed(draftToCvInput(cvToDraft(sample)))).toEqual(sample);
  });

  it("holds every field as text the form can edit", () => {
    const draft = cvToDraft(sample);

    expect(draft.header).toMatchObject({ name: "Jane Doe", website: "janedoe.example.com", linkedin: "", github: "" });
    const experience = draft.sections[1];
    if (experience.kind !== "experience") throw new Error("expected experience");
    expect(experience.entries[0]).toMatchObject({
      organisation: "Globex Corporation",
      start: { year: "2022", month: "" },
      end: { year: "", month: "", present: true },
    });
    expect(experience.entries[1]).toMatchObject({ start: { year: "2025", month: "9" }, end: { year: "2026", month: "9", present: false } });
    const skills = draft.sections[4];
    if (skills.kind !== "skills") throw new Error("expected skills");
    expect(skills.groups[0].items).toBe("SQL, Python, JavaScript, TypeScript, C, C++, C#, HTML, CSS");
  });

  it("drops blank optional fields and dates, and splits skills on commas", () => {
    const draft: CvDraft = {
      header: { name: "Ada", title: "Engineer", email: "ada@example.com", phone: " ", location: "", website: "", linkedin: "", github: "" },
      sections: [
        {
          kind: "experience",
          heading: "Experience",
          entries: [
            {
              organisation: "Acme",
              location: "",
              title: "Engineer",
              start: { year: "2021", month: "3" },
              end: { year: "", month: "", present: false },
              bullets: ["Shipped it"],
            },
          ],
        },
        { kind: "skills", heading: "Skills", groups: [{ label: "Languages", items: " Python,TypeScript , ,SQL" }] },
      ],
    };

    expect(parsed(draftToCvInput(draft))).toEqual({
      header: { name: "Ada", title: "Engineer", email: "ada@example.com" },
      sections: [
        {
          kind: "experience",
          heading: "Experience",
          entries: [{ organisation: "Acme", title: "Engineer", start: { year: 2021, month: 3 }, bullets: ["Shipped it"] }],
        },
        { kind: "skills", heading: "Skills", groups: [{ label: "Languages", items: ["Python", "TypeScript", "SQL"] }] },
      ],
    });
  });
});

describe("checking a draft", () => {
  it("reports problems at the paths of the fields that hold them", () => {
    const draft = cvToDraft(sample);
    draft.header.email = "nope";
    const experience = draft.sections[1];
    if (experience.kind !== "experience") throw new Error("expected experience");
    experience.entries[0].bullets[1] = "  ";
    experience.entries[2].start = { year: "20x5", month: "" };

    const check = checkDraft(draft);

    expect(check.valid).toBe(false);
    expect(check.issues.map((i) => i.path)).toEqual([
      "header.email",
      "sections.1.entries.0.bullets.1",
      "sections.1.entries.2.start.year",
    ]);
    expect(issuesAt(check.issues, "sections.1.entries.2.start.year")).toHaveLength(1);
    expect(issuesAt(check.issues, "sections.1.entries.2.start.month")).toEqual([]);
  });

  it("still gives a CV to preview while the draft is invalid", () => {
    const draft = cvToDraft(sample);
    draft.header.name = "";
    draft.header.title = "Data Engineer";

    const check = checkDraft(draft);

    expect(check.valid).toBe(false);
    expect(check.cv.header).toMatchObject({ name: "", title: "Data Engineer" });
    expect(check.cv.sections).toHaveLength(sample.sections.length);
  });

  it("gives the validated CV when the draft is valid", () => {
    expect(checkDraft(cvToDraft(sample))).toEqual({ valid: true, issues: [], cv: sample });
  });
});

describe("describing where a problem is", () => {
  it("names the section by its heading and counts items from one", () => {
    const draft = cvToDraft(sample);

    expect(describePath(draft, "header.email")).toBe("Header › email");
    expect(describePath(draft, "sections.1.entries.2.start.year")).toBe("Experience › entry 3 › start › year");
    expect(describePath(draft, "sections.1.entries.0.bullets.1")).toBe("Experience › entry 1 › bullet 2");
    expect(describePath(draft, "sections.3.entries.1.name")).toBe("Projects › project 2 › name");
    expect(describePath(draft, "sections.4.groups.0.items")).toBe("Skills › group 1 › items");
    expect(describePath(draft, "")).toBe("CV");
  });
});

describe("list and languages sections in a draft", () => {
  const withExtras = parsed({
    ...sampleCv,
    sections: [
      {
        kind: "list",
        heading: "Certifications",
        entries: [
          { title: "AWS Certified Developer", subtitle: "Amazon Web Services", start: { year: 2024, month: 3 }, bullets: [] },
          { title: "Volunteer mentor", start: { year: 2023 }, end: "present", bullets: ["Mentor two students a term"] },
        ],
      },
      { kind: "languages", heading: "Languages", entries: [{ language: "English", proficiency: "Native" }, { language: "Arabic" }] },
    ],
  });

  it("round-trip unchanged, with blank subtitles and proficiencies left out", () => {
    const draft = cvToDraft(withExtras);
    expect(draft.sections[1]).toEqual({
      kind: "languages",
      heading: "Languages",
      entries: [{ language: "English", proficiency: "Native" }, { language: "Arabic", proficiency: "" }],
    });
    expect(parsed(draftToCvInput(draft))).toEqual(withExtras);
  });

  it("name their items when describing a problem", () => {
    const draft = cvToDraft(withExtras);
    expect(describePath(draft, "sections.0.entries.1.title")).toBe("Certifications › entry 2 › title");
    expect(describePath(draft, "sections.1.entries.0.language")).toBe("Languages › language 1 › language");
  });

  it("start a list with no heading, since only the user knows what it lists", () => {
    expect(newSection("list")).toEqual({ kind: "list", heading: "", entries: [] });
    expect(newSection("languages")).toEqual({ kind: "languages", heading: "Languages", entries: [] });
  });
});

describe("an empty draft", () => {
  it("has a blank header and no sections, and needs a name, title and email", () => {
    const check = checkDraft(emptyDraft());
    expect(check.cv.sections).toEqual([]);
    expect(check.issues.map((i) => i.path)).toEqual(["header.name", "header.title", "header.email"]);
  });
});

describe("new sections", () => {
  it("start empty under their standard heading", () => {
    expect(newSection("projects")).toEqual({ kind: "projects", heading: "Projects", entries: [] });
    expect(newSection("summary")).toEqual({ kind: "summary", heading: "Summary", text: "" });
  });
});

describe("moving an item in a list", () => {
  it("moves it to the new index, leaving the original list alone", () => {
    const list = ["a", "b", "c", "d"];

    expect(moveItem(list, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(list, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(list).toEqual(["a", "b", "c", "d"]);
  });

  it("leaves the list as it is when the move goes past either end", () => {
    expect(moveItem(["a", "b"], 0, -1)).toEqual(["a", "b"]);
    expect(moveItem(["a", "b"], 1, 2)).toEqual(["a", "b"]);
  });
});
