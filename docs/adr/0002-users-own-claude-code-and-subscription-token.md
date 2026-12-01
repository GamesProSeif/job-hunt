# 2. Use the user's own Claude Code and subscription token

Date: 2026-12-01

Status: accepted

## Context

Every Claude task runs in the app through the Claude Agent SDK, which drives a Claude Code binary. The SDK can bundle that binary (~380 MB per platform). Each user pays with their own Claude subscription.

## Decision

Do not bundle the binary. The app uses the user's installed Claude Code (`pathToClaudeCodeExecutable`), checks it against a minimum version before setup and before every agent run, and shows install or update instructions when it fails. Users sign in with a token from `claude setup-token`, pasted into the app with instructions for creating and revoking it, stored with Electron `safeStorage`. Each install is used by one person for their own needs.

## Consequences

Creating the token already requires Claude Code, so bundling it would not have removed that install step; not bundling saves ~380 MB. An old Claude Code can break the SDK protocol, hence the version check. If Anthropic's terms for subscription use in third-party apps change, API-key sign-in is the fallback to add.
