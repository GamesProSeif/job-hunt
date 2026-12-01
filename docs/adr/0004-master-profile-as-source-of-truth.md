# 4. The master profile is the source of truth for tailoring

Date: 2026-12-01

Status: accepted

## Context

Tailoring started from a one-page source CV version, so anything trimmed from it could never come back in a tailored version. Users can now choose a page limit of 1 or 2.

## Decision

Each install has one master profile: every role, project, bullet and skill, with no page limit, never sent and never locked. Tailored CV versions are cut down from it to fit the page limit, and the "grounded" rule checks tailored facts against it (plus the user's answers to that tailoring's questions).

## Consequences

The master profile and CV versions share the CV schema, but only versions are rendered for sending and checked against the page limit.
