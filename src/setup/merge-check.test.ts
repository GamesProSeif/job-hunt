import { describe, expect, it } from "vitest";
import { parseCv, type Cv } from "@/cv/schema";
import { sampleCv } from "@/cv/test-fixtures";
import { findRemovals } from "./merge-check";

const profile = (): Cv => {
  const parsed = parseCv(structuredClone(sampleCv));
  if (!parsed.success) throw new Error("fixture invalid");
  return parsed.cv;
};

describe("checking that a merge removes nothing", () => {
  it("accepts a profile that only adds and updates", () => {
    const merged = profile();
    merged.header.title = "Staff Engineer";
    const experience = merged.sections.find((s) => s.kind === "experience")!;
    if (experience.kind !== "experience") throw new Error();
    experience.entries[0].bullets.push("Cut deploy time in half");
    experience.entries[0].title = "Principal Software Engineer";
    experience.entries.push({ organisation: "Hooli", title: "Engineer", bullets: [] });
    merged.sections.push({ kind: "list", heading: "Awards", entries: [{ title: "Hackathon winner", bullets: [] }] });

    expect(findRemovals(profile(), merged)).toEqual([]);
  });

  it("finds a removed experience entry", () => {
    const merged = profile();
    const experience = merged.sections.find((s) => s.kind === "experience")!;
    if (experience.kind !== "experience") throw new Error();
    const [dropped] = experience.entries.splice(1, 1);

    expect(findRemovals(profile(), merged)).toEqual([`Experience: "${dropped.organisation}"`]);
  });

  it("finds a removed section, project and skill group", () => {
    const merged = profile();
    merged.sections = merged.sections.filter((s) => s.kind !== "education");
    const projects = merged.sections.find((s) => s.kind === "projects");
    if (projects?.kind === "projects") projects.entries.pop();
    const skills = merged.sections.find((s) => s.kind === "skills");
    if (skills?.kind === "skills") skills.groups.pop();

    const removed = findRemovals(profile(), merged);

    expect(removed).toContain('Section "Education"');
    expect(removed.some((r) => r.startsWith("Projects:"))).toBe(true);
    expect(removed.some((r) => r.startsWith("Skills:"))).toBe(true);
  });

  it("finds a removed skill inside a kept group", () => {
    const merged = profile();
    const skills = merged.sections.find((s) => s.kind === "skills");
    if (skills?.kind !== "skills") throw new Error();
    skills.groups[0].items = skills.groups[0].items.filter((item) => item !== "Python");

    expect(findRemovals(profile(), merged)).toEqual([`Skills / ${skills.groups[0].label}: "Python"`]);
  });

  it("matches without regard to case or spacing, and counts repeated entries", () => {
    const merged = profile();
    const experience = merged.sections.find((s) => s.kind === "experience");
    if (experience?.kind !== "experience") throw new Error();
    experience.entries[0].organisation = `  ${experience.entries[0].organisation.toUpperCase()} `;
    expect(findRemovals(profile(), merged)).toEqual([]);

    const twice = profile();
    const twiceExperience = twice.sections.find((s) => s.kind === "experience");
    if (twiceExperience?.kind !== "experience") throw new Error();
    twiceExperience.entries.push({ ...twiceExperience.entries[0] });
    const dropsOne = profile();
    // The old profile held the same organisation twice; the new one only once.
    expect(findRemovals(twice, dropsOne)).toHaveLength(1);
  });

  it("finds a removed contact detail and a removed bullet, but allows rewording one", () => {
    const merged = profile();
    delete merged.header.phone;
    const experience = merged.sections.find((s) => s.kind === "experience");
    if (experience?.kind !== "experience") throw new Error();
    const [first] = experience.entries;
    const bulletCount = first.bullets.length;
    first.bullets = first.bullets.slice(0, -1);

    expect(findRemovals(profile(), merged)).toEqual([`Header: phone`, `Experience: "${first.organisation}" has ${bulletCount - 1} bullets, it had ${bulletCount}`]);

    const reworded = profile();
    const rewordedExperience = reworded.sections.find((s) => s.kind === "experience");
    if (rewordedExperience?.kind !== "experience") throw new Error();
    rewordedExperience.entries[0].bullets = rewordedExperience.entries[0].bullets.map((bullet) => `${bullet} (reworded)`);
    expect(findRemovals(profile(), reworded)).toEqual([]);
  });

  it("has nothing to remove from when there was no master profile", () => {
    expect(findRemovals(undefined, profile())).toEqual([]);
  });
});
