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
