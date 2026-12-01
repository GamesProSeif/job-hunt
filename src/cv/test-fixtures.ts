import type { Db } from "@/db/client";
import type { CvInput } from "./schema";
import { createCvVersion, type CvVersion } from "./versions";

/** A made-up person's one-page CV, with every standard section, for tests. */
export const sampleCv: CvInput = {
  header: {
    name: "Jane Doe",
    title: "Full-Stack Engineer | Web Platforms & Data Pipelines",
    email: "jane.doe@example.com",
    phone: "+1 555 010 0199",
    location: "Springfield, USA",
    website: "janedoe.example.com",
  },
  sections: [
    {
      kind: "summary",
      heading: "Summary",
      text:
        "Full-Stack Engineer who builds web platforms and the data pipelines behind them. " +
        "Ships product features end to end in Python, TypeScript and SQL, and keeps them running in production.",
    },
    {
      kind: "experience",
      heading: "Experience",
      entries: [
        {
          organisation: "Globex Corporation",
          location: "Remote",
          title: "Senior Software Engineer",
          start: { year: 2022 },
          end: "present",
          bullets: [
            "Lead the checkout team's move to a typed API, cutting failed orders by a third",
            "Built the nightly sales pipeline that feeds the finance dashboards",
            "Mentor four engineers through code review and pairing",
          ],
        },
        {
          organisation: "Springfield University",
          location: "Springfield, USA",
          title: "Teaching Assistant (Computer Science Department)",
          start: { year: 2025, month: 9 },
          end: { year: 2026, month: 9 },
          bullets: [],
        },
        {
          organisation: "Initech",
          location: "Springfield, USA",
          title: "Software Engineer",
          start: { year: 2020, month: 9 },
          end: { year: 2025, month: 9 },
          bullets: [
            "Rewrote the internal booking tool, used by 300 staff a day.",
            "Automated the monthly billing export that took two days by hand.",
            "Added integration tests to the release pipeline.",
          ],
        },
      ],
    },
    {
      kind: "education",
      heading: "Education",
      entries: [
        {
          organisation: "Springfield University",
          location: "Springfield, USA",
          title: "M.Sc. in Computer Science.",
          start: { year: 2025, month: 9 },
          end: "present",
          bullets: [],
        },
        {
          organisation: "Springfield University",
          location: "Springfield, USA",
          title: "B.Sc. in Computer Science. GPA: 3.70/4.00",
          start: { year: 2016, month: 9 },
          end: { year: 2020, month: 6 },
          bullets: [],
        },
      ],
    },
    {
      kind: "projects",
      heading: "Projects",
      entries: [
        {
          name: "Recipe Planner",
          bullets: [
            "A meal planning web app with shopping lists, built with Next.js and SQLite",
            "Imports recipes from any page that publishes structured recipe data",
          ],
        },
        {
          name: "Bus Times",
          bullets: ["A small Python service that turns the city's bus feed into live departure boards"],
        },
      ],
    },
    {
      kind: "skills",
      heading: "Skills",
      groups: [
        {
          label: "Programming Languages",
          items: ["SQL", "Python", "JavaScript", "TypeScript", "C", "C++", "C#", "HTML", "CSS"],
        },
        {
          label: "Frameworks & Tools",
          items: ["React", "Next", "Django", "Pandas", "Docker", "TailwindCSS", "ExpressJS"],
        },
      ],
    },
  ],
};

/** Store `sampleCv` as a version named "Sample CV" (id 1 in a fresh database). */
export function createSampleCvVersion(db: Db): CvVersion {
  return createCvVersion(db, { name: "Sample CV", cv: sampleCv });
}

type Section = CvInput["sections"][number];
type ExperienceEntry = Extract<Section, { kind: "experience" }>["entries"][number];

/** An older job with four bullets, to pad a CV out. */
function olderJob(organisation: string, title: string, from: number, to: number, extraBullets: string[] = []): ExperienceEntry {
  return {
    organisation,
    location: "Springfield, USA",
    title,
    start: { year: from, month: 1 },
    end: { year: to, month: 1 },
    bullets: [
      `Owned the ${organisation} reporting service end to end, from schema design to on-call`,
      "Moved the nightly batch jobs to an event-driven pipeline, cutting data delays from hours to minutes",
      "Wrote the team's testing guide and raised integration coverage across the main services",
      "Worked with product and support to triage customer issues and ship fixes within the week",
      ...extraBullets,
    ],
  };
}

/**
 * A made-up person's long CV that renders to exactly two pages: the sample CV with four older jobs, certifications
 * and languages. Sized so page 1 ends just before the Projects heading, with room for that heading and the first line
 * of its first entry: without the Harvard style's keep-together rules the heading would be left alone at the bottom
 * of page 1, or the entry split across the pages (see the page-break tests in export.test.ts).
 */
export const twoPageCv: CvInput = {
  ...sampleCv,
  sections: [
    ...sampleCv.sections.map((section): Section =>
      section.kind === "experience"
        ? {
            ...section,
            entries: [
              ...section.entries,
              olderJob("Umbrella Labs", "Staff Engineer", 2018, 2020, ["Ran the hiring loop for the platform team"]),
              olderJob("Vandelay Industries", "Software Engineer", 2016, 2018),
              olderJob("Stark Logistics", "Junior Developer", 2014, 2016),
              olderJob("Wayne Analytics", "Data Engineer Intern", 2013, 2014),
            ],
          }
        : section,
    ),
    {
      kind: "list",
      heading: "Certifications",
      entries: [
        { title: "AWS Certified Developer", subtitle: "Amazon Web Services", start: { year: 2024, month: 3 }, bullets: [] },
        { title: "Certified Kubernetes Application Developer", subtitle: "The Linux Foundation", start: { year: 2023, month: 6 }, bullets: [] },
      ],
    },
    { kind: "languages", entries: [{ language: "English", proficiency: "Native" }, { language: "Spanish", proficiency: "B2" }] },
  ],
};
