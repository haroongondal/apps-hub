# Handoff: home-screen widgets (Deputy, Inflow, Nexus)

## Resume prompt

Dated 2026-12-25. Work only in `/Users/outsentia/Documents/apps-hub/.claude/worktrees/home-widgets` (branch `home-widgets-fixes`). Read this file completely first, trust the verified facts and don't redo that work, follow the handoff contract in `~/.claude/CLAUDE.md`, then continue from "Current state + exact next step". No Claude attribution lines. Commit, push, merge and release only on the owner's word.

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

## Phone results

`docs/handoffs/phone-checks.md`, "Home-screen widgets". HyperOS reports 4 by 2 cells as about 332 by 164 dp. Its launcher names each widget's own package, which Deputy's reading rule needs. Testing tip: Home pressed twice jumps to the owner's main page, and the owner may be touching the phone (`deviceId=6` in logcat is a finger, `-1` is adb).

## Session log

- 2026-12-25 S1: design approved from a mockup, built, reviewed, fixed; merged as #151 (46b02d072); Deputy 22, Inflow 26 and Nexus 41 released, all through the GitHub workflow because uploads from the Mac stalled; checked on the phone; four fixes made on `home-widgets-fixes`.

## Current state + exact next step

Branch `home-widgets-fixes` (from main 10300f3e5) holds four fixes, uncommitted, tests green. On the owner's go: commit, PR, squash merge with `[skip ci]`, release deputy, inflow and pdf-editor, then look at the four fixes and the checks not run.
