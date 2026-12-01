# 3. Keyword and requirement coverage comes only from the AI ATS check

Date: 2026-12-01

Status: accepted

## Context

The rule-based ATS check scored a CV against a fixed keyword list written for AI and data roles. Users now target any role.

## Decision

Delete the keyword list. Keep the rule-based structure checks (headings in order, contact details found, one date format, no text lost), which do not depend on the role. Coverage of a job's keywords and requirements comes only from the AI ATS check, run once after a tailored version is saved and on demand. During drafting, the tailoring agent judges coverage itself.

## Consequences

Coverage costs subscription usage and is not deterministic; there is no free, instant keyword score while editing.
