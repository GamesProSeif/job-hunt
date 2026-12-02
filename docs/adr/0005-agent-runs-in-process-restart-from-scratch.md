# 5. Agent runs execute in-process and restart from scratch

Date: 2026-12-02

Status: accepted

## Context

Agent runs can take many minutes and can pause for the user's answers (`ask_user`). The app is one Electron process running the Next server (ADR-0001), used by one person.

## Decision

Runs execute inside the server process, with no separate worker. Closing the app kills them, and on the next start every run left queued, running or waiting is marked interrupted. Restarting an interrupted run is a new attempt from scratch with every answer already given in its prompt; the Claude SDK session is not resumed. Runs record our own run events (not the SDK's messages), so the UI and restarts do not depend on the SDK's message shapes or on Claude Code's session files.

## Consequences

Work done before an interruption is lost, such as web searches and partial results. In exchange there is no worker process to ship and supervise on Windows, no dependence on session files surviving a Claude Code update, and "nothing is asked twice" holds because answers are stored by us. The queue does not survive a restart. If runs ever become long or expensive enough to hurt when lost, a worker process and session resume are the next step.
