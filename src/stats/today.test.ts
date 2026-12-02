import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { sampleSearchPreferences } from "@/leads/test-fixtures";
import { saveSearchPreferences } from "@/leads/preferences";
import { openDb, type Db } from "@/db/client";
import { createApplication, setApplicationArchived, type ApplicationInput } from "@/applications/applications";
import { recordStatusChange, setFollowUp } from "@/applications/pipeline";
import { createLeadSearchKind } from "@/leads/lead-search";
import { runToCompletion } from "@/runs/test-support";
import { convertLead, dismissLead } from "@/leads/triage";
import { setWeeklyTarget } from "./weekly-target";
import { getTodaySummary, mondayOf } from "./today";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
  saveSearchPreferences(db, sampleSearchPreferences);
});

const apply = (input: Partial<ApplicationInput> & { appliedOn: string }, draft = false) =>
  createApplication(db, { company: "Acme", position: "AI Engineer", channel: "Wellfound", ...input }, { draft });

// 2026-11-30 is a Monday.
const today = "2026-12-02";

describe("mondayOf", () => {
  it("finds the Monday of the week, Sunday included", () => {
    expect(mondayOf("2026-11-30")).toBe("2026-11-30");
    expect(mondayOf("2026-12-06")).toBe("2026-11-30");
    expect(mondayOf("2026-12-07")).toBe("2026-12-07");
  });
});

describe("applications sent", () => {
  it("counts today's and this week's, archived ones included, drafts and other weeks left out", () => {
    apply({ appliedOn: today });
    setApplicationArchived(db, apply({ appliedOn: today }).id, true);
    apply({ appliedOn: "2026-11-30" });
    apply({ appliedOn: "2026-11-29" }); // last week's Sunday
    apply({ appliedOn: today }, true);
    setWeeklyTarget(db, 15);

    const summary = getTodaySummary(db, { today });

    expect(summary.sentToday).toBe(2);
    expect(summary.week.map((day) => day.count)).toEqual([1, 0, 2, 0, 0, 0, 0]);
    expect(summary.week[0].date).toBe("2026-11-30");
    expect(summary.sentThisWeek).toBe(3);
    expect(summary.leftThisWeek).toBe(12);
  });

  it("leaves nothing to send once the week's target is reached", () => {
    setWeeklyTarget(db, 1);
    apply({ appliedOn: today });
    apply({ appliedOn: today });
    expect(getTodaySummary(db, { today }).leftThisWeek).toBe(0);
  });
});

describe("the pipeline", () => {
  it("counts sent applications awaiting a reply and those in process, leaving out drafts and archived ones", () => {
    apply({ appliedOn: "2026-11-20" });
    setApplicationArchived(db, apply({ appliedOn: "2026-11-20" }).id, true);
    recordStatusChange(db, apply({ appliedOn: "2026-11-20" }).id, { status: "interview", changedOn: "2026-11-25" });
    recordStatusChange(db, apply({ appliedOn: "2026-11-20" }).id, { status: "rejected", changedOn: "2026-11-25" });
    apply({ appliedOn: today }, true);

    const summary = getTodaySummary(db, { today });

    expect(summary.awaitingReply).toBe(1);
    expect(summary.inProcess).toBe(1);
  });
});

describe("waiting work", () => {
  it("lists drafts that are not archived, newest first, with their full count", () => {
    apply({ appliedOn: today, company: "Old" }, true);
    apply({ appliedOn: today, company: "New" }, true);
    setApplicationArchived(db, apply({ appliedOn: today, company: "Archived" }, true).id, true);

    const summary = getTodaySummary(db, { today, limit: 1 });

    expect(summary.drafts.map((draft) => draft.company)).toEqual(["New"]);
    expect(summary.draftCount).toBe(2);
  });

  it("lists follow-ups due today or earlier", () => {
    setFollowUp(db, apply({ appliedOn: "2026-11-20", company: "Due" }).id, "2026-12-01");
    setFollowUp(db, apply({ appliedOn: "2026-11-20", company: "Later" }).id, "2026-12-09");
    expect(getTodaySummary(db, { today }).followUps.map((a) => a.company)).toEqual(["Due"]);
  });

  it("offers the best-fit leads not yet applied to or dismissed", async () => {
    const lead = (company: string, fitScore: number) => ({
      company,
      role: "AI Engineer",
      postingUrl: `https://${company.toLowerCase()}.example/jobs/1`,
      location: "Remote, Europe",
      workMode: "remote",
      targetIndex: 0,
      salary: null,
      fitScore,
      rationale: "LLM product work.",
      source: "Wellfound",
    });
    await runToCompletion(db, createLeadSearchKind(async () => ({
      leads: [lead("Low", 40), lead("High", 90), lead("Mid", 60), lead("Gone", 80), lead("Taken", 85)],
    })));
    const byCompany = (name: string) => getTodaySummary(db, { today, limit: 10 }).nextLeads.find((l) => l.company === name)!;
    dismissLead(db, byCompany("Gone").id);
    await convertLead(db, byCompany("Taken").id, { fetchJobDescription: async () => null, today });

    const summary = getTodaySummary(db, { today, limit: 2 });

    expect(summary.nextLeads.map((l) => l.company)).toEqual(["High", "Mid"]);
    expect(summary.openLeadCount).toBe(3);
    expect(summary.latestRun?.status).toBe("succeeded");
  });
});
