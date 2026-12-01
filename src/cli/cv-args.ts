import { parseArgs } from "node:util";
import { z } from "zod";
import type { ApplicationInput } from "@/applications/applications";
import { APPLICATION_STATUSES, isApplicationStatus, type ApplicationStatus } from "@/applications/status";

/** A parsed `yarn cv` invocation. */
export type CvCommand =
  | { kind: "help" }
  | { kind: "backup"; out?: string }
  | { kind: "list"; json: boolean }
  | { kind: "export"; id: number; out?: string }
  | { kind: "pdf"; id: number; out?: string }
  /** `job` is where to read a job description to score keywords against; absent means structure only. */
  | { kind: "ats"; id: number; job?: { file: string } | "stdin" }
  /** `file` absent means the CV JSON comes from stdin; `fromProfile` copies the master profile instead (no file, no parent). */
  | { kind: "create"; name: string; file?: string; parentId?: number; fromProfile?: true; targetRole?: string }
  | { kind: "profile-show"; out?: string }
  /** `file` absent means the master profile's JSON comes from stdin. */
  | { kind: "profile-set"; file?: string }
  /** `job` is where to read the job description; absent means none. A missing date means today. */
  | {
      kind: "application-create";
      application: Omit<ApplicationInput, "jobDescription" | "appliedOn"> & { appliedOn?: string };
      job?: { file: string } | "stdin";
    }
  | { kind: "application-show"; id: number }
  /** `draft` lists drafts only; a status lists submitted applications at it. */
  | { kind: "application-list"; status?: ApplicationStatus; draft?: true; archived?: true }
  /** `archived` false brings an archived application back. */
  | { kind: "application-archive"; id: number; archived: boolean }
  /** A missing date means today. */
  | { kind: "application-submit"; id: number; appliedOn?: string }
  /** A missing date means today. */
  | { kind: "application-status"; id: number; status: string; changedOn?: string; note?: string }
  | { kind: "application-remove-status"; id: number; changeId: number }
  /** null clears the follow-up date. */
  | { kind: "application-follow-up"; id: number; followUpOn: string | null }
  /** `file` absent means the notes come from stdin. */
  | { kind: "application-notes"; id: number; file?: string }
  /** A missing `today` means today. */
  | { kind: "application-due"; today?: string }
  /** `file` absent means the cover letter JSON comes from stdin; `replace` overwrites a letter the application has. */
  | { kind: "cover-letter-create"; applicationId: number; file?: string; replace: boolean }
  | { kind: "cover-letter-export"; applicationId: number; out?: string }
  | { kind: "cover-letter-pdf"; applicationId: number; out?: string }
  /** `fromId` picks the comparison version; absent means the application's CV version, or the newest. */
  | { kind: "tailor-show"; applicationId: number; fromId?: number }
  /** `file` absent means the draft CV JSON comes from stdin. */
  | { kind: "tailor-check"; applicationId: number; fromId?: number; file?: string }
  /** `file` absent means the tailored CV JSON comes from stdin. */
  | { kind: "tailor-save"; applicationId: number; fromId?: number; file?: string; name?: string; targetRole?: string }
  /** `versionId` absent means the application's CV version; `file` absent means the check's JSON comes from stdin. */
  | { kind: "tailor-ai-ats"; applicationId: number; versionId?: number; file?: string };

export type ParsedCvArgs = CvCommand | { kind: "usage-error"; message: string };

class UsageError extends Error {}

/** Parse a whole-number id; `kind` names what it identifies and `listCommand` how to see the ids. */
function wholeId(value: string | undefined, label: string, kind: string, listCommand: string): number {
  if (value === undefined) throw new UsageError(`${label} needs ${kind} id, e.g. 1 (see \`${listCommand}\`).`);
  if (!/^\d+$/.test(value)) {
    throw new UsageError(`"${value}" is not ${kind} id; ids are whole numbers (see \`${listCommand}\`).`);
  }
  return Number(value);
}

function versionId(value: string | undefined, label: string): number {
  return wholeId(value, label, "a CV version", "yarn cv list");
}

function applicationId(value: string | undefined, subcommand: string): number {
  return wholeId(value, `\`application ${subcommand}\``, "an application", "yarn cv application list");
}

const APPLICATION_SUBCOMMANDS = "create, show, list, submit, archive, status, remove-status, follow-up, notes or due";

function parseApplicationCommand(subcommand: string | undefined, args: string[]): CvCommand {
  switch (subcommand) {
    case "create": {
      const { values } = parseArgs({
        args,
        options: {
          company: { type: "string" },
          position: { type: "string" },
          channel: { type: "string" },
          url: { type: "string" },
          date: { type: "string" },
          cv: { type: "string" },
          job: { type: "string", short: "j" },
        },
      });
      const missing = (["company", "position", "channel"] as const).filter((flag) => values[flag] === undefined);
      if (missing.length > 0) {
        throw new UsageError(`\`application create\` needs ${missing.map((flag) => `--${flag}`).join(", ")}.`);
      }
      return {
        kind: "application-create",
        application: {
          company: values.company!,
          position: values.position!,
          channel: values.channel!,
          ...(values.url !== undefined && { postingUrl: values.url }),
          ...(values.date !== undefined && { appliedOn: values.date }),
          ...(values.cv !== undefined && { cvVersionId: versionId(values.cv, "--cv") }),
        },
        ...(values.job !== undefined && { job: values.job === "-" ? ("stdin" as const) : { file: values.job } }),
      };
    }
    case "show": {
      const { positionals } = parseArgs({ args, allowPositionals: true, options: {} });
      if (positionals.length > 1) throw new UsageError("`application show` takes one application id.");
      return { kind: "application-show", id: applicationId(positionals[0], "show") };
    }
    case "list": {
      const { values } = parseArgs({ args, options: { status: { type: "string" }, archived: { type: "boolean", default: false } } });
      const { status } = values;
      const archived = values.archived ? { archived: true as const } : {};
      if (status === undefined) return { kind: "application-list", ...archived };
      if (status === "draft") return { kind: "application-list", draft: true, ...archived };
      if (!isApplicationStatus(status)) {
        throw new UsageError(`Unknown status "${status}"; use draft or one of ${APPLICATION_STATUSES.join(", ")}.`);
      }
      return { kind: "application-list", status, ...archived };
    }
    case "archive": {
      const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { undo: { type: "boolean", default: false } } });
      if (positionals.length > 1) throw new UsageError("`application archive` takes one application id.");
      return { kind: "application-archive", id: applicationId(positionals[0], "archive"), archived: !values.undo };
    }
    case "submit": {
      const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { date: { type: "string" } } });
      if (positionals.length > 1) throw new UsageError("`application submit` takes one application id.");
      const id = applicationId(positionals[0], "submit");
      return { kind: "application-submit", id, ...(values.date !== undefined && { appliedOn: values.date }) };
    }
    case "status": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { date: { type: "string" }, note: { type: "string" } },
      });
      const id = applicationId(positionals[0], "status");
      if (positionals.length !== 2) {
        throw new UsageError("`application status` takes an application id and the new status, e.g. `application status 4 interview`.");
      }
      return {
        kind: "application-status",
        id,
        status: positionals[1],
        ...(values.date !== undefined && { changedOn: values.date }),
        ...(values.note !== undefined && { note: values.note }),
      };
    }
    case "remove-status": {
      const { positionals } = parseArgs({ args, allowPositionals: true });
      const label = "`application remove-status`";
      if (positionals.length > 2) throw new UsageError(`${label} takes an application id and a status change id.`);
      const id = applicationId(positionals[0], "remove-status");
      const changeId = wholeId(positionals[1], label, "a status change", `yarn cv application show ${id}`);
      return { kind: "application-remove-status", id, changeId };
    }
    case "follow-up": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { clear: { type: "boolean", default: false } },
      });
      const id = applicationId(positionals[0], "follow-up");
      const date = positionals[1];
      if (positionals.length > 2 || (date === undefined) === !values.clear) {
        throw new UsageError("`application follow-up` takes an application id and either a date (YYYY-MM-DD) or --clear.");
      }
      return { kind: "application-follow-up", id, followUpOn: values.clear ? null : date };
    }
    case "notes": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { file: { type: "string", short: "f" } },
      });
      if (positionals.length > 1) throw new UsageError("`application notes` takes one application id; pass the notes on stdin or with --file.");
      const id = applicationId(positionals[0], "notes");
      return { kind: "application-notes", id, ...(values.file !== undefined && values.file !== "-" && { file: values.file }) };
    }
    case "due": {
      const { values } = parseArgs({ args, options: { date: { type: "string" } } });
      if (values.date === undefined) return { kind: "application-due" };
      if (!z.iso.date().safeParse(values.date).success) throw new UsageError(`"${values.date}" is not a date; use YYYY-MM-DD.`);
      return { kind: "application-due", today: values.date };
    }
    case undefined:
      throw new UsageError(`\`application\` needs a subcommand: ${APPLICATION_SUBCOMMANDS}.`);
    default:
      throw new UsageError(`Unknown application command "${subcommand}"; use ${APPLICATION_SUBCOMMANDS}.`);
  }
}

function parseCoverLetterCommand(subcommand: string | undefined, args: string[]): CvCommand {
  switch (subcommand) {
    case "create":
    case "export":
    case "pdf": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options:
          subcommand === "create"
            ? { file: { type: "string", short: "f" }, replace: { type: "boolean", default: false } }
            : { out: { type: "string", short: "o" } },
      });
      const label = `\`cover-letter ${subcommand}\``;
      if (positionals.length > 1) throw new UsageError(`${label} takes one application id.`);
      const id = wholeId(positionals[0], label, "an application", "yarn cv application list");
      if (subcommand === "create") {
        const file = values.file as string | undefined;
        return {
          kind: "cover-letter-create",
          applicationId: id,
          ...(file !== undefined && file !== "-" && { file }),
          replace: values.replace as boolean,
        };
      }
      const out = values.out as string | undefined;
      return { kind: `cover-letter-${subcommand}`, applicationId: id, ...(out !== undefined && { out }) };
    }
    case undefined:
      throw new UsageError("`cover-letter` needs a subcommand: create, export or pdf.");
    default:
      throw new UsageError(`Unknown cover-letter command "${subcommand}"; use create, export or pdf.`);
  }
}

function parseProfileCommand(subcommand: string | undefined, args: string[]): CvCommand {
  switch (subcommand) {
    case "show": {
      const { values } = parseArgs({ args, options: { out: { type: "string", short: "o" } } });
      return { kind: "profile-show", ...(values.out !== undefined && { out: values.out }) };
    }
    case "set": {
      const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { file: { type: "string", short: "f" } } });
      if (positionals.some((p) => p !== "-")) throw new UsageError("`profile set` takes the profile on stdin or with --file.");
      return { kind: "profile-set", ...(values.file !== undefined && values.file !== "-" && { file: values.file }) };
    }
    case undefined:
      throw new UsageError("`profile` needs a subcommand: show or set.");
    default:
      throw new UsageError(`Unknown profile command "${subcommand}"; use show or set.`);
  }
}

const TAILOR_SUBCOMMANDS = "show, check, save or ai-ats";

function parseTailorCommand(subcommand: string | undefined, args: string[]): CvCommand {
  if (subcommand === undefined) throw new UsageError(`\`tailor\` needs a subcommand: ${TAILOR_SUBCOMMANDS}.`);
  if (!["show", "check", "save", "ai-ats"].includes(subcommand)) {
    throw new UsageError(`Unknown tailor command "${subcommand}"; use ${TAILOR_SUBCOMMANDS}.`);
  }
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      ...(subcommand === "ai-ats" ? { version: { type: "string" } } : { from: { type: "string" } }),
      ...(subcommand !== "show" && { file: { type: "string", short: "f" } }),
      ...(subcommand === "save" && { name: { type: "string" }, "target-role": { type: "string" } }),
    },
  });
  const label = `\`tailor ${subcommand}\``;
  // A lone "-" means "read the JSON from stdin", the default, so it is not an id; `show` reads no JSON.
  const [id, ...rest] = positionals.filter((p) => subcommand === "show" || p !== "-");
  if (rest.length > 0) throw new UsageError(`${label} takes one application id; pass the JSON on stdin or with --file.`);
  const applicationId = wholeId(id, label, "an application", "yarn cv application list");
  const option = (name: string) => values[name as keyof typeof values] as string | undefined;
  const from = option("from");
  const version = option("version");
  const file = option("file");
  const common = {
    applicationId,
    ...(from !== undefined && { fromId: versionId(from, "--from") }),
    ...(file !== undefined && file !== "-" && { file }),
  };
  switch (subcommand) {
    case "show":
      return { kind: "tailor-show", ...common };
    case "check":
      return { kind: "tailor-check", ...common };
    case "save": {
      const name = option("name");
      const targetRole = option("target-role");
      if (name !== undefined && !name.trim()) throw new UsageError("--name cannot be blank; leave it out for \"<company> - <position>\".");
      if (targetRole !== undefined && !targetRole.trim()) throw new UsageError("--target-role cannot be blank; leave it out for the position.");
      return {
        kind: "tailor-save",
        ...common,
        ...(name !== undefined && { name: name.trim() }),
        ...(targetRole !== undefined && { targetRole: targetRole.trim() }),
      };
    }
    default:
      return {
        kind: "tailor-ai-ats",
        applicationId,
        ...(version !== undefined && { versionId: versionId(version, "--version") }),
        ...(file !== undefined && file !== "-" && { file }),
      };
  }
}

function parseCommand(command: string | undefined, args: string[]): CvCommand {
  switch (command) {
    case undefined:
    case "help":
      return { kind: "help" };
    case "list": {
      const { values } = parseArgs({ args, options: { json: { type: "boolean", default: false } } });
      return { kind: "list", json: values.json };
    }
    case "export":
    case "pdf": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { out: { type: "string", short: "o" } },
      });
      if (positionals.length > 1) throw new UsageError(`\`${command}\` takes one CV version id.`);
      const id = versionId(positionals[0], `\`${command}\``);
      return { kind: command, id, ...(values.out !== undefined && { out: values.out }) };
    }
    case "ats": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: { job: { type: "string", short: "j" } },
      });
      if (positionals.length > 1) throw new UsageError("`ats` takes one CV version id; pass the job description with --job.");
      const id = versionId(positionals[0], "`ats`");
      if (values.job === undefined) return { kind: "ats", id };
      return { kind: "ats", id, job: values.job === "-" ? "stdin" : { file: values.job } };
    }
    case "create": {
      const { values, positionals } = parseArgs({
        args,
        allowPositionals: true,
        options: {
          name: { type: "string" },
          file: { type: "string", short: "f" },
          parent: { type: "string" },
          "from-profile": { type: "boolean", default: false },
          "target-role": { type: "string" },
        },
      });
      const fromProfile = values["from-profile"];
      if (fromProfile && (values.parent !== undefined || values.file !== undefined || positionals.length > 0)) {
        throw new UsageError("`create --from-profile` copies the master profile: it takes no --parent, --file or stdin.");
      }
      if (positionals.some((p) => p !== "-")) {
        throw new UsageError(`Unexpected argument "${positionals.find((p) => p !== "-")}"; pass the CV with --file or stdin.`);
      }
      const name = values.name?.trim();
      if (!name) throw new UsageError("`create` needs --name, e.g. --name \"CV 4.1 - Acme\".");
      const targetRole = values["target-role"]?.trim();
      return {
        kind: "create",
        name,
        ...(values.file !== undefined && values.file !== "-" && { file: values.file }),
        ...(values.parent !== undefined && { parentId: versionId(values.parent, "--parent") }),
        ...(fromProfile && { fromProfile: true as const }),
        ...(targetRole && { targetRole }),
      };
    }
    case "profile":
      return parseProfileCommand(args[0], args.slice(1));
    case "backup": {
      const { values } = parseArgs({ args, options: { out: { type: "string", short: "o" } } });
      return { kind: "backup", ...(values.out !== undefined && { out: values.out }) };
    }
    case "application":
      return parseApplicationCommand(args[0], args.slice(1));
    case "cover-letter":
      return parseCoverLetterCommand(args[0], args.slice(1));
    case "tailor":
      return parseTailorCommand(args[0], args.slice(1));
    default:
      throw new UsageError(`Unknown command "${command}".`);
  }
}

/** Turn command-line arguments (after `yarn cv`) into a command, or a usage error explaining what is wrong. */
export function parseCvArgs(argv: string[]): ParsedCvArgs {
  const [command, ...args] = argv;
  if (argv.includes("--help") || argv.includes("-h")) return { kind: "help" };
  try {
    return parseCommand(command, args);
  } catch (error) {
    const isParseArgsError =
      error instanceof Error && "code" in error && String(error.code).startsWith("ERR_PARSE_ARGS");
    if (error instanceof UsageError || isParseArgsError) return { kind: "usage-error", message: error.message };
    throw error;
  }
}
