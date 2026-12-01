# 1. Ship as Electron with the Next.js server inside it

Date: 2026-12-01

Status: accepted

## Context

The app is shared with friends to install on their own Windows machines; it is not hosted. They should not need a terminal. The app is a Next.js App Router app (server components, server actions, route handlers, SSE). It needs a Chromium for PDF rendering and reading job postings, currently Playwright's (~700 MB).

## Decision

Package with Electron and keep Next.js: the standalone server runs in Electron's main process, bound to `127.0.0.1` on a random port, and requires a secret generated at each launch. Electron's own Chromium replaces Playwright in the packaged app. `yarn dev` in the browser stays the development path.

## Alternatives

- **Tauri:** has no Node runtime; the Agent SDK, better-sqlite3 and the domain code would need a bundled Node program anyway, and a browser for PDFs.
- **Installer script + browser:** larger in total (Node, full `node_modules`, Playwright Chromium) and more failure-prone.
- **Electron with IPC, no HTTP server:** no open port and slightly smaller, but a rewrite of every page, server action, route handler and the SSE stream. Can be revisited if the port or size becomes a problem; the domain code does not depend on Next.js.

## Consequences

A local HTTP server exists and must stay locked down. Packaging the standalone output with native modules needs care.
