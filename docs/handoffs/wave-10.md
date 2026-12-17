# Wave 10: handoff (red team round 2)

This continues the owner's standing instruction of 2026-12-02. The branch is `wave-10`, cut from `wave-9` at 91b82c0d. The method is the same as Wave 9's red team: one agent per threat across all apps, each proving issues with tests and fixing them, in branches `w10/<threat>`.

## Threats
- **storage:** data at rest.
  - SQLCipher and Keystore key handling.
  - `allowBackup` and `dataExtractionRules` in every app.
  - The private file modes.
  - Temp and cache files holding personal data.
  - Exports written only through SAF.
  - What survives "delete" (WAL files, the FTS shadow tables, thumbnails).
- **network:**
  - Every host each app can reach, compared with what AGENTS.md says.
  - Cleartext traffic.
  - network_security_config.
  - TLS validation never disabled.
  - User CA trust.
  - Redirects to other hosts.
  - The User-Agent and headers leaking identity.
  - Timeouts.
- **permissions:**
  - The merged manifest permissions per app, compared with AGENTS.md and actual use.
  - Runtime requests only at the moment they are needed.
  - Dangerous permissions that are unused.
  - Activities that are both `exported` and `permission`-free.
- **battery:**
  - Wake locks: always released, and with a timeout.
  - Alarms: exact or inexact.
  - WorkManager intervals and constraints.
  - Foreground services and their types (Android 14 rules).
  - Sockets or loops that never end.
  - HyperOS autostart assumptions.
- **a11y:** in the RN screens of every app:
  - accessibilityLabel and role on icon buttons;
  - font scaling (no fixed heights that clip text);
  - touch targets of at least 44 pt;
  - an RTL layout in Urdu;
  - screen-reader order;
  - the UI components in `packages/ui`.

## Rulings
- The same rules as Waves 7-9 apply.
- A finding that needs a design or product change: take the recommended choice and record it under "Decisions" in this file.

## Current state
- Started 2026-12-02.
- Ledger: `w10-ledger.md` in the scratchpad.

## Done (2026-12-02)

**Wave 10 is DONE.** Merged: network, battery, permissions, storage, a11y. Docs 22a8de9d.

**Gates:**
- `pnpm -r test`: 0 failures. Typecheck: 0. Release: 112/0.
- Harness: 0 failures and 0 stubcalls in every module.

| Module | Tests |
|---|---|
| inflow | 1007 |
| strongroom | 699 |
| deputy | 494 |
| design | 328 |
| halo | 274 |
| ai-hub | 188 |
| open-tunnel | 152 |
| notch | 144 |
| clipboard | 118 |
| netlens | 111 |
| nexus-links | 76 |
| pdf-scan | 59 |
| store | 51 |
| audio | 34 |
| client | 14 |
| place | 6 |

**Most important fixes:**
- **AI hub and Deputy:** a redirect could re-send prompts and screens to another host.
- **Nexus:**
  - Deleted text stayed recoverable in library.db.
  - Place reminders could never be allowed.
- **Inflow:** the recents thumbnail showed data that should stay behind its fingerprint lock.
- **Store:**
  - The update worker had no timeout and retried a refused token.
  - It sent the phone model and followed redirects.
- **Strongroom:** the sync job ran forever after sync was off.
- **TunnelWall:** the traffic meter ran every second in the background.
- **HomeNet:** three permissions were unused.
- **UI (VoiceOver and Urdu):** controls inside rows could not be reached with VoiceOver, and the QR code and crop handles were mirrored on Urdu phones.
- **New tests that pin behaviour:**
  - each app's host set;
  - each app's permission set;
  - accessibility.

**Merge notes:**
- The Store's UpdateCheckWorker had a conflict between battery and network. The merged version keeps both.
- The Nexus INTERNET line in AGENTS.md was reconciled.
- The `test` lists in three package.json files were joined.

**Next: Wave 11, release readiness for 2.0.0:**
- upgrade and migration tests per app, from older released versions;
- cross-app flow tests;
- plain-words 2.0.0 release notes per app;
- a release-tool dry run with no upload.
