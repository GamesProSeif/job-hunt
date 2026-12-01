import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { openDb, type Db } from "@/db/client";
import { getNewestCvVersion } from "@/cv/versions";
import { duplicateCvVersion } from "@/cv/manage-versions";
import { createApplication, type ApplicationInput } from "@/applications/applications";
import { recordStatusChange } from "@/applications/pipeline";
import { getDashboardStats } from "./stats";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

const apply = (input: Partial<ApplicationInput> & { appliedOn: string }) =>
  createApplication(db, { company: "Acme", position: "AI Engineer", channel: "Wellfound", ...input });

// 2026-11-30 is a Monday.
const today = "2026-12-02";

describe("applications per week", () => {
  it("counts applications in each week, Monday to Sunday, ending with this week, including empty weeks", () => {
    apply({ appliedOn: "2026-11-16" }); // Monday
    apply({ appliedOn: "2026-11-22" }); // Sunday, same week
    apply({ appliedOn: "2026-12-01" });

    const { weeks } = getDashboardStats(db, { today, weeks: 4 });

    expect(weeks).toEqual([
      { weekStart: "2026-11-09", count: 0 },
      { weekStart: "2026-11-16", count: 2 },
      { weekStart: "2026-11-23", count: 0 },
      { weekStart: "2026-11-30", count: 1 },
    ]);
  });

  it("keeps weeks whole across a new year, and leaves out applications dated after this week", () => {
    apply({ appliedOn: "2026-12-31" }); // Thursday of the week starting Monday 2026-12-28
    apply({ appliedOn: "2027-01-03" }); // Sunday, same week
    apply({ appliedOn: "2027-01-04" }); // next Monday, after the week `today` is in

    const { weeks } = getDashboardStats(db, { today: "2027-01-02", weeks: 2 });

    expect(weeks).toEqual([
      { weekStart: "2026-12-21", count: 0 },
      { weekStart: "2026-12-28", count: 2 },
    ]);
  });
});

describe("status breakdown", () => {
  it("counts applications at each current status, in pipeline order, including statuses no application is at", () => {
    apply({ appliedOn: "2026-11-02" });
    const screened = apply({ appliedOn: "2026-11-03" });
    const rejected = apply({ appliedOn: "2026-11-04" });
    recordStatusChange(db, screened.id, { status: "screening", changedOn: "2026-11-10" });
    recordStatusChange(db, rejected.id, { status: "screening", changedOn: "2026-11-10" });
    recordStatusChange(db, rejected.id, { status: "rejected", changedOn: "2026-11-12" });

    const { statuses } = getDashboardStats(db, { today });

    expect(statuses).toEqual([
      { status: "applied", count: 1 },
      { status: "screening", count: 1 },
      { status: "interview", count: 0 },
      { status: "offer", count: 0 },
      { status: "rejected", count: 1 },
      { status: "ghosted", count: 0 },
    ]);
  });
});

describe("response rate", () => {
  it("by channel: the share of applications that reached screening or beyond, even if later rejected", () => {
    const wellfoundScreened = apply({ appliedOn: "2026-11-02", channel: "Wellfound" });
    const wellfoundRejected = apply({ appliedOn: "2026-11-02", channel: "wellfound" });
    apply({ appliedOn: "2026-11-03", channel: "Wellfound" });
    apply({ appliedOn: "2026-11-03", channel: "Wellfound" });
    const hnInterview = apply({ appliedOn: "2026-11-04", channel: "HN Who is hiring" });
    const hnGhosted = apply({ appliedOn: "2026-11-04", channel: "HN Who is hiring" });
    recordStatusChange(db, wellfoundScreened.id, { status: "screening", changedOn: "2026-11-10" });
    recordStatusChange(db, wellfoundScreened.id, { status: "rejected", changedOn: "2026-11-12" });
    recordStatusChange(db, wellfoundRejected.id, { status: "rejected", changedOn: "2026-11-10" });
    recordStatusChange(db, hnInterview.id, { status: "interview", changedOn: "2026-11-10" });
    recordStatusChange(db, hnGhosted.id, { status: "ghosted", changedOn: "2026-11-20" });

    const { byChannel } = getDashboardStats(db, { today });

    // Most applications first; channels that differ only in case are one channel.
    expect(byChannel).toEqual([
      { channel: "Wellfound", applied: 4, responded: 1, rate: 0.25 },
      { channel: "HN Who is hiring", applied: 2, responded: 1, rate: 0.5 },
    ]);
  });
});

describe("response rate by CV version", () => {
  it("groups applications by the CV version sent, with those sent without one on their own", () => {
    const base = getNewestCvVersion(db)!;
    const tailored = duplicateCvVersion(db, base.id);
    const withBase = apply({ appliedOn: "2026-11-02", cvVersionId: base.id });
    apply({ appliedOn: "2026-11-02", cvVersionId: base.id });
    const withTailored = apply({ appliedOn: "2026-11-03", cvVersionId: tailored.id });
    apply({ appliedOn: "2026-11-04" });
    recordStatusChange(db, withBase.id, { status: "offer", changedOn: "2026-11-20" });
    recordStatusChange(db, withTailored.id, { status: "interview", changedOn: "2026-11-10" });

    const { byCvVersion } = getDashboardStats(db, { today });

    expect(byCvVersion).toEqual([
      { cvVersion: { id: base.id, name: base.name }, applied: 2, responded: 1, rate: 0.5 },
      { cvVersion: { id: tailored.id, name: tailored.name }, applied: 1, responded: 1, rate: 1 },
      { cvVersion: null, applied: 1, responded: 0, rate: 0 },
    ]);
  });
});
