import { beforeEach, describe, expect, it } from "vitest";
import { createSampleCvVersion } from "@/cv/test-fixtures";
import { openDb, type Db } from "@/db/client";
import {
  ApplicationNotFoundError,
  ApplicationValidationError,
  createApplication,
  getApplication,
  setApplicationArchived,
  submitApplication,
  updateApplication,
  type ApplicationInput,
} from "./applications";
import {
  FollowUpValidationError,
  followUpState,
  listDueFollowUps,
  listStatusHistory,
  recordStatusChange,
  removeStatusChange,
  setApplicationNotes,
  setFollowUp,
  StatusChangeNotFoundError,
  StatusChangeRemovalError,
  StatusChangeValidationError,
} from "./pipeline";

let db: Db;
beforeEach(() => {
  db = openDb(":memory:");
  createSampleCvVersion(db);
});

const acme: ApplicationInput = { company: "Acme", position: "AI Engineer", channel: "Wellfound", appliedOn: "2026-11-02" };

describe("moving an application through the pipeline", () => {
  it("starts as applied, on the date applied", () => {
    const { id } = createApplication(db, acme);

    expect(getApplication(db, id)?.status).toBe("applied");
    expect(listStatusHistory(db, id)).toEqual([{ id: null, status: "applied", changedOn: "2026-11-02", note: null, recordedAt: null }]);
  });

  it("records each status change with its date and note, keeping the history in date order", () => {
    const { id } = createApplication(db, acme);

    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10", note: "Recruiter call booked" });
    recordStatusChange(db, id, { status: "interview", changedOn: "2026-11-17" });

    expect(getApplication(db, id)?.status).toBe("interview");
    const history = listStatusHistory(db, id);
    expect(history.map(({ status, changedOn, note }) => ({ status, changedOn, note }))).toEqual([
      { status: "applied", changedOn: "2026-11-02", note: null },
      { status: "screening", changedOn: "2026-11-10", note: "Recruiter call booked" },
      { status: "interview", changedOn: "2026-11-17", note: null },
    ]);
    expect(history[1].recordedAt).toBeInstanceOf(Date);
  });
});

describe("refusing a status change", () => {
  it("names each bad field: an unknown status, an impossible date, a date before the application", () => {
    const { id } = createApplication(db, acme);

    const issues = (input: Parameters<typeof recordStatusChange>[2]) => {
      try {
        recordStatusChange(db, id, input);
      } catch (error) {
        expect(error).toBeInstanceOf(StatusChangeValidationError);
        return (error as StatusChangeValidationError).issues.map((i) => i.field);
      }
      throw new Error("expected the change to be refused");
    };

    expect(issues({ status: "hired" as never, changedOn: "2026-02-30" })).toEqual(["status", "changedOn"]);
    expect(issues({ status: "screening", changedOn: "2026-11-01" })).toEqual(["changedOn"]);
    expect(listStatusHistory(db, id)).toHaveLength(1);
    expect(getApplication(db, id)?.status).toBe("applied");
  });

  it("refuses moving to the status the application is already in", () => {
    const { id } = createApplication(db, acme);
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" });

    expect(() => recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-11" })).toThrow(
      StatusChangeValidationError,
    );
    expect(listStatusHistory(db, id)).toHaveLength(2);
  });

  it("refuses a backdated change that repeats the status just before or after it, and refuses applied", () => {
    const { id } = createApplication(db, acme);
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" });
    recordStatusChange(db, id, { status: "interview", changedOn: "2026-11-17" });

    const refused = (input: Parameters<typeof recordStatusChange>[2]) =>
      expect(() => recordStatusChange(db, id, input)).toThrow(StatusChangeValidationError);
    refused({ status: "screening", changedOn: "2026-11-12" });
    refused({ status: "interview", changedOn: "2026-11-12" });
    refused({ status: "applied", changedOn: "2026-11-20" });

    recordStatusChange(db, id, { status: "interview", changedOn: "2026-11-05" });
    expect(listStatusHistory(db, id).map((e) => e.status)).toEqual(["applied", "interview", "screening", "interview"]);
  });

  it("refuses a draft, which has not been sent yet, until it is submitted", () => {
    const { id } = createApplication(db, acme, { draft: true });
    expect(() => recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" })).toThrow(
      "Submit the application before moving it through the pipeline.",
    );

    submitApplication(db, id, "2026-11-05");
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" });
    expect(getApplication(db, id)?.status).toBe("screening");
  });

  it("fails for an application that does not exist", () => {
    expect(() => recordStatusChange(db, 99, { status: "screening", changedOn: "2026-11-10" })).toThrow(
      ApplicationNotFoundError,
    );
  });
});

describe("a backdated status change", () => {
  it("slots into the history by date, and the current status stays the latest by date", () => {
    const { id } = createApplication(db, acme);
    recordStatusChange(db, id, { status: "interview", changedOn: "2026-11-17" });
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10", note: "  Forgot to log the screen  " });

    expect(getApplication(db, id)?.status).toBe("interview");
    expect(listStatusHistory(db, id).map((e) => [e.status, e.note])).toEqual([
      ["applied", null],
      ["screening", "Forgot to log the screen"],
      ["interview", null],
    ]);
  });
});

describe("removing a status change recorded by mistake", () => {
  const statuses = (id: number) => listStatusHistory(db, id).map((e) => [e.status, e.changedOn]);
  const changeId = (id: number, index: number) => listStatusHistory(db, id)[index].id!;

  it("drops it from the history and makes the latest remaining status current", () => {
    const { id } = createApplication(db, acme);
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" });
    recordStatusChange(db, id, { status: "rejected", changedOn: "2026-11-12" });

    removeStatusChange(db, id, changeId(id, 2));

    expect(statuses(id)).toEqual([["applied", "2026-11-02"], ["screening", "2026-11-10"]]);
    expect(getApplication(db, id)?.status).toBe("screening");

    removeStatusChange(db, id, changeId(id, 1));
    expect(getApplication(db, id)?.status).toBe("applied");
  });

  it("keeps the current status when an earlier change is removed", () => {
    const { id } = createApplication(db, acme);
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" });
    recordStatusChange(db, id, { status: "interview", changedOn: "2026-11-12" });

    removeStatusChange(db, id, changeId(id, 1));

    expect(statuses(id)).toEqual([["applied", "2026-11-02"], ["interview", "2026-11-12"]]);
    expect(getApplication(db, id)?.status).toBe("interview");
  });

  it("refuses a removal that would leave the same status twice in a row, removing nothing", () => {
    const { id } = createApplication(db, acme);
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" });
    recordStatusChange(db, id, { status: "interview", changedOn: "2026-11-12" });
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-14" });

    expect(() => removeStatusChange(db, id, changeId(id, 2))).toThrow(StatusChangeRemovalError);
    expect(statuses(id)).toHaveLength(4);
  });

  it("fails for a change that is not the application's, or an unknown application", () => {
    const { id } = createApplication(db, acme);
    const other = createApplication(db, { ...acme, company: "Globex" }).id;
    recordStatusChange(db, other, { status: "screening", changedOn: "2026-11-10" });

    expect(() => removeStatusChange(db, id, changeId(other, 1))).toThrow(StatusChangeNotFoundError);
    expect(() => removeStatusChange(db, 99, 1)).toThrow(ApplicationNotFoundError);
    expect(statuses(other)).toHaveLength(2);
  });
});

describe("editing the date applied", () => {
  it("moves the first status with it, but not past a later status change", () => {
    const { id } = createApplication(db, acme);
    recordStatusChange(db, id, { status: "screening", changedOn: "2026-11-10" });

    updateApplication(db, id, { ...acme, appliedOn: "2026-11-05" });
    expect(listStatusHistory(db, id)[0]).toMatchObject({ status: "applied", changedOn: "2026-11-05" });

    expect(() => updateApplication(db, id, { ...acme, appliedOn: "2026-11-12" })).toThrow(ApplicationValidationError);
    expect(getApplication(db, id)?.appliedOn).toBe("2026-11-05");
  });
});

describe("notes", () => {
  it("are kept per application, trimmed, and survive editing its fields", () => {
    const { id } = createApplication(db, acme);
    const other = createApplication(db, { ...acme, company: "Globex" });

    setApplicationNotes(db, id, "  Hiring manager: Jane.\nAsked about RAG evals.  ");
    updateApplication(db, id, { ...acme, position: "Senior AI Engineer" });

    expect(getApplication(db, id)?.notes).toBe("Hiring manager: Jane.\nAsked about RAG evals.");
    expect(getApplication(db, other.id)?.notes).toBe("");
  });

  it("fail for an application that does not exist", () => {
    expect(() => setApplicationNotes(db, 99, "x")).toThrow(ApplicationNotFoundError);
  });
});

describe("follow-up dates", () => {
  it("can be set, moved and cleared", () => {
    const { id } = createApplication(db, acme);

    setFollowUp(db, id, "2026-12-07");
    expect(getApplication(db, id)?.followUpOn).toBe("2026-12-07");
    setFollowUp(db, id, null);
    expect(getApplication(db, id)?.followUpOn).toBeNull();
  });

  it("refuse an impossible date and an unknown application", () => {
    const { id } = createApplication(db, acme);

    expect(() => setFollowUp(db, id, "2026-12-32")).toThrow(FollowUpValidationError);
    expect(() => setFollowUp(db, 99, "2026-12-07")).toThrow(ApplicationNotFoundError);
  });
});

describe("the due for follow-up list", () => {
  it("leaves out archived applications", () => {
    const { id } = createApplication(db, acme);
    setFollowUp(db, id, "2026-11-20");
    setApplicationArchived(db, id, true);

    expect(listDueFollowUps(db, "2026-11-30")).toEqual([]);
  });

  it("shows overdue follow-ups oldest first, then today's, and nothing later, unset or closed", () => {
    const overdue = createApplication(db, { ...acme, company: "Overdue" }).id;
    const longOverdue = createApplication(db, { ...acme, company: "Long overdue" }).id;
    const today = createApplication(db, { ...acme, company: "Today" }).id;
    const tomorrow = createApplication(db, { ...acme, company: "Tomorrow" }).id;
    createApplication(db, { ...acme, company: "None set" });
    const rejected = createApplication(db, { ...acme, company: "Rejected" }).id;
    const ghosted = createApplication(db, { ...acme, company: "Ghosted" }).id;
    const offer = createApplication(db, { ...acme, company: "Offer" }).id;
    setFollowUp(db, overdue, "2026-11-28");
    setFollowUp(db, longOverdue, "2026-11-20");
    setFollowUp(db, today, "2026-11-30");
    setFollowUp(db, tomorrow, "2026-12-01");
    setFollowUp(db, rejected, "2026-11-25");
    setFollowUp(db, ghosted, "2026-11-25");
    setFollowUp(db, offer, "2026-11-29");
    recordStatusChange(db, rejected, { status: "rejected", changedOn: "2026-11-26" });
    recordStatusChange(db, ghosted, { status: "ghosted", changedOn: "2026-11-26" });
    recordStatusChange(db, offer, { status: "offer", changedOn: "2026-11-27" });

    const due = listDueFollowUps(db, "2026-11-30");

    expect(due.map((a) => [a.company, a.followUpOn, a.overdue])).toEqual([
      ["Long overdue", "2026-11-20", true],
      ["Overdue", "2026-11-28", true],
      ["Offer", "2026-11-29", true],
      ["Today", "2026-11-30", false],
    ]);
  });
});

describe("an application's follow-up state", () => {
  it("is overdue, due today, or nothing, and nothing once the application is closed", () => {
    const at = (followUpOn: string | null, status: "applied" | "offer" | "rejected" = "applied") =>
      followUpState({ followUpOn, status }, "2026-11-30");

    expect(at("2026-11-29")).toBe("overdue");
    expect(at("2026-11-30")).toBe("today");
    expect(at("2026-12-01")).toBeNull();
    expect(at(null)).toBeNull();
    expect(at("2026-11-29", "offer")).toBe("overdue");
    expect(at("2026-11-29", "rejected")).toBeNull();
  });
});
