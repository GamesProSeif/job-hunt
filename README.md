# Job Hunt

A local-first app for tailored CVs and tracked job applications.

## Run it

```sh
yarn install     # also downloads Playwright's Chromium, the development browser for PDFs and postings
yarn dev         # creates/migrates the database (empty on first run), starts http://localhost:3000
```

The **master profile** (`/profile`) is your complete record: every role, project, bullet and skill, with no page limit. It is a store of your data, not a CV: edited in place with the CV editor fields, never sent, and with no preview, PDF or ATS check. **New CV version from profile** copies it into a new CV version for you to cut down; the CV versions page shows such versions' parent as "Master profile". Besides summary, experience, education, projects and skills, a CV can have **list** sections (a heading of your choice over titled entries with an optional subtitle, date and bullets: certifications, awards, volunteering, ...) and a **languages** section.

Open a CV version to preview it in the Harvard style; **Export PDF** downloads it and reports the page count, warning when it runs past the page limit (1 or 2 pages, set under **Settings**). The PDF is also served directly at `/cv/<id>/pdf` (page count in the `X-Page-Count` header).

Below the preview, the **structure checks** read the text back out of the version's PDF the way an applicant tracking system would and check that every section heading comes out in order, the name and contact details are detectable, dates use one format, and no text is lost, plus the page count against the page limit. They do not look at any job. The same checks are served at `POST /cv/<id>/ats`. How well a CV covers a job's requirements is the **AI ATS check**, run from the application's page (below).

## Applications

**Applications** (`/applications`) lists every job applied for in a table sortable by company, position, channel and date, filterable by company, channel, pipeline status and a date range. Record an application with its company, position, posting URL, channel, date applied, job description and the CV version sent; its page links to that version's preview and PDF. **Archive** on an application's page clears it out of the list (and out of the follow-ups due); it still counts in the stats, since it was sent, and keeps its history. **View archived** lists the archived ones, which can be unarchived from their page (`yarn -s cv application archive <id> [--undo]` from the CLI).

Linking a CV version to an application locks it for good, even if the application later links another version, because it is the CV that was sent: duplicate it to make changes. The lock is kept in `locked_cv_versions`, and a database trigger refuses any in-place update of a locked version, whatever code path tries it.

Applications move through a **pipeline**: applied → screening → interview → offer / rejected / ghosted. On an application's page, record each status change with the day it happened and an optional note; the history is kept, and the latest status by date is current (a forgotten step can be backdated). Every application starts at applied on its date applied. The page also holds free-text notes and a follow-up date. **Due for follow-up**, above the table, lists applications whose follow-up date is today or past, overdue first; rejected and ghosted applications are left out.

## Leads

**Leads** (`/leads`) finds roles for you. **Find leads** starts a Claude agent (Claude Agent SDK) that searches the web for open roles matching your default CV version, search preferences and location targets, and returns them as a list of leads: company, role, posting URL, location, work mode (remote, hybrid or on-site), the location target it matched, salary when advertised, a fit score out of 100, why it fits, and where it was found. The search takes a few minutes. While it runs, the page shows its progress live: the agent first sets out a search plan (one step per source or search angle) and ticks steps off as it finishes them, so a progress bar shows the steps done and an estimate of the time left, with what it is searching or reading right now. The progress is stored on the run and streamed to the page as server-sent events (`/leads/runs/<id>/events`). When the search finishes, the page shows the number of leads found and how many are new, or the error if it failed.

Every lead the agent returns is validated against the lead schema (`src/leads/schema.ts`). Invalid ones, ones from excluded companies and ones that match none of the location targets are dropped and listed under the run with the reasons. Leads are grouped by the search that first found them, newest search first, and best fit first within each; each group collapses on its own, and the newest starts open. A lead found again in a later run (same posting URL ignoring tracking parameters, or same company and role) updates the existing one instead of being added twice: it stays in its first search's group, marked as found again.

Each lead has two actions. **Draft application** turns it into a **draft application**: company, position, posting URL and channel (the lead's source) come from the lead, the CV version is the default CV version, and the job description is read from the posting in a hidden browser (from its schema.org `JobPosting` data when it has some, else from the page's main text). When the posting cannot be read, the application page asks you to paste the job description in. The draft is then ready for the tailoring workflow. **Dismiss** (×) hides a lead for good: a later search that finds it again leaves it hidden, and the agent is told not to return it. A lead for a company you have already applied to is flagged **Applied before** (or **Drafted before** when the only ones are unsent drafts), with links to those applications.

Each lead row shows the role, company and why it fits, then one line of details (`location · work mode · salary · source`) and `Matched: <target>`, with the actions beside them. A switch above the leads hides leads with no salary; it is kept in the URL (`?salary=listed`) and does not affect the home page's list.

A draft is not sent yet: it shows as **Draft** in the applications list (the status filter can show only drafts), is left out of the dashboard's stats, cannot move through the pipeline, and does not lock its CV version. **Mark as submitted** on its page (or `yarn -s cv application submit <id>`) records the day applied and locks the CV version, and from then on it is an application like any other.

**Search preferences**, above the leads and collapsed until you open them, set the target roles, your **location targets**, your time zone, companies to leave out, and the default CV version the agent matches against (the newest version unless you pick one).

A **location target** is one place you want to work, and you need at least one; their order is your order of preference (up, down and remove buttons on each card; exact duplicates are dropped on save). A target is one of:

- **Remote**: worldwide, or one or more regions (Europe, EMEA, MENA, Gulf (GCC), Africa, North America, Latin America, APAC) and/or countries, never both. A region is only a label passed to the agent; the app keeps no list of its countries.
- **Country**: a country, with the work modes it accepts: on-site, hybrid or both.
- **City**: a country and a city, with the work modes as for a country. It covers the city and its metropolitan area (e.g. "Greater Cairo Area" for Cairo), not separate nearby cities: add those as their own targets.

Each target can have a minimum salary: a whole amount and an ISO 4217 currency, per year (the default) or per month. The app generates each target's label (`Remote · EMEA, Germany`, `Hybrid · Berlin, Germany`). The search prompt lists the targets in order, numbered from 0, and picks sources by kind (remote boards, a country's main job boards, LinkedIn and local searches for a city); the agent must cover every target, asks for time-zone overlap only for leads matched to remote targets, and judges each lead's salary against its matched target's minimum, converting currency and pay period itself (monthly to yearly and back) (leads with no salary are kept). Each lead it returns names the first target it matches (`targetIndex`); one that matches none is dropped, and a lead stores the matched target's label as it read at run time.

### Setup

A new install opens on a six-step setup wizard (`/setup`); every other page stays reachable. Each step saves when you press Next, and `/setup` opens on the first step not yet done, so closing the app partway through resumes where you stopped. **Finish** on the last step ends setup, and `/` shows the dashboard from then on. An install that already had a master profile when setup was added counts as finished. Settings has a Setup card that opens any step on its own again (`/setup/<step>`), returning to Settings when done.

1. **Claude.** Checks your Claude Code (install or update instructions, with Check again), then takes the token from `claude setup-token`: a long-lived token for your Claude subscription, not an API key. The app tests it with a one-shot Haiku call (not stored as an agent run; its errors never contain the token). A saved token shows masked, with Replace and Remove. The token is only read on the server: it is never sent to the browser or stored in the database, and it is masked in any error a run records. In development it lives in `.env.local` (git-ignored) and takes effect at once, with no restart; a token set in `.env` comes back at the next start after Remove. In the Windows app it is encrypted for your Windows user with Electron's `safeStorage`, in the app-data folder. Agents get the token from the token store (`src/agent/token-store.ts`), and an `ANTHROPIC_API_KEY` in your environment is not passed to them. Without a token, a run fails at once with a message pointing to this step.
2. **Import** (can be skipped). Upload a PDF or DOCX (up to 10 MB), paste text (from LinkedIn or anywhere), or both. The text is read in code, never by the agent, and only the text is kept; a scanned PDF has none, and the step says to paste it instead. Submitting starts a **setup extraction run**.
3. **Gap interview.** That run while it waits for your answers: it asks every gap question (missing dates, numbers, tools, projects, conflicts with your master profile) in one `ask_user` call, then saves your master profile, merging into the existing one: it adds and updates, never removes. It saves only at the end, so a failed, cancelled or interrupted run leaves the master profile unchanged, and the step offers Restart or Continue without it.
4. **Review.** The master profile editor. Next needs a saved master profile.
5. **Job targets.** The search preferences form.
6. **CV settings.** The page limit, and the **default CV version**, copied from the master profile the first time you visit (never again), with its rendered page count against the limit.

## Windows app

The app ships to Windows as an Electron app (ADR-0001), built from the same code:

```sh
yarn dist             # next build, stage the app in dist/stage, and build dist/installer/Job-Hunt-Setup-<version>.exe
yarn build:electron   # the same without the installer; then `yarn electron` runs the staged app
yarn electron:check   # compare Electron's PDFs and posting reading with the Playwright ones (add posting URLs to fetch them too)
```

- **Server**: Electron's main process (`electron/main.ts`) runs the Next.js standalone build in-process on `127.0.0.1` and a random port, and opens its window on it. A random secret is generated at each launch and given to the window as a cookie; the server refuses every request without it (403), so other programs and browsers on the machine cannot use the app.
- **Data**: the database, the log (`logs/app.log`, capped at 1 MB plus one older file) and temporary files live in `%APPDATA%\Job Hunt\data`. Migrations run from the app's resources when the window first loads. `src/platform/paths.ts` resolves every path for development and the app alike.
- **Browser**: PDFs are printed with `webContents.printToPDF` and postings read in a hidden window, both on Electron's own Chromium (`electron/browser-services.ts`). Development uses Playwright for the same interfaces (`src/platform/playwright.ts`); Playwright is a dev dependency and is not in the app. `yarn electron:check` renders the sample CVs and a cover letter both ways and fails on any difference in page count or text.
- **Native module**: better-sqlite3 ships Node-API prebuilds, which load in Electron unchanged, so nothing is rebuilt; staging checks that it loads in Electron's Node.
- **Not shipped**: Playwright, the Agent SDK's bundled Claude Code (users run their own, ADR-0002) and any `.env` file. Staging fails if one is left.
- On Windows, `yarn install` fails building better-sqlite3 from source unless Visual Studio has the C++ toolset (yarn 1 runs `node-gyp` whenever a package has a `binding.gyp`, even with a prebuild). Without it, run `yarn install --ignore-scripts`, then `npx playwright install chromium` and `node node_modules/electron/install.js`.

The installer is not code-signed, so Windows SmartScreen warns on first run. [docs/install.md](docs/install.md) is the guide for users: downloading, SmartScreen, Claude Code and the token.

### Releases and updates

Pushing a tag `v<version>` runs `.github/workflows/release.yml` on `windows-latest`:

1. `yarn release:check` (`scripts/check-release.mts`) fails unless the tag is `v` plus `package.json`'s version and its commit is on `main`.
2. It runs the typecheck and the tests, then `yarn dist`.
3. It publishes a GitHub release with GitHub's generated notes, holding the installer, its `.blockmap` and `latest.yml`.

To release, bump `version` in `package.json` on `main`, then `git tag v<version> && git push origin v<version>`. The workflow needs **Settings → Actions → General → Workflow permissions** to allow read and write (it declares `contents: write`).

Installed apps update themselves from these releases with `electron-updater` (`electron/updater.ts`). They check at every start and download in the background, then offer to restart; otherwise the update installs on quit. The repo comes from `publish` in `electron-builder.yml`, which electron-builder writes into the app as `app-update.yml`. A check that fails (offline, or no release yet) is only logged. Only the installed app updates: `yarn electron` on a staged folder doesn't. `yarn dist` never publishes (`--publish never`).

## Data

The SQLite database lives at `data/job-hunt.db` in development (override with `DATABASE_PATH`) and in the app-data folder in the Windows app. It holds personal data and is git-ignored, so back it up with `yarn -s cv backup --out <file>`: every table as JSON. To move it to another machine, use **Export my data** and **Import my data** in Settings: a zip of a consistent copy of the database (`src/db/archive.ts`); an import replaces everything, after migrating an archive from an older version, and refuses one from a newer version. Settings also has **Copy diagnostics** (versions and recent errors from the log, redacted by `src/diagnostics/redact.ts`) and **Open logs folder**. Nothing is sent anywhere.

- `yarn db:setup`: create the database, or bring its schema up to date
- `yarn db:generate`: generate a migration after changing `src/db/schema.ts`

## CV CLI (for AI agents)

Claude Code reads and writes CV versions through a CLI over the same database and schema as the app. A CV version is one complete record (header, summary, experience, education, projects, skills, list, languages), which `create` takes as JSON on stdin:

```sh
yarn -s cv create --name "CV 4.1 - Acme" --parent 1 --target-role "AI Engineer" <<'EOF'
{
  "header": { "name": "Jane Doe", "title": "Full-Stack Engineer", "email": "me@example.com" },
  "sections": [
    { "kind": "summary", "text": "..." },
    { "kind": "experience", "entries": [{ "organisation": "Acme", "title": "Engineer", "start": { "year": 2022 }, "end": "present", "bullets": ["..."] }] },
    { "kind": "skills", "groups": [{ "label": "Languages", "items": ["Python", "TypeScript"] }] }
  ]
}
EOF
yarn -s cv pdf 2        # render the stored record to a Harvard PDF, reporting the page count
yarn -s cv list         # versions: id, name, target role, parent, created
yarn -s cv export 1     # a version's record, in the shape create takes
yarn -s cv profile show # the master profile's record; `profile set` stores one from stdin
yarn -s cv create --name "CV - Acme" --from-profile   # a new version copied from the master profile
yarn -s cv ats 2        # the structure checks and page count as JSON
yarn -s cv --help       # every field of the record, plus the remaining options
```

`ats` prints `{ passed, pageCount, pageLimit, problems, structure, text }` and exits 0 whenever the check ran: `passed` and `problems` say what an ATS would misread or whether the CV runs past the page limit. It takes no job description; coverage of a job is the AI ATS check.

Applications go through the same CLI, so an agent can read the job description it is tailoring for:

```sh
yarn -s cv application create --company Acme --position "AI Engineer" --channel Wellfound \
  --url https://acme.example/jobs/42 --cv 2 --job - <<'EOF'
<the job description>
EOF
yarn -s cv application show 1   # one application as JSON, with its job description and CV version
yarn -s cv application list     # every application, newest first, without job descriptions
yarn -s cv application list --status interview
yarn -s cv application status 1 screening --date 2026-11-10 --note "Recruiter call booked"
yarn -s cv application remove-status 1 3   # undo a mistaken change: its id is in `show`'s history
yarn -s cv application follow-up 1 2026-12-07   # or --clear
yarn -s cv application notes 1 <<'EOF'
<the notes, replacing any there>
EOF
yarn -s cv application due      # follow-ups due today or overdue, each marked "overdue"
```

### Tailoring a CV for an application

On an application's page, **Tailor CV** starts a tailoring run (the `tailoring` task model in Settings, about 15 minutes of running time, not counting the time it waits for your answers). Claude reads the job description and the master profile, asks all its questions once in one batch before the first draft, then drafts, checks and saves a version linked to the application, and starts an AI ATS check on it. Its progress and questions show inline and on `/runs`. When the application already has a CV version you confirm first, since the run replaces it (it may be the CV you sent); the run's result records the replaced version. The button is disabled, with the reason, when there is no job description or master profile, and links to the run while one is queued, running or waiting. The rules are enforced in code, not only in the prompt: no questions after the first draft check or save, and a save is rejected, with the problems listed, when the draft is invalid, fails the structure checks, runs past the page limit, or states a name, contact detail, date, employer, job title, school or degree that is in neither the master profile nor your answers. The skill and CLI below work unchanged.

Ask Claude Code to tailor the CV for an application; it follows the project skill in [`.claude/skills/tailor-cv/SKILL.md`](.claude/skills/tailor-cv/SKILL.md): reorder, rephrase and emphasise what the master profile already says (never invent), keep it within the page limit, and run the structure checks and the AI ATS check. The commands it uses:

```sh
yarn -s cv tailor show 1                       # job description + master profile + comparison version (+ latest AI ATS check) in one call
yarn -s cv tailor check 1 --file draft.json    # structure checks and page count against the comparison version for a draft, saving nothing
yarn -s cv tailor save 1 --file draft.json     # store the draft as a version made from the master profile, link it, report before/after
yarn -s cv tailor ai-ats 1 --file check.json   # store Claude's AI ATS check: a 0-100 score, requirements matched (with evidence) or missing
```

The **AI ATS check** is Claude's reading of the application's job description against the text an ATS extracts from its CV version: the requirements the CV meets (each with evidence quoted from the CV), the ones it misses, and a 0-100 score that weighs must-haves above nice-to-haves. It is the only measure of keyword and requirement coverage (there is no fixed keyword list). It does not lock the CV version; it is marked **stale** once the application uses another version or the version is edited after the check.

On an application's page, the ATS section shows the structure checks of its CV version and the latest AI ATS check. **Run AI ATS check** starts an agent run (the `ai-ats-check` task model in Settings, no tools, about five minutes at most) and shows its progress inline; the new check appears when it succeeds, and a failed run shows its error with **Run again**. The button is disabled, with the reason, when the application has no CV version or no job description, and links to the run while one is queued or running. The run is also listed on `/runs`. `startAiAtsCheck(applicationId)` in `src/tailoring/ai-ats-run.ts` starts one from code; the CLI never does.

`create` never changes existing versions. An invalid record is rejected with one `<field path>: <reason>` line per problem and exit code 1. Use `-s` so yarn's banner does not end up in stdout.

## Code map

- `src/cv/schema.ts`: the structured CV schema (zod) and `parseCv`, which reports errors by field path
- `src/cv/harvard.ts`: Harvard-style markup and print CSS
- `src/cv/render-html.ts`: a standalone HTML document with Carlito (Calibri-metric) inlined; used by both the preview and the PDF
- `src/cv/render-pdf.ts`: HTML → PDF, plus the page count (`pdf-renderer.ts`), with Electron's printer in the app and Playwright's in development
- `src/platform/services.ts`: the browser interfaces (PDF printer, page reader) the Electron shell implements; `playwright.ts` is their development implementation
- `src/platform/paths.ts`: where the database, logs, migrations and fonts are, in development and in the app
- `src/platform/launch-gate.ts`: the launch secret check in front of the app's server
- `electron/`: the Windows app's main process (`main.ts`), its server start-up (`next-server.ts`) and browser services; `scripts/stage-electron.mts` stages it for `electron-builder.yml`
- `src/cv/master-profile.ts`: the master profile (one row, edited in place) and making a CV version from it
- `src/cv/versions.ts`: storing and reading CV versions; `src/cv/test-fixtures.ts` holds a made-up CV for tests
- `src/ats/structure.ts`: the ATS structural check of a PDF's extracted text against the CV it came from
- `src/ats/check.ts`: PDF → extracted text → structure checks and page count; used by the UI (`/cv/<id>/ats`) and the CLI
- `src/applications/applications.ts`: recording, editing and listing applications (filter and sort), and locking the CV versions they link
- `src/applications/status.ts`: the pipeline's statuses
- `src/db/backup.ts`: the JSON backup of every table in the schema
- `src/applications/pipeline.ts`: status changes and their history, notes, follow-up dates and the due list
- `src/tailoring/tailoring.ts`: tailoring a CV for an application: its job description, the master profile and the comparison version, storing and linking the tailored version, and the before/after structure checks
- `src/tailoring/ai-ats.ts`: storing and reading Claude's AI ATS checks, and whether one is stale (schema in `ai-ats-schema.ts`)
- `src/tailoring/ai-ats-check.ts`, `claude-ai-ats-agent.ts`, `ai-ats-run.ts`: the `ai-ats-check` run kind, its Claude agent, and starting it for an application
- `src/leads/schema.ts`: the lead schema and `parseLeads`, which keeps valid leads and reports each dropped one
- `src/leads/locations.ts`: location targets: regions, countries, currencies, the zod schema and the label function
- `src/leads/preferences.ts`: the leads search preferences
- `src/leads/runs.ts`: a leads run: starting it, running an agent (any `LeadsAgent`), recording its status, and storing leads de-duplicated across runs (`src/leads/dedupe.ts` has the keys)
- `src/leads/claude-agent.ts`: the `LeadsAgent` on the Claude Agent SDK: prompt, output schema, progress tools, sign-in with the token
- `src/leads/triage.ts`: dismissing a lead, and converting one into a draft application
- `src/leads/job-description.ts`: reading a job description from a posting page with the page reader
- `src/leads/progress.ts`: a run's progress (plan, steps done, activity) and the estimate of how much is left
- `src/leads/run-events.ts`: the server-sent event stream of a run's progress
- `src/cli/cv-args.ts`: the CV CLI's argument parsing (argv → command or usage error)
- `src/cli/cv-commands.ts`: running a CV CLI command against the database; `scripts/cv.mts` wires it to the process

## Checks

```sh
yarn typecheck
yarn lint
yarn test
```
