# Wave 11: handoff (release readiness for 2.0.0)

This wave continues the owner's standing instruction of 2026-12-02. The branch is `wave-11`, cut from `wave-10` at 26451e01. Every app now has versionName 2.0.0, and nothing has been released. The owner releases each app.

## Parts (one builder each, in worktree `/home/user/apps-hub-wt/w11-<part>` on branch `w11/<part>`)
- **upgrade:** for every app with a database or stored settings, test the upgrade from each older schema or settings version to the current one with filled data. Use `tools/release/src/schemas.ts` and each app's migrations (Kotlin through the harness, TS through node). Check:
  - no data is lost;
  - every new column gets its default;
  - one-time sweeps run once;
  - a failed migration never deletes data;
  - opening an old backup or export file still works.
- **flows:** cross-app flow tests in pure code, using both apps' real parsers and builders. Cover:
  - an Inflow suggestion going through PROPOSE_TASK to Deputy's draft and gate;
  - Inflow's briefing share going to Halo's reader and then the always-on screen phrases;
  - a Nexus Minutes item going through ADD_TODO and ADD_MEDICINE into Inflow;
  - a Nexus match going through LINK_RECEIPT into Inflow;
  - Clipboard's pinned share going to Nexus;
  - HomeNet's shares going to Halo and Inflow;
  - TunnelWall's shield going to Inflow and Deputy;
  - Deputy's runs going to Nexus.

  Each flow checks the privacy rules at each hop.
- **notes:**
  - Plain-words 2.0.0 release notes per app. Cover what is new and what changed for the owner since that app's last released version, drawn from Waves 1-10 and the handoffs, including the lock-screen decision.
  - Put them where tools/release and the Store expect release notes; check docs/app-store.md and .claude/rules/release-pipeline.md.
  - Then run a release-tool dry run per app, if the tool has a no-upload mode. Never upload or sign anything.

## Rulings
- The rules from Waves 7-10 still apply.
- No release, upload, deploy, push or phone.

## Current state
- Started 2026-12-02.
- Ledger: `w11-ledger.md` in the scratchpad.

## Done (2026-12-02)

**Wave 11 is DONE.** Merged: notes, flows, upgrade. Docs: 7eb7285f.

**Gates:**
- `pnpm -r test`: 0 failures.
- typecheck: 0 errors.
- release: 117/0.
- Harness, every module: 0 failures, 0 stub calls.

| Module | Tests |
|---|---|
| inflow | 1016 |
| strongroom | 702 |
| deputy | 509 |
| design | 329 |
| halo | 282 |
| ai-hub | 193 |
| open-tunnel | 153 |
| notch | 144 |
| clipboard | 123 |
| netlens | 113 |
| nexus-links | 78 |
| pdf-scan | 59 |
| store | 51 |
| audio | 34 |
| client | 14 |
| place | 6 |

**Most important:**
- **Nexus upgrade data loss:** updating from PDF Editor 1.3.2 to 2.0.0 deleted every scan page (an FK cascade in library step 2). It is fixed with one queued FK-off job and `foreign_key_check`. Pages already lost by the 1.3.2 → 1.4.0 update can't be recovered.
- **Halo name leak:** Halo showed Inflow's names of people at home. Fixed.
- **Deputy settings:** they no longer all reset when one setting is stale.
- **Strongroom backups:** v1 backups stay openable after a future format bump.
- **Release notes:** 2.0.0 notes for all 16 apps are in docs/release-notes/2.0.0, and a test requires one per app. The release tool has no real dry run, so none was run.
- **Flow fixtures:** 8 shared cross-app flow fixtures, each run by both the sending and the receiving app.

**Owner to-dos:**
- Pass the notes with `pnpm release <id> -m "$(cat docs/release-notes/2.0.0/<id>.md)"`.
- Run the Wave 4-11 phone checks.
- Run the Gradle gates on the Mac.

**Next: Wave 12:**
- Desktop Electron sweep: Design Editor Mac, and the PDF desktop main process, IPC and keys.
- iOS Swift parity review: HomeNet hard rules, TunnelWall, Nexus.
- AGENTS.md consistency pass.
