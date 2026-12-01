---
name: tailor-cv
description: Tailor a CV for a job application recorded in the job-hunt database, then run the rule-based and AI ATS checks on it. Use when asked to tailor, adapt or target a CV for an application, company or job description, or to run an AI ATS check.
---

# Tailor a CV for an application

You cut the candidate's **master profile** (their complete record, with no page limit) down to a tailored CV version for the application's job description, link it to the application, and report how it scores against the **comparison version** (the CV version it is checked against before/after). Everything goes through the CV CLI; `yarn -s cv --help` documents each command's input and output shapes. Keep drafts outside the repo (e.g. `$TMPDIR/tailor-<id>.json`): CVs are personal data and the repo is in git.

You need an application id. If you only have a company or role, find it with `yarn -s cv application list`.

## The two rules

**Grounded.** Every fact in the tailored CV is already in the master profile, or in the candidate's answers to this tailoring's questions (step 3): employers, titles, dates, locations, degrees, numbers, tools, skills and achievements. Tailoring is four moves only:

- **Select**: pick the roles, projects, bullets, skills and sections from the master profile that the job cares about;

- **Reorder**: sections, entries within a section, bullets within an entry, skills within a group, so what the job asks for comes first.
- **Rephrase**: say the same fact in the job description's words ("LLM pipeline" for "GPT-4 workflow" when that is what it was; "Developer" for "Software Engineer").
- **Emphasise**: lead the summary and title with the matching experience, and trim or drop what the job does not care about.

A requirement the master profile does not show stays missing unless the candidate grounds it by answering a question in step 3. Their answer is then a fact you may use, exactly as they gave it, and nothing beyond it. The header's contact details and every date stay exactly as in the master profile.

**Within the page limit.** The tailored CV renders to no more pages than the candidate's **page limit** (1 or 2, set in the app under Settings). `tailor show` prints it as `pageLimit`; `tailor check` and `tailor save` report it in `after.pageLimit` and warn past it. Never change the limit yourself. The master profile has no page limit, so expect to leave most of it out: keep the most relevant bullets, entries and skills, and keep its section headings.

## Steps

Ask the candidate questions **once, before the first draft** (step 3), and never again after it. Every draft, check and save after that works only from the master profile and those answers. Asking, drafting, then asking more wastes the candidate's time and redoes the draft.

1. **Read.** `yarn -s cv tailor show <id>` prints the job description, the master profile (`masterProfile`), the comparison version (`compareWith`: the application's CV version, else the newest; `--from <id>` picks another; null when there is no version yet), any earlier AI ATS check and the page limit (`pageLimit`). If it fails because there is no master profile, stop and ask the candidate to fill it in at `/profile` in the app. Done when you have written down the job's requirements: must-haves, nice-to-haves, tools, and the role title.

2. **Find the gaps.** Before writing anything, see what the master profile already covers:
   - Rule-based keywords: when there is a comparison version, run `yarn -s cv ats <compareWith id> --job -` with the job description on stdin; `keywords.missing` lists the fixed-list keywords that CV lacks. Look for each in the master profile: many will be there, just cut from that CV. (The master profile itself is never ATS-checked.)
   - Everything else: read the master profile against each requirement from step 1.

   Sort each requirement into one of three groups:
   - **covered**: the master profile states it.
   - **coverable**: the master profile shows it in other words. Note the text you will rephrase.
   - **gap**: nothing in the master profile shows it, and nothing it shows implies it.

   Done when every requirement and every missing rule-based keyword sits in one group. Only gaps can become questions; never ask about something the master profile already answers, directly or by a rephrase.

3. **Ask once.** Put all gap questions in one message and wait for the answers. Skip this step when there are no gaps worth asking about. Ask only about gaps that would matter if true: must-haves, then the tools and skills the job names most. Leave out ones the candidate plainly cannot have, such as a degree the CV's education rules out. For each question:
   - name the requirement;
   - ask whether they have it and where: which role, project or course, and what they did with it.

   "The job asks for Docker. Have you used it? If so, in which role or project, and for what?"

   Their answers ground those gaps; a "no" or no answer leaves the gap missing. If an answer is too vague to write truthfully, ask about that answer once more before step 4. Ask no new questions after that.

4. **Draft.** Write the tailored record to the draft file, starting from `masterProfile`, using only the four moves plus the facts from step 3's answers, placed where the candidate said they belong. Done when every covered, coverable and answered requirement leads its section, in the job description's words.

5. **Check and iterate.** `yarn -s cv tailor check <id> --file <draft>` compares the draft with the comparison version on the rule-based ATS check, saving nothing (with no comparison version, `before` is null and it checks the draft alone). Iterating means rewording, reordering and trimming; it never reopens questions. A keyword still missing now goes in the step 8 report. Repeat steps 4 and 5 until all of these hold:
   - `after.passed` is true, which needs `after.pageCount` to be at most `after.pageLimit` (`after.problems` says why it failed);
   - every keyword in `lost` (when there is a comparison version) was dropped on purpose;
   - every keyword in `after.keywords.missing` is a gap the answers did not ground, or one you have now rephrased in.

6. **Save.** `yarn -s cv tailor save <id> --file <draft>` stores the draft as a new version (recorded as made from the master profile; named "<company> - <position>" unless you pass `--name`), links it to the application and prints the before/after report. If the application already used a version, `save` notes on stderr that it replaced it: tell the user, since that version may be the CV they sent. The new version is now locked (for a draft application, one made from a lead with `"draft": true`, once it is submitted): later changes go through steps 4–6 again and create another version. Pass `--from <version id>` then to keep comparing against the CV you compared with before; the new version still comes from the master profile.

7. **AI ATS check.** The rule-based check only knows a fixed keyword list. Read the job description against the text an ATS extracts from the new version (`yarn -s cv ats <new version id>`, field `text`) and find the requirements that list misses: synonyms, skills and tools it does not know, generic role titles ("Developer", "Engineer"), domain and seniority asks. For each, decide **matched** (quote the CV text that shows it as `evidence`) or **missing** (add a `note` on what would cover it, if anything true would). Store it with `yarn -s cv tailor ai-ats <id> --file <check>`. Done when every requirement from step 1 that is not a rule-based keyword appears in `matched` or `missing`.

8. **Report.** Tell the user, keeping the two checks apart:
   - the rule-based keyword score before → after, with `gained` and `lost` (or the score alone, with no comparison version);
   - the AI ATS check's matched and missing requirements (it has no score);
   - the page count against the page limit, the new version's id and name, and the main changes you made;
   - the facts their answers added that the master profile does not have yet, so they can add them to it (at `/profile`) for next time;
   - for a draft application, that it stays a draft until they send it and mark it as submitted (on its page, or `yarn -s cv application submit <id>`).

   Do not end with more questions: requirements still missing are listed, not asked about.
