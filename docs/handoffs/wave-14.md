# Wave 14: handoff (second test-and-fix sweep)

This continues the owner's standing instruction of 2026-12-02. The branch is `wave-14`, cut from `wave-13` at 3dfc594b. Wave 7 swept each app's privacy and edge rules. Wave 14 sweeps the feature areas Wave 7 did not reach, by the same method.

New in this wave: after any Kotlin change, `/home/user/jvmcheck/gate.sh <module>/android` (or `--all`) must report errors=0.

## Areas, per app
**Batch A**
- **inflow:** Gmail IMAP sync state (UIDs, folders, reconnect, cursor); ledger categories and the report SQL; the Ask AI context builder (limits, ordering); scheduling of the digest and keep-alive; Health Connect daily totals; lock grace.
- **deputy:** the agent loop's step planning and limits; accessibility tree to screen text; route memory; cost limits and token accounting; the run log.
- **nexus:**
  - Library search and ranking (FTS and vector fusion);
  - the pdf-scan pipeline maths;
  - the meeting service state;
  - graph extraction parsing;
  - Minutes map-reduce windows;
  - the CV and receipt parsers.
- **homenet:**
  - mDNS and SSDP parsing, and UPnP XML from the router dashboard (hostile XML, entities);
  - the wake-on-LAN magic packet;
  - escaping in the guest Wi-Fi QR string;
  - the device remotes.
- **strongroom:**
  - building the autofill dataset;
  - the password generator (entropy, character sets);
  - the CSV and Bitwarden-style import parsers;
  - the auto-lock timers.
- **halo:**
  - the audio-reactive maths (FFT bins, smoothing);
  - the theme engine;
  - the rule inputs;
  - the AOD layout decisions;
  - battery and charging lights.

**Batch B**
- **tunnelwall:** per-app firewall rules; the data-use reader; private DNS; country selection and the relay cache.
- **clipboard:** the bubble paste target; retention scheduling; search ranking.
- **design:** the design-editor-engine canvas (undo, layers, export); the reel render plan; the photo search index.
- **aihub:** the queue (heldUntil, fairness); parsing of Groq and Gemini replies, including streaming errors; cost and token counts per app.
- **store:** the install queue; the data on the health screen; the update list ordering.

## Rulings
- As in Wave 7, plus the compile gate.

## Current state
- Batch A started 2026-12-02.
- Ledger: `w14-ledger.md` in the scratchpad.

## Progress (2026-12-02)
- Merged: homenet, nexus (Urdu/Arabic search fold + library step 8), deputy, halo.
- Follow-ups running: strongroom (sync re-read keeps the vault unlocked), inflow (G3 retries, app-password message, empty month, week label, SearchText fold + migration).
- Batch B started: tunnelwall, clipboard, design, aihub, store.

## Done (2026-12-03)

**Wave 14 is DONE.** All 11 apps are swept, fixed and merged. Docs: 7ae83c33.

**Gates on wave-14:**
- `pnpm -r test`: 0 failures. Typecheck: 0. Release: 117/0.
- `gate.sh --all`: 28 projects, 0 errors.
- Harness: 0 failures and 0 stubcalls in every module.

| Module | Tests |
|---|---|
| inflow | 1036 |
| strongroom | 707 |
| deputy | 536 |
| design | 333 |
| halo | 287 |
| ai-hub | 199 |
| open-tunnel | 162 |
| notch | 144 |
| clipboard | 131 |
| netlens | 116 |
| store | 54 |

**Most important fixes:**
- **Clipboard:** image clips were never saved (a Wave 7 regression).
- **Strongroom:**
  - The vault never auto-locked while an entry with a code was open, or while syncs ran.
  - A Windows-1252 CSV changed passwords silently.
  - A repeat-password box in another frame skipped the domain check.
- **Deputy:**
  - Text from child nodes of blocked apps reached the model.
  - Cost caps could be bypassed when a reply had no usage.
- **AI hub:**
  - A cancelled request was re-sent and billed.
  - A 429 held the wrong service.
- **Inflow:** a late weekly report deleted the new week's report.
- **Halo:** a busy loop on the main thread.
- **TunnelWall:** a firewall rule moved to a reused UID.
- **Store:** Update all installed twice, or stalled.
- **Search (Nexus, Inflow, Clipboard):** Urdu and Arabic search folding is now shared, with a one-time refold (library step 8, Inflow v12).

**Next: Wave 15:**
- Race and staleness sweep of the RN screen logic and hooks across the apps.
- Second pass on Sieve, the Strongroom extension, Autonomous Browsing and the PDF engine.
