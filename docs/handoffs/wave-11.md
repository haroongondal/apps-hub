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
