import fs from "node:fs/promises";
import type { Db } from "@/db/client";
import { renderCvHtml } from "@/cv/render-html";
import { renderPdf } from "@/cv/render-pdf";
import { checkCv } from "@/ats/check";
import { pageLimitProblem, pagesLabel, type PageLimit } from "@/cv/page-limit";
import { getPageLimit } from "@/settings/page-limit";
import {
  createCvVersion,
  cvPdfFileName,
  CvValidationError,
  getCvVersion,
  listCvVersions,
  type CvVersion,
  type CvVersionSummary,
} from "@/cv/versions";
import type { CvInput } from "@/cv/schema";
import { CvVersionNotFoundError, cvVersionParent } from "@/cv/manage-versions";
import { createCvVersionFromMasterProfile, NoMasterProfileError, requireMasterProfile, setMasterProfile } from "@/cv/master-profile";
import {
  ApplicationNotFoundError,
  ApplicationValidationError,
  createApplication,
  getApplication,
  listApplications,
  NotADraftError,
  setApplicationArchived,
  submitApplication,
  todayIsoDate,
  type Application,
} from "@/applications/applications";
import {
  FollowUpValidationError,
  listDueFollowUps,
  listStatusHistory,
  recordStatusChange,
  removeStatusChange,
  setApplicationNotes,
  setFollowUp,
  StatusChangeNotFoundError,
  StatusChangeRemovalError,
  StatusChangeValidationError,
} from "@/applications/pipeline";
import type { ApplicationStatus } from "@/applications/status";
import {
  CoverLetterExistsError,
  CoverLetterValidationError,
  getCoverLetter,
  NoCvForCoverLetterError,
  printableCoverLetter,
  saveCoverLetter,
} from "@/cover-letters/cover-letters";
import { coverLetterPdfFileName } from "@/cover-letters/markup";
import { renderCoverLetterHtml } from "@/cover-letters/render";
import type { CoverLetterInput } from "@/cover-letters/schema";
import { exportBackup } from "@/db/backup";
import { AiAtsValidationError, getLatestAiAtsCheck, NoCvVersionToCheckError, saveAiAtsCheck } from "@/tailoring/ai-ats";
import type { AiAtsResultInput } from "@/tailoring/ai-ats-schema";
import {
  checkTailoredDraft,
  compareAts,
  getTailoringContext,
  NoJobDescriptionError,
  saveTailoredVersion,
} from "@/tailoring/tailoring";
import type { ParsedCvArgs } from "./cv-args";

/** What the CV CLI reads from and writes to; the entry script wires these to the real process. */
export type CvCliIo = {
  db: Db;
  readStdin: () => Promise<string>;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
};

/** The CV record shown in the help; a test checks it against the schema so the help cannot drift. */
export const CV_RECORD_EXAMPLE = `{
  "header": {
    "name": "Jane Doe", "title": "Full-Stack Engineer (AI / LLM Applications)",
    "email": "me@example.com", "phone": "+1 555 010 0199", "location": "Springfield, USA",
    "website": "example.com", "linkedin": "linkedin.com/in/me", "github": "github.com/me"
  },
  "sections": [
    { "kind": "summary", "text": "Full-stack engineer building RAG and agentic LLM applications." },
    { "kind": "experience", "entries": [
      { "organisation": "Acme", "location": "Remote", "title": "Software Engineer",
        "start": { "year": 2022, "month": 9 }, "end": "present",
        "bullets": ["Cut report generation from 2 days to 10 minutes with an LLM pipeline"] } ] },
    { "kind": "education", "entries": [
      { "organisation": "Some University", "location": "Springfield, USA", "title": "BSc Computer Engineering",
        "start": { "year": 2017 }, "end": { "year": 2022 }, "bullets": [] } ] },
    { "kind": "projects", "entries": [
      { "name": "RAG assistant", "url": "github.com/me/rag", "bullets": ["Answers questions over 10k documents"] } ] },
    { "kind": "skills", "groups": [
      { "label": "Languages", "items": ["Python", "TypeScript", "SQL"] } ] },
    { "kind": "list", "heading": "Certifications", "entries": [
      { "title": "AWS Certified Developer", "subtitle": "Amazon Web Services",
        "start": { "year": 2024, "month": 3 }, "bullets": [] } ] },
    { "kind": "languages", "entries": [
      { "language": "English", "proficiency": "Native" }, { "language": "Arabic" } ] }
  ]
}`;

/** The cover letter shown in the help; a test checks `cover-letter create` accepts it. */
export const COVER_LETTER_EXAMPLE = `{
  "recipient": { "name": "Jane Doe", "company": "Acme" },
  "greeting": "Dear Jane,",
  "paragraphs": [
    "I am applying for the AI Engineer role at Acme. ...",
    "At my last role I cut report generation from 2 days to 10 minutes. ..."
  ],
  "signOff": "Kind regards,"
}`;

export const CV_CLI_HELP = `Read and write CV versions in the job-hunt database.

Usage: yarn -s cv <command> [options]
  (-s keeps yarn's own banner out of stdout, so JSON output stays parseable)

A CV version is one complete CV record: a header plus sections (summary,
experience, education, projects, skills, list, languages), stored as a whole
and rendered to a Harvard-style PDF in section order. \`create\` takes that
record as JSON.

The master profile is the person's complete record in the same shape, with
no page limit: one per install, edited in place, never sent. Every tailored
CV version is cut down from it.

A CV version may run to at most the page limit: 1 or 2 pages, set in the app
under Settings (/settings). \`pdf\`, \`ats\` and \`tailor\` judge page counts
against it, and \`tailor show\` prints it as "pageLimit".

Commands:
  create --name <name> [--parent <id>] [--target-role <role>] [--file <file>]
  create --name <name> --from-profile [--target-role <role>]
      Store a new CV version from a full CV record on stdin (or in <file>).
      Existing versions are never changed. Prints the new version as JSON.
      --parent        the version this one was derived from
      --from-profile  copy the master profile instead of reading a record,
                      to cut it down; recorded as made from the master profile
      --target-role   the role this version is tailored for

  profile show [--out <file>]
      Print the master profile's record as JSON, in the same shape
      \`profile set\` takes.

  profile set [--file <file>]
      Store the master profile from a full CV record on stdin (or in
      <file>), replacing the one there is. Validated like a version.

  list [--json]
      List CV versions: id, name, target role, parent (a version id, or
      "Master profile"), created date.

  export <id> [--out <file>]
      Print the version's CV record as JSON, in the same shape \`create\` takes.

  pdf <id> [--out <file>]
      Render the version to a PDF (default "<name> - <version>.pdf" in the
      current directory) and report the page count; warns past the page
      limit.

  ats <id> [--job <file> | --job -]
      Check how the version's PDF reads to an applicant tracking system and
      print the result as JSON. The text is extracted back from the PDF and
      checked for: every section heading in order, the name first and each
      contact detail detectable, dates in one format ("Sep 2022 – Present"),
      and no text lost. With --job, also score keyword coverage (skills,
      tools, role terms) against a job description read from <file>, or from
      stdin with "-". Also fails when the PDF runs past the page limit.
      Exits 0 whenever the check ran: read "passed".
      Output: { passed, pageCount, pageLimit,
                problems (one line per failed check, page limit included),
                structure: { passed, sections, contact, dates, text,
                             problems (one line per failed check) },
                keywords: { score (0-100), matched, missing } or null,
                text (what the ATS reads from the PDF) }

  backup [--out <file>]
      Print every table in the database (CV versions, applications, their
      status history, cover letters, …) as JSON, or write it to <file>.
      The database is not in git: keep a backup somewhere safe.

  application create --company <name> --position <title> --channel <channel>
                     [--url <posting url>] [--date <YYYY-MM-DD>] [--cv <id>]
                     [--job <file> | --job -]
      Record a job application. --date defaults to today; --cv is the CV
      version sent, which is then fixed (edits go into a new version); --job
      reads the job description from <file>, or from stdin with "-".
      Prints the application as JSON.

  application show <id>
      Print one application as JSON, including its job description, the
      id and name of its CV version, its notes, follow-up date and status
      history.

  application list [--status <status>]
      Print every application as JSON, newest first, without job
      descriptions. --status shows only those at that status, or only
      drafts with --status draft. Archived applications are left out;
      --archived lists only them.

  application archive <id> [--undo]
      Archive an application, clearing it out of the list (it still counts
      in the stats and keeps its history), or bring it back with --undo.

  application submit <id> [--date <YYYY-MM-DD>]
      Mark a draft application (one made from a lead, "draft": true) as
      sent on --date (default today). Its CV version is fixed from then
      on, and it counts in the stats and moves through the pipeline.

  application status <id> <status> [--date <YYYY-MM-DD>] [--note <text>]
      Move an application through the pipeline: screening, interview,
      offer, rejected or ghosted (every application starts at applied).
      --date (default today) is the day it changed, on or after the date
      applied. The history is kept; \`application show\` prints it. The
      latest status by date is current. Use \`list --status\` to filter.

  application remove-status <id> <change-id>
      Remove a status change recorded by mistake; <change-id> is its "id"
      in the history \`application show\` prints. To correct a change,
      remove it and record the right one.

  application follow-up <id> (<YYYY-MM-DD> | --clear)
      Set the day to follow up on an application, or clear it.

  application notes <id> [--file <file>]
      Replace an application's notes with the text on stdin (or in <file>).

  application due [--date <YYYY-MM-DD>]
      Print the applications to follow up on by today (or --date): overdue
      first, each with "overdue": true, then today's. Rejected and ghosted
      applications are left out.

  cover-letter create <application id> [--file <file>] [--replace]
      Store the application's cover letter from JSON on stdin (or in
      <file>). Fails if it already has one, unless --replace is given.
      Prints the stored letter as JSON, as \`cover-letter export\` would.

  cover-letter export <application id> [--out <file>]
      Print the application's cover letter as JSON, in the same shape
      \`cover-letter create\` takes.

  cover-letter pdf <application id> [--out <file>]
      Render the cover letter to a PDF (default "<name> - Cover Letter -
      <company>.pdf" in the current directory) and report the page count;
      warns past one page.

  tailor show <application id> [--from <id>]
      Start tailoring a CV for an application: print its job description,
      the master profile (where every fact comes from), the comparison
      version and the latest AI ATS check, as
      { application: { id, company, position, postingUrl, jobDescription },
        masterProfile: <CV record>,
        compareWith: { id, name, targetRole, parentId, fromMasterProfile,
                       cv, createdAt } or null,
        aiAts, pageLimit (the most pages the tailored CV may run to) }.
      The comparison version is --from, else the application's
      CV version, else the newest version; null when there is none. Fails
      when there is no master profile.

  tailor check <application id> [--from <id>] [--file <file>]
      Run the rule-based ATS check on a draft CV record from stdin (or
      <file>) and on the comparison version, against the job description,
      without saving anything. Prints { before, after, gained, lost }:
      before and after are { versionId, passed, pageCount, pageLimit,
      problems, structure, keywords } (versionId is null for the draft), gained and lost the
      keywords the draft matches that the comparison version did not, and
      the reverse. With no comparison version it prints
      { before: null, after }.

  tailor save <application id> [--from <id>] [--name <name>]
              [--target-role <role>] [--file <file>]
      Store the tailored CV record from stdin (or <file>) as a new version,
      recorded as made from the master profile (--from only picks the
      comparison version), and link it to the application, in one step.
      --name defaults to "<company> - <position>", --target-role to the
      position. Notes on stderr when it replaces the application's CV
      version (which stays locked, unless the application is a draft:
      a draft locks only the version it uses when it is submitted). Prints { version, application, ats } where ats is the
      before/after report \`tailor check\` prints; warns past the page limit.

  tailor ai-ats <application id> [--version <id>] [--file <file>]
      Store Claude's AI ATS check of the application's CV version (or
      --version) from JSON on stdin (or <file>), apart from the rule-based
      keyword score:
        { "matched": [{ "requirement": "...", "evidence": "<CV text>" }],
          "missing": [{ "requirement": "...", "note": "..." }] }
      note is optional. Locks the version, so the check stays true of it.
      Prints the stored check.

  help
      Show this help. --help / -h works on any command.

Creating a version (pass the record inline with a heredoc):

yarn -s cv create --name "CV 4.1 - Acme" --parent 1 --target-role "AI Engineer" <<'EOF'
${CV_RECORD_EXAMPLE}
EOF
yarn -s cv pdf <new id>
yarn -s cv ats <new id> --job - <<'EOF'
<the job description>
EOF

The CV record:
  header     name, title, email (required); phone, location, website, linkedin,
             github (optional)
  sections   rendered in the order given; each has a "kind", an optional
             "heading" (defaults to Summary, Experience, ...) and:
    summary      text
    experience   entries: organisation, title (required); location, start,
    education      end, bullets (optional)
    projects     entries: name (required); url, bullets (optional)
    skills       groups: label, items (at least one)
    list         heading (required: "Certifications", "Awards", ...);
                 entries: title (required); subtitle, start, end, bullets
                 (optional). A single date is just start.
    languages    entries: language (required); proficiency (optional, e.g.
                 "Native", "Fluent", "B2")
  dates      { "year": 2024 } or { "year": 2024, "month": 9 }; "end" may also
             be "present"
  All text fields must be non-empty. To start from an existing version, run
  \`export <id>\` and edit its record.

Writing a cover letter for application <id> (read the job description
first with \`application show <id>\`):

yarn -s cv cover-letter create <id> <<'EOF'
${COVER_LETTER_EXAMPLE}
EOF
yarn -s cv cover-letter pdf <id>

Tailoring a CV for application <id> follows the project skill in
.claude/skills/tailor-cv/SKILL.md: \`tailor show <id>\`, find what the
master profile lacks and ask every question once, before drafting; write the
tailored record (truthful, within the page limit), iterate with
\`tailor check <id>\`,
then \`tailor save <id>\` and \`tailor ai-ats <id>\`.

The cover letter:
  recipient   company (required); name (optional: the person addressed)
  greeting    e.g. "Dear Hiring Manager,"
  paragraphs  the body as plain-text paragraphs, at least one
  signOff     e.g. "Kind regards,"; the sender's name is printed under it
  The header (name, title, contact details) is not part of the letter: it
  comes from the application's CV version (or the newest version, if it has
  none). The letter is dated the day applied.

CV records, cover letters and AI ATS checks are validated against the same schemas the app
uses. Invalid input is rejected with one line per problem,
"<field path>: <reason>" (e.g. "header.email: Invalid email address"), and
exit code 1; nothing is saved. Usage mistakes exit with code 2.
`;

/** A failure to report to the user as-is, with exit code 1. */
class CliError extends Error {}

/** The parent column: a version id, "Master profile", or "-". */
function parentLabel(version: CvVersionSummary): string {
  const parent = cvVersionParent(version, new Map());
  if (!parent) return "-";
  return parent.kind === "master-profile" ? parent.name : String(parent.id);
}

function formatTable(versions: CvVersionSummary[]): string {
  const rows = [
    ["ID", "NAME", "TARGET ROLE", "PARENT", "CREATED"],
    ...versions.map((v) => [
      String(v.id),
      v.name,
      v.targetRole ?? "-",
      parentLabel(v),
      v.createdAt.toISOString().slice(0, 16).replace("T", " "),
    ]),
  ];
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => row[col].length)));
  return rows.map((row) => row.map((cell, col) => cell.padEnd(widths[col])).join("  ").trimEnd()).join("\n") + "\n";
}

function requireVersion(db: Db, id: number): CvVersion {
  const version = getCvVersion(db, id);
  if (!version) throw new CliError(`No CV version with id ${id}. Run \`yarn cv list\` to see the versions.`);
  return version;
}

/** Read non-empty text from `file`, or from stdin when `file` is undefined; `whenEmpty` explains a blank input. */
async function readInput(file: string | undefined, io: CvCliIo, whenEmpty: (source: string) => string): Promise<string> {
  const source = file ?? "stdin";
  let text: string;
  try {
    text = file === undefined ? await io.readStdin() : await fs.readFile(file, "utf8");
  } catch (error) {
    throw new CliError(`Could not read ${source}: ${(error as Error).message}`);
  }
  if (!text.trim()) throw new CliError(whenEmpty(source));
  return text;
}

/** Read and parse JSON from `file` or stdin; `what` names the record ("CV", "cover letter") in errors. */
async function readJson(file: string | undefined, io: CvCliIo, what: string): Promise<unknown> {
  const text = await readInput(file, io, (source) => `No ${what} JSON on ${source}. Pipe the ${what} JSON in, or pass it with --file <path>.`);
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new CliError(`The ${what} on ${file ?? "stdin"} is not valid JSON: ${(error as Error).message}`);
  }
}

function requireApplication(db: Db, id: number): Application {
  const application = getApplication(db, id);
  if (!application) throw new CliError(`No application with id ${id}. Run \`yarn cv application list\` to see them.`);
  return application;
}

function noCoverLetter(applicationId: number): CliError {
  return new CliError(`Application ${applicationId} has no cover letter. Write one with \`yarn cv cover-letter create ${applicationId}\`.`);
}

function readJobDescription(job: { file: string } | "stdin", io: CvCliIo): Promise<string> {
  return readInput(job === "stdin" ? undefined : job.file, io, (source) =>
    `No job description on ${source}. Leave out --job to run only the structural check.`,
  );
}

async function writeOutput(file: string, data: string | Uint8Array): Promise<void> {
  try {
    await fs.writeFile(file, data);
  } catch (error) {
    throw new CliError(`Could not write ${file}: ${(error as Error).message}`);
  }
}

/** Print an application after a change to it, without its job description. */
function printApplicationSummary(io: CvCliIo, id: number): number {
  io.stdout(json(summarise(requireApplication(io.db, id))));
  return 0;
}

/** An application without its job description, to keep lists short. */
function summarise<T extends Application>({ jobDescription, ...summary }: T): Omit<T, "jobDescription"> {
  void jobDescription;
  return summary;
}

/** A version without its CV, as `create` and `tailor save` print it. */
function summariseVersion({ id, name, targetRole, parentId, fromMasterProfile, createdAt }: CvVersion) {
  return { id, name, targetRole, parentId, fromMasterProfile, createdAt };
}

function json(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

/** Warn on stderr when a CV runs past the user's page limit. */
function warnPastPageLimit(io: CvCliIo, pageCount: number, pageLimit: PageLimit): void {
  const problem = pageLimitProblem(pageCount, pageLimit);
  if (problem) io.stderr(`Warning: ${problem}\n`);
}

async function run(command: ParsedCvArgs, io: CvCliIo): Promise<number> {
  switch (command.kind) {
    case "list": {
      const versions = listCvVersions(io.db);
      io.stdout(command.json ? json(versions) : formatTable(versions));
      return 0;
    }
    case "backup": {
      const backup = json(exportBackup(io.db));
      if (command.out === undefined) {
        io.stdout(backup);
      } else {
        await writeOutput(command.out, backup);
        io.stderr(`Wrote a backup of every table to ${command.out}\n`);
      }
      return 0;
    }
    case "export": {
      const { cv } = requireVersion(io.db, command.id);
      if (command.out === undefined) {
        io.stdout(json(cv));
      } else {
        await writeOutput(command.out, json(cv));
        io.stderr(`Wrote CV version ${command.id} to ${command.out}\n`);
      }
      return 0;
    }
    case "create": {
      let version: CvVersion;
      if (command.fromProfile) {
        version = createCvVersionFromMasterProfile(io.db, { name: command.name, targetRole: command.targetRole });
      } else {
        const cv = await readJson(command.file, io, "CV");
        if (command.parentId !== undefined) requireVersion(io.db, command.parentId);
        version = createCvVersion(io.db, {
          name: command.name,
          cv: cv as CvInput, // unchecked JSON: createCvVersion validates it
          targetRole: command.targetRole,
          parentId: command.parentId,
        });
      }
      io.stdout(json(summariseVersion(version)));
      return 0;
    }
    case "profile-show": {
      const profile = json(requireMasterProfile(io.db));
      if (command.out === undefined) {
        io.stdout(profile);
      } else {
        await writeOutput(command.out, profile);
        io.stderr(`Wrote the master profile to ${command.out}\n`);
      }
      return 0;
    }
    case "profile-set": {
      const cv = await readJson(command.file, io, "master profile");
      setMasterProfile(io.db, cv as CvInput); // unchecked JSON: setMasterProfile validates it
      io.stderr("Saved the master profile.\n");
      return 0;
    }
    case "pdf": {
      const version = requireVersion(io.db, command.id);
      const out = command.out ?? cvPdfFileName(version);
      const { pdf, pageCount } = await renderPdf(renderCvHtml(version.cv));
      await writeOutput(out, pdf);
      io.stdout(`Wrote ${out} (${pagesLabel(pageCount)})\n`);
      warnPastPageLimit(io, pageCount, getPageLimit(io.db));
      return 0;
    }
    case "ats": {
      const { cv } = requireVersion(io.db, command.id);
      const jobDescription = command.job === undefined ? undefined : await readJobDescription(command.job, io);
      io.stdout(json(await checkCv(cv, getPageLimit(io.db), jobDescription)));
      return 0;
    }
    case "application-create": {
      const jobDescription =
        command.job === undefined
          ? ""
          : await readInput(command.job === "stdin" ? undefined : command.job.file, io, (source) =>
              `No job description on ${source}. Leave out --job to record the application without one.`,
            );
      const { id } = createApplication(io.db, {
        ...command.application,
        appliedOn: command.application.appliedOn ?? todayIsoDate(),
        jobDescription,
      });
      io.stdout(json(getApplication(io.db, id)));
      return 0;
    }
    case "application-show": {
      const application = requireApplication(io.db, command.id);
      io.stdout(json({ ...application, history: listStatusHistory(io.db, command.id) }));
      return 0;
    }
    case "application-list": {
      io.stdout(json(listApplications(io.db, { status: command.status, draft: command.draft, archived: command.archived }).map(summarise)));
      return 0;
    }
    case "application-archive": {
      setApplicationArchived(io.db, command.id, command.archived);
      return printApplicationSummary(io, command.id);
    }
    case "application-submit": {
      submitApplication(io.db, command.id, command.appliedOn ?? todayIsoDate());
      return printApplicationSummary(io, command.id);
    }
    case "application-status": {
      recordStatusChange(io.db, command.id, {
        status: command.status as ApplicationStatus, // unchecked: recordStatusChange validates it
        changedOn: command.changedOn ?? todayIsoDate(),
        note: command.note,
      });
      return printApplicationSummary(io, command.id);
    }
    case "application-remove-status": {
      removeStatusChange(io.db, command.id, command.changeId);
      return printApplicationSummary(io, command.id);
    }
    case "application-follow-up": {
      setFollowUp(io.db, command.id, command.followUpOn);
      return printApplicationSummary(io, command.id);
    }
    case "application-notes": {
      requireApplication(io.db, command.id); // before reading stdin, so an unknown id fails fast
      const notes = await readInput(command.file, io, (source) => `No notes on ${source}. Pipe the notes in, or pass them with --file <path>.`);
      setApplicationNotes(io.db, command.id, notes);
      return printApplicationSummary(io, command.id);
    }
    case "application-due": {
      io.stdout(json(listDueFollowUps(io.db, command.today ?? todayIsoDate()).map(summarise)));
      return 0;
    }
    case "cover-letter-create": {
      const letter = await readJson(command.file, io, "cover letter");
      // unchecked JSON: saveCoverLetter validates it
      const saved = saveCoverLetter(io.db, command.applicationId, letter as CoverLetterInput, { replace: command.replace });
      io.stdout(json(saved.letter));
      return 0;
    }
    case "cover-letter-export": {
      requireApplication(io.db, command.applicationId);
      const record = getCoverLetter(io.db, command.applicationId);
      if (!record) throw noCoverLetter(command.applicationId);
      if (command.out === undefined) {
        io.stdout(json(record.letter));
      } else {
        await writeOutput(command.out, json(record.letter));
        io.stderr(`Wrote the cover letter of application ${command.applicationId} to ${command.out}\n`);
      }
      return 0;
    }
    case "cover-letter-pdf": {
      const application = requireApplication(io.db, command.applicationId);
      const printable = printableCoverLetter(io.db, command.applicationId);
      if (!printable) throw noCoverLetter(command.applicationId);
      const out = command.out ?? coverLetterPdfFileName(printable.sender, application.company);
      const { pdf, pageCount } = await renderPdf(renderCoverLetterHtml(printable));
      await writeOutput(out, pdf);
      io.stdout(`Wrote ${out} (${pageCount} ${pageCount === 1 ? "page" : "pages"})\n`);
      if (pageCount > 1) io.stderr(`Warning: the cover letter runs to ${pageCount} pages; aim for one.\n`);
      return 0;
    }
    case "tailor-show": {
      const { application, masterProfile, compareWith, pageLimit } = getTailoringContext(io.db, command.applicationId, command.fromId);
      const { id, company, position, postingUrl, jobDescription } = application;
      const aiAts = getLatestAiAtsCheck(io.db, id) ?? null;
      io.stdout(json({ application: { id, company, position, postingUrl, jobDescription }, masterProfile, compareWith, aiAts, pageLimit }));
      return 0;
    }
    case "tailor-check": {
      const context = getTailoringContext(io.db, command.applicationId, command.fromId);
      const draft = await readJson(command.file, io, "CV");
      const ats = await checkTailoredDraft(context, draft as CvInput); // unchecked JSON: checkTailoredDraft validates it
      io.stdout(json(ats));
      warnPastPageLimit(io, ats.after.pageCount, context.pageLimit);
      return 0;
    }
    case "tailor-save": {
      const context = getTailoringContext(io.db, command.applicationId, command.fromId);
      const cv = await readJson(command.file, io, "CV");
      // unchecked JSON: saveTailoredVersion validates it
      const version = saveTailoredVersion(io.db, context, { cv: cv as CvInput, name: command.name, targetRole: command.targetRole });
      const ats = await compareAts(context, { cv: version.cv, versionId: version.id });
      const { company, position } = context.application;
      io.stdout(json({ version: summariseVersion(version), application: { id: command.applicationId, company, position }, ats }));
      const replaced = context.application.cvVersion;
      if (replaced) {
        const locked = context.application.draft ? "" : ` Version ${replaced.id} stays locked.`;
        io.stderr(`Note: application ${command.applicationId} used CV version ${replaced.id} (${replaced.name}); it now uses ${version.id}.${locked}\n`);
      }
      warnPastPageLimit(io, ats.after.pageCount, context.pageLimit);
      return 0;
    }
    case "tailor-ai-ats": {
      requireApplication(io.db, command.applicationId); // before reading stdin, so an unknown id fails fast
      const check = await readJson(command.file, io, "AI ATS check");
      // unchecked JSON: saveAiAtsCheck validates it
      io.stdout(json(saveAiAtsCheck(io.db, command.applicationId, check as AiAtsResultInput, command.versionId)));
      return 0;
    }
    case "help":
      io.stdout(CV_CLI_HELP);
      return 0;
    case "usage-error":
      io.stderr(`${command.message}\nRun \`yarn cv --help\` for usage.\n`);
      return 2;
  }
}

/** Run a parsed CV CLI command. Resolves to the process exit code; failures are explained on stderr. */
export async function runCvCommand(command: ParsedCvArgs, io: CvCliIo): Promise<number> {
  try {
    return await run(command, io);
  } catch (error) {
    if (
      error instanceof CvValidationError ||
      error instanceof ApplicationValidationError ||
      error instanceof StatusChangeValidationError ||
      error instanceof FollowUpValidationError ||
      error instanceof CoverLetterValidationError ||
      error instanceof AiAtsValidationError
    ) {
      io.stderr(`${error.message}\nNothing was saved. Fix these fields and run the command again.\n`);
      return 1;
    }
    if (error instanceof ApplicationNotFoundError) {
      io.stderr(`${error.message}. Run \`yarn cv application list\` to see them.\n`);
      return 1;
    }
    if (
      error instanceof CliError ||
      error instanceof CvVersionNotFoundError ||
      error instanceof NoCvForCoverLetterError ||
      error instanceof StatusChangeNotFoundError ||
      error instanceof StatusChangeRemovalError ||
      error instanceof NotADraftError
    ) {
      io.stderr(`${error.message}\n`);
      return 1;
    }
    if (error instanceof NoMasterProfileError) {
      io.stderr(`${error.message}. Fill it in at /profile in the app, or store it with \`yarn cv profile set\`.\n`);
      return 1;
    }
    if (error instanceof NoCvVersionToCheckError) {
      io.stderr(`${error.message}. Pass --version <id> to say which CV version the check is of.\n`);
      return 1;
    }
    if (error instanceof NoJobDescriptionError) {
      io.stderr(`${error.message}. Paste it into the application at /applications/${error.applicationId}/edit in the app, then run this again.\n`);
      return 1;
    }
    if (error instanceof CoverLetterExistsError) {
      io.stderr(`${error.message}. Pass --replace to overwrite it, or run \`yarn cv cover-letter export ${error.applicationId}\` to read it first.\n`);
      return 1;
    }
    throw error;
  }
}
