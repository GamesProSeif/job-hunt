# Glossary

- **Master profile**: the person's complete record of their experience, projects, certificates, skills and so on, in the CV schema, with no page limit. One per install, edited in place. Not a CV: never sent, locked, exported as a PDF, ATS-checked or compared against. The source every tailored CV version is cut down from. Not "base CV".
- **CV version**: a complete CV rendered for sending, made from the master profile. Locked once linked to a submitted application.
- **Comparison version**: the CV version a tailoring compares its draft against on the ATS check (`--from`, else the application's CV version, else the newest). Not the source: tailored versions always come from the master profile.
- **Structure checks**: the rule-based part of the ATS check, read from a CV version's PDF text: section headings come out in order, name and contact details are found, dates use one format, no text is lost. Independent of any job. Not a keyword check.
- **AI ATS check**: Claude's reading of an application's job description against the text an ATS extracts from one CV version: the requirements it meets (each with evidence from the CV), the ones it misses (each with an optional note) and a 0–100 score that weighs must-haves above nice-to-haves. Belongs to an application and the CV version it judged; the only measure of keyword and requirement coverage. Does not lock the CV version. Stale once the application uses another CV version or the version is edited after the check.
- **List section**: a CV section with a heading of the user's choice and entries of a title, an optional subtitle, an optional date or date range and bullets. For certifications, awards, publications, volunteering and so on.
- **Languages section**: a CV section listing the languages a person speaks, each with an optional proficiency.
- **Page limit**: the most pages a CV version may render to, 1 or 2, chosen by the user.
- **Location target**: one place the person is looking for work: remote (worldwide, or chosen regions or countries), or on-site and/or hybrid in a country, or in a city of a country (the city itself and its metropolitan area, not nearby cities). Each has an optional minimum salary, with a currency and a period (per year or per month). A person has at least one.
- **Region**: a named area a remote target may allow work from (e.g. EMEA, Gulf, Latin America). A label only, not a list of countries. "Worldwide" is not a region.
- **Matched target**: the location target a lead was found for. A lead that matches none is dropped.
- **Work mode**: remote, hybrid or on-site.
- **Agent run**: one stored run of a Claude agent in the app (lead search, tailoring, AI ATS check, cover letter, setup extraction). Has a kind and a status: queued, running, waiting (for the user's answers), succeeded, failed, cancelled or interrupted (the app closed while it was queued, running or waiting). Active means running or waiting; a run that would exceed the limits (one active run per kind, two overall) is queued.
- **Restart**: starting an interrupted agent run again from scratch, as a new attempt of the same run, with every answer already given in its prompt so nothing is asked twice. It does not resume the earlier session; work done before the interruption is lost.
- **Run event**: one thing an agent run did, stored in order with the run (text, reasoning, tool call or result, plan, step done, question, answer, status). Our own type, not the Claude SDK's messages.
- **Lead**: a job posting found by a lead search run.
- **Draft application**: an application made from a lead that has not been submitted yet.
