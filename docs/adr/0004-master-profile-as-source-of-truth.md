# 4. The master profile is the source of truth for tailoring

Date: 2026-12-01

Status: accepted

## Context

Tailoring started from a one-page source CV version, so anything trimmed from it could never come back in a tailored version. Users can now choose a page limit of 1 or 2.

## Decision

Each install has one master profile: every role, project, bullet and skill, with no page limit, never sent and never locked. Tailored CV versions are cut down from it to fit the page limit, and the "grounded" rule checks tailored facts against it (plus the user's answers to that tailoring's questions).

## Consequences

The master profile and CV versions share the CV schema, but only versions are rendered for sending and checked against the page limit.

The master profile lives in its own one-row `master_profile` table and is edited in place, not versioned: it is a directory of the person's data, and each CV version takes from it what a job needs. A CV version cut from it records that with a `from_master_profile` flag rather than a `parent_id`, which stays a foreign key between versions. Because the master profile is not a CV, it is never exported, ATS-checked or used as the baseline of a tailoring's before/after comparison; that baseline is a CV version.
