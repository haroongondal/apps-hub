# Wave 7: handoff (JVM test-and-fix sweep)

The owner's standing instruction on 2026-12-02, while away all day:
- Start the next phase once the previous one is tested and fixed.
- Write the handoff before the context fills.
- Test the apps in the JVM for the features built, the improvements and the bug fixes.
- When nothing is left to build, test existing features in the JVM, find bugs and fix them.
- Take the recommended choice instead of waiting for the owner.

Every buildable idea from round 3 is done (Waves 1-6), so Wave 7 is a test-and-fix sweep. The branch is `wave-7`, cut from `wave-6` at 8747b63d.

## Harness fixes (done)
- `tools/jvmcheck` (88568d83) now loads module resources and the module's own `systemProperty` fixture settings.
- The old "known baseline failures" were the harness, not the apps:
  - strongroom-vault 53 failures, now 295/0;
  - design-media 89 failures, now 304/0;
  - netlens-core 1 failure, the network probe test, which this container's blocked network fails.
- Baseline for every module: `w7-baseline.txt` in the scratchpad, copied below when ready.

## Method (per app, one builder each, worktree `/home/user/apps-hub-wt/w7-<app>`, branch `w7/<app>`)
1. Read the app's AGENTS.md paragraph, its handoff and the Wave 1-6 notes for it.
2. List its features and its pure logic: `core/` and anything the harness compiles.
3. Write JVM tests (and TS tests where the logic is TS) for:
   - features that have no tests;
   - edge cases: empty, huge, unicode, Urdu or Arabic, time zones, DST, clock changes, malformed input;
   - privacy rules that can be tested in pure code.
4. A failing test that shows a real bug: fix it minimally, in its own commit with the test.
   - A test that is wrong is corrected.
   - Behaviour that is intended stays, recorded as a ruling.
5. Do not refactor, and do not move Android code to make it testable unless the fix needs it.
6. Report: new tests, bugs found and fixed, and anything that needs the phone or the Mac.

## Batches
- **A:** inflow, deputy, strongroom, halo (+ notch-island), netlens, open-tunnel.
- **B:** clipboard, pdf-editor-mobile modules (nexus-links, audio-chunks, pdf-scan), design-media, ai-hub, store.

## After each batch
1. Review every bug-fix commit with a code reviewer, and with a security reviewer where it touches privacy.
2. Fix what the reviews find.
3. Merge.
4. Run the harness on every touched module.
5. Run `pnpm -r test`, typecheck and the release tests.

## Current state
- Branch made, harness committed, baseline running.
- Ledger: `w7-ledger.md` in the session scratchpad.

**Resume:** for each `w7/<app>` branch with commits that are not merged, review them, then merge. Then start the next batch.

## Baseline (wave-6 tip, fixed harness, 2026-12-02)

| Module | Kotlin main / test files | Compiled main / test | Result |
|---|---|---|---|
| `apps/ai-hub/modules/ai-hub-core/android ` | 24 / 15 | 15 / 13 | 163 tests, 0 failed |
| `apps/clipboard/modules/clipboard-core/android ` | 22 / 12 | 12 / 10 | 71 tests, 0 failed |
| `apps/deputy/modules/deputy-agent/android ` | 59 / 41 | 20 / 18 | 156 tests, 0 failed |
| `apps/design-editor-mobile/modules/design-media/android ` | 78 / 50 | 40 / 44 | 304 tests, 0 failed |
| `apps/halo/modules/halo-engine/android ` | 104 / 38 | 72 / 35 | 230 tests, 0 failed |
| `apps/halo/modules/notch-island/android ` | 35 / 16 | 16 / 16 | 131 tests, 0 failed |
| `apps/inflow/modules/inflow-core/android ` | 131 / 104 | 58 / 58 | 616 tests, 0 failed |
| `apps/netlens/modules/netlens-core/android ` | 20 / 15 | 6 / 5 | 39 tests, 1 failed |
| `apps/open_tunnel_vpn/modules/open-tunnel-native/android ` | 30 / 23 | 17 / 13 | 81 tests, 0 failed |
| `apps/pdf-editor-mobile/modules/audio-chunks/android ` | 11 / 5 | 5 / 5 | 32 tests, 0 failed |
| `apps/pdf-editor-mobile/modules/nexus-links/android ` | 10 / 6 | 3 / 3 | 52 tests, 0 failed |
| `apps/pdf-editor-mobile/modules/pdf-scan/android ` | 16 / 8 | 9 / 8 | 59 tests, 0 failed |
| `apps/pdf-editor-mobile/modules/place-reminders/android ` | 8 / 1 | 2 / 1 | 4 tests, 0 failed |
| `apps/store/modules/store-installer/android ` | 15 / 6 | 3 / 3 | 24 tests, 0 failed |
| `apps/strongroom/modules/strongroom-vault/android ` | 69 / 61 | 27 / 26 | 295 tests, 0 failed |
| `packages/ai-hub-client/android ` | 4 / 2 | 2 / 2 | 14 tests, 0 failed |
| `packages/text-ocr/android ` | 2 / 1 | 0 / 0 | 0 tests, 0 failed |

netlens-core: the one failure is DiagnosticProbesTest, which needs network.
text-ocr: nothing is pure Kotlin.

**Batch A started:** inflow, deputy, strongroom, halo, netlens, tunnelwall.

## Progress (2026-12-02)

**Harness:**
- The drop list now starts clean on every run (544ad5c8). Before this, a stale shared cache had left out TunnelWall's KillSwitch and FirewallContract tests.
- The harness now has bcprov, zxing, coroutines and angus-mail, plus the ai-hub-client core (68d767e2).
- More of each module now runs on the wave-7 base:

| Module | Before | Now |
|---|---|---|
| deputy-agent | 156 | 323/0 |
| strongroom-vault | 295 | 649/0 |
| inflow-core | 616 | 723/0 |

**Merged:**
- **netlens:**
  - Bugs fixed: an address-like hostname in the export; emoji splits; alert names with no letter; the HomeRulesTest compile error.
  - "This is mine" now lasts 30 days from the tap (`acknowledgedAt`).
  - Hard rule 2: an ENETUNREACH ConnectException no longer counts as alive.
- **tunnelwall:**
  - Bugs fixed: relay ranking, with a recent connect also counted as answered; NaN fitness; bad CSV rows; the `remote` line port; base64 surrogates.
  - Auto-select moves on to the next relay after a start failure.

**In review or follow-up:**
- **inflow:** 6 bugs fixed; follow-up for the remaining emoji cuts, the OTP re-sweep, dose dedupe across time zone changes, and BISP/Jeeto scam texts.
- **halo:** 8 bugs fixed; follow-up for the peek on the lock screen, bidi characters in Notch text, and duplicate themes on import.
- **deputy:** 9 bugs fixed; in security review.
- **strongroom:** 7 bugs fixed, including the Wave 6 picture scan that always failed (immutable bitmap); in security review.

**Batch A is DONE and merged (2026-12-02):** inflow, deputy, strongroom, halo, netlens and tunnelwall, plus aihub from batch B.
- Every bug-fix set got a code or security review, and every finding was fixed before merge.
- Gates on wave-7: `pnpm -r test` exit 0, typecheck exit 0, release 74/0.
- Harness results:

| Module | Result |
|---|---|
| inflow-core | 749/0 |
| deputy-agent | 459/0 |
| strongroom-vault | 684/0 |
| halo-engine | 261/0 |
| notch-island | 142/0 |
| netlens-core | 60/0 |
| open-tunnel-native | 124/0 |
| ai-hub-core | 183/0 |

Notable bugs found and fixed in batch A:
- **Deputy:** gate words hidden by joiners, and hidden tag characters in imports. Both were found by review of the fixes.
- **Inflow:** OTPs stated in looser forms reached the AI and Nexus.
- **Strongroom:** the Wave 6 picture scan always failed.
- **HomeNet:** ENETUNREACH was counted as alive.
- **Halo/Notch:** the per-channel lock-screen setting was ignored.
- **AI hub:** one bad key character broke every call; a deep request crashed the hub; Strongroom test builds were not refused.

**Batch B in progress:**
- design: review minors being fixed.
- store: invariant review fixes being made.
- nexus: in security review.
- clipboard: builder still running.

## Done (2026-12-02)

**Wave 7 is DONE.**
- All 11 apps are swept, reviewed, fixed and merged: inflow, deputy, strongroom, halo, netlens, tunnelwall, clipboard, nexus, design, aihub and store.
- The docs pass is f26e28dc.
- Gates on wave-7:
  - `pnpm -r test`: exit 0.
  - typecheck: exit 0.
  - release: 75/0.

Final harness, every module, 0 failures:

| Module | Tests |
|---|---|
| ai-hub-core | 183 |
| clipboard-core | 102 |
| deputy-agent | 459 |
| design-media | 310 |
| halo-engine | 261 |
| notch-island | 142 |
| inflow-core | 749 |
| netlens-core | 60 |
| open-tunnel-native | 124 |
| audio-chunks | 34 |
| nexus-links | 54 |
| pdf-scan | 59 |
| place-reminders | 4 |
| store-installer | 40 |
| strongroom-vault | 684 |
| ai-hub-client | 14 |

Roughly 80 bugs were fixed in this wave. The ones that matter most:
- OTPs reaching the AI or other apps: Inflow, Clipboard and Nexus.
- Prompt fences that could be forged: Nexus now uses random-nonce fences.
- Gate words that a fix had hidden: Deputy, found by review.
- The Wave 6 picture scan, which always failed: Strongroom.
- ENETUNREACH counted as alive: HomeNet hard rule 2.
- The channel lock-screen setting ignored: Notch.
- Crash and lock-up bugs in AI hub, Design Editor and the Store.

**Not compiled here:** all the Android-only files each area lists in its commits. They need the Mac Gradle gates. Phone checks are in "Wave 7 (NOT RUN)".

**Next:** Wave 8 sweeps the parts that are not Android:
- Sieve;
- the Strongroom extension;
- Autonomous Browsing;
- the PDF engine;
- app-link-contract and autopilot-contract consistency;
- packages/ui;
- tools/vault-api.
