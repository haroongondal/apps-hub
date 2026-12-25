# Handoff: home-screen widgets (Deputy, Inflow, Nexus)

## Resume prompt

Dated 2026-12-25. Work only in `/Users/outsentia/Documents/apps-hub/.claude/worktrees/home-widgets` (branch `home-widgets`, from origin/main 80d57aee5). Read this file completely first, trust the verified facts and don't redo that work, follow the handoff contract in `~/.claude/CLAUDE.md`, then continue from "Current state + exact next step". No Claude attribution lines. Commit, push, merge and release only on the owner's word.

## Goal and fixed constraints

One home-screen widget per app, any width and height, with lines and buttons that follow the size. Design: `docs/superpowers/specs/2026-12-25-home-widgets-design.md`.

## Decisions made (with why)

- The owner chose that Inflow shows amounts and to-do titles from the start; Settings > Your other apps hides them.
- One shared package in plain RemoteViews, not Jetpack Glance: no new dependency.
- Deputy never reads Inflow's or Nexus's widget on another app's screen, nor takes a screenshot of one: their lines would go to its AI provider.
- No medicine times on Inflow's widget: its health rules keep health out of new places without a consent switch.
- An Inflow tap is kept in memory (`OpenPlaceInbox`), because Android replays MainActivity's old intent.
- Nexus writes 60 days of due items and shows 7, so the list stays right when Nexus is not opened.

## Evidence / facts already verified (2026-12-25)

- Kotlin tests pass: home-widget 9, Deputy 581, Inflow (2 skipped: they need `tools/jvmcheck`'s SQLite driver), nexus-links, audio-chunks. All three apps build in debug for arm64 only; no C++ changed.
- `pnpm test` and `pnpm typecheck` pass, except `tools/release` `network.test.ts`, which lists committed packages: it passes once `packages/home-widget` is committed (checked with a temporary index).
- Each APK carries its own colours, light and dark, and a widget receiver that is not exported.
- An independent review's findings are all fixed.

## Not verified

Nothing has run on the phone. Open: how HyperOS's launcher reports sizes and draws the layouts, and that widget views there carry their own app's package name, which Deputy's reading rule depends on (phone check 6).

## Session log

- 2026-12-25 S1: design approved from a mockup, built, reviewed, fixed. Uncommitted.

## Current state + exact next step

Everything is uncommitted in the worktree. Next, on the owner's go: commit, PR into main, squash merge with `[skip ci]`, then `pnpm release` for `deputy`, `inflow` and `pdf-editor` from a clean worktree of the merged commit. Update from the Store on the phone and run `docs/handoffs/phone-checks.md`, "Home-screen widgets", check 6 first.
