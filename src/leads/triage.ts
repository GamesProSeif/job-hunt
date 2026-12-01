import { eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { leads } from "@/db/schema";
import { createApplication, getApplication, type Application } from "@/applications/applications";
import { getSearchPreferences } from "./preferences";

/** There is no lead with this id. */
export class LeadNotFoundError extends Error {
  constructor(readonly id: number) {
    super(`No lead with id ${id}`);
    this.name = "LeadNotFoundError";
  }
}

/**
 * Dismiss a lead: it is hidden from the leads page, stays hidden when a later search finds it again, and later
 * searches are asked not to return it. Throws `LeadNotFoundError` for an unknown lead.
 */
export function dismissLead(db: Db, id: number): void {
  const now = new Date();
  const dismissed = db
    .update(leads)
    .set({ dismissedAt: now, updatedAt: now })
    .where(eq(leads.id, id))
    .returning({ id: leads.id })
    .get();
  if (!dismissed) throw new LeadNotFoundError(id);
}

/** Reads the job description from a posting's URL; null (or a throw) when it cannot. */
export type JobDescriptionFetcher = (postingUrl: string) => Promise<string | null>;

export type ConvertLeadOptions = {
  fetchJobDescription: JobDescriptionFetcher;
  /** ISO date: the day drafted, which stands as the date applied until the draft is submitted. */
  today: string;
};

/**
 * The draft application made from a lead. `created` is false when the lead had already been converted (its existing
 * application is returned, nothing is fetched); `jobDescriptionFetched` says whether the posting could be read.
 */
export type ConvertedLead = { application: Application; created: boolean; jobDescriptionFetched: boolean };

function requireLead(db: Db, id: number) {
  const lead = db.select().from(leads).where(eq(leads.id, id)).get();
  if (!lead) throw new LeadNotFoundError(id);
  return lead;
}

function existingApplication(db: Db, leadId: number): Application | undefined {
  const { applicationId } = requireLead(db, leadId);
  return applicationId === null ? undefined : getApplication(db, applicationId);
}

async function fetchQuietly(fetchJobDescription: JobDescriptionFetcher, url: string): Promise<string> {
  try {
    return (await fetchJobDescription(url))?.trim() ?? "";
  } catch (error) {
    console.error(`Could not read the job description at ${url}:`, error);
    return "";
  }
}

/**
 * Turn a lead into a draft application, ready for the tailoring workflow: company, position, posting URL and channel
 * (the lead's source) come from the lead, the job description from its posting where it can be read (else it is left
 * blank), and the CV version is the leads search's base version (unlocked until the draft is submitted). A lead
 * already converted gives back its application. Throws `LeadNotFoundError` for an unknown lead.
 */
export async function convertLead(db: Db, leadId: number, { fetchJobDescription, today }: ConvertLeadOptions): Promise<ConvertedLead> {
  const lead = requireLead(db, leadId);
  const existing = lead.applicationId === null ? undefined : getApplication(db, lead.applicationId);
  if (existing) return { application: existing, created: false, jobDescriptionFetched: false };

  const jobDescription = await fetchQuietly(fetchJobDescription, lead.postingUrl);

  return db.transaction((tx) => {
    // Converted while the posting was being fetched: keep the first draft.
    const raced = existingApplication(tx, leadId);
    if (raced) return { application: raced, created: false, jobDescriptionFetched: false };
    const { id } = createApplication(
      tx,
      {
        company: lead.company,
        position: lead.role,
        postingUrl: lead.postingUrl,
        channel: lead.source,
        appliedOn: today,
        jobDescription,
        cvVersionId: getSearchPreferences(tx).baseCvVersionId,
      },
      { draft: true },
    );
    tx.update(leads).set({ applicationId: id, updatedAt: new Date() }).where(eq(leads.id, leadId)).run();
    return { application: getApplication(tx, id)!, created: true, jobDescriptionFetched: jobDescription !== "" };
  });
}
