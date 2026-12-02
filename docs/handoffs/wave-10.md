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
