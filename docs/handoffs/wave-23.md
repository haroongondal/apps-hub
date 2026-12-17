# Wave 23: handoff (the last wave: screen accessibility and copy, a second deeper pass on Nexus, TunnelWall and Clipboard, TunnelWall's WireGuard block, and the summary of Waves 17 to 23)

**The automatic wave series stops after this wave, by the owner's decision.** Wave 23 is the last wave of the test-and-fix series. No session starts a Wave 24 on its own; further work starts only when the owner asks for it.

This wave follows the owner's standing instruction of 2026-12-02, for the last time:
- test the existing apps and their features, find bugs and fix them (no new features, no "Later ideas");
- take the recommended choice instead of waiting for the owner, and record it here;
- hand off before context runs out;
- pause at usage limits.

Branch `wave-23` was cut from `wave-22` at 1bb80d45.

## Start here (a fresh session)
1. If the repo is not already present, attach `apps-hub-waves.bundle` and run `git fetch <bundle> 'refs/heads/*:refs/heads/*'`. Then create worktree `wave-23` with `git worktree add /home/user/apps-hub-wt/wave-23 wave-23`.
2. Install: `pnpm install --frozen-lockfile --ignore-scripts`.
3. Set up the harness: copy `tools/jvmcheck/` to `/home/user/jvmcheck/`, then read `tools/jvmcheck/README.md`.
   - `run.sh` runs the pure-Kotlin JVM tests (with the JDBC SQLite driver).
   - `gate.sh --all <repo>` compile-checks all 28 Android projects.
   - Both need Maven Central, which is reachable; Google Maven is blocked.
4. Read `docs/handoffs/wave-21.md` and `wave-22.md` for the method and the most recent fixes.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Before every agent launch, every merge batch and every phase boundary, call `get_session` with no id and read `external_metadata.rate_limit_info`.
- Continue only while `status` is "allowed" and `isUsingOverage` is false. An absent field counts as allowed.
- If `status` is "allowed_warning" or "rejected", or `isUsingOverage` is true (five_hour or seven_day):
  - launch nothing new and stop the running agents;
  - record the state below;
  - schedule `send_later` for `resetsAt` plus 5 minutes, with the message "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.

## Rules (same as Waves 7-22)
- Builders work only in `/home/user/apps-hub-wt/w23-<part>` on branch `w23/<part>`. The lead merges `--no-ff` into `wave-23`.
- Commits are authored by Haroon Mukhtar, with no Co-Authored-By, "Generated with" or Claude lines.
- The lockfile stays unchanged. No new repo dependencies. A test-only library may be added to the cloud harness (`tools/jvmcheck`), never to an app's build.
- No push, PR, release, deploy, phone, adb, Electron run or real Chrome e2e.
- Never use `git stash`; it is shared by all worktrees. Commit small and often.
- Every fix gets its own commit with the test that shows the bug.
- Run `gate.sh` (errors=0) and `run.sh` after any Kotlin change.
- Mutants are never committed: mutate in a scratch worktree (`w23-mut-scratch`), reset it after each run.
- Reviews:
  - security review for anything touching privacy, secrets, the Deputy gate, Black out, autofill, the vault, the kill switch or the Store's release path;
  - code review for the rest.
- Merge conflicts in a package.json `test` list: take the union of both sides, then check every listed file exists.
- After all merges:
  - run `pnpm -r --workspace-concurrency=2 --no-bail test`, `pnpm typecheck` and `node --test tools/release/src/__tests__/*.test.ts`;
  - run `gate.sh --all` and run.sh on every module, in sequence, to avoid running out of memory;
  - do a docs pass (AGENTS.md stays in the present tense, with no Wave history, and the "## Android permissions" format is kept exactly);
  - add a phone-checks section if needed, close this handoff and make a bundle.

## Parts (one builder each)
- **a11y-copy:** every React Native screen in `apps/*/` and the Electron and extension HTML.
  - Interactive elements (`Pressable`, `TouchableOpacity`, `TouchableHighlight`, `Switch`, buttons in HTML) have an accessibility label (or visible text the reader takes) and a role; touch targets are at least 44 pt (48 dp in `packages/ui`) or carry `hitSlop`.
  - Colours and fonts come only through `@apps-hub/ui` tokens (no hex, `rgb()` or named colours and no `fontFamily` in an app's screens or HTML, outside documented exceptions such as the visualizer's own palette or a canvas a person paints on).
  - Copy rules from AGENTS.md: sentence case, active voice, errors say what happened and how to fix it, no emoji icons, no ALL-CAPS labels.
  - A static check, `node --test` over the source (`packages/ui/src/__tests__/screens-static.test.ts`), fails on every violation it can detect, with a short allow list for the reviewed exceptions, each with its reason. Fix what it finds.
- **second-pass:** a deeper second state-machine and mutation pass over the three apps with the most bugs in Waves 17 to 22: Nexus (`knowledge-core`, `library-core`, the app glue in `apps/pdf-editor-mobile/src/nexus`), TunnelWall (`open-tunnel-core`, the native service's decision code) and Clipboard (`clipboard-core` Kotlin and its screens' helpers).
  - Longer runs (several times the earlier seeds and steps), more interleavings (two callers, a tap during a background step, a switch flipped mid-run), and process death at every step (state rebuilt only from what was stored).
  - The same hand-run mutation pass as Waves 19 to 22 over the guards these runs reach.
- **wireguard-block:** TunnelWall's open item from Wave 17 (Decision 5): when the WireGuard engine goes down on its own while the kill switch is armed, raise the block exactly as for OpenVPN. Test it through the real service decision code (the same seam the OpenVPN drop uses), not a copy.
- **final-summary:** `docs/handoffs/waves-17-23-summary.md` for the owner:
  - what each wave from 17 to 23 tested, and every bug fixed, one plain line each with its commit id;
  - what cloud testing does NOT cover (the phone, the Mac Gradle and Xcode gates, Electron, deployed Workers);
  - the owner's to-dos, in order.
- **w22-review-fixes** (only if an independent review of Wave 22's fixes sends findings): fix confirmed ones on `w23/w22-review-fixes`, each with a failing test.
- **w23-review-fixes** (only if a review of Wave 23 sends findings after the report): the same, on `w23/w23-review-fixes`.

The state-machine and property tests are deterministic, seeded and fast (under about 10 s per suite), like Waves 17 to 22: random data and sequences, invariants checked after every step, the seed and the failing case printed. Each oracle is checked by mutating the code under test and seeing the suite fail.

## Current state
- 2026-12-03: plan written; usage "allowed" (five_hour, no overage).
- 2026-12-03: the independent review of Wave 22 found 260843d9, 6946b81c and the InflowMigration extraction 7a5a975d clean, and sent three findings and a nit, fixed on `w23/w22-review-fixes` (merged e697585b), each with a test that fails without it:
  - 515ec0e9 (release tool, `schemas.ts`): Inflow's schema version was read only from `InflowMigration.kt`, which builds before 7a5a975d do not have, so every rollback to such a build was refused with a wrong hint to pass `--accept-newer-data`. Where that file is absent, the version is now read where those builds kept it (`SqlItemStore.kt`). Tested on a made-up history and on the real commit before 7a5a975d (version 12, ok).
  - 7057f1d1 (Design Editor, `media-core` `budget.ts`): with a measured correction over 2 (the Mac does not clamp it), one bps of room no longer covered the rounded video rate, so the length a "too long" refusal named could be refused again. The room is now the correction itself when that is over 1. A pinned case (the reviewer's exact numbers named 3,226 s and planned here; another case named 7,811 s and was refused) and 60,000 random sources with corrections up to 5.5.
  - 55372331 (Design Editor Mac, `media.js`): a Normalize job's loudness measure (a whole-file decode) was not the job's child, so a cancel did not stop it and the next job waited behind it; a job cancelled before the measure still started it. The measure is now registered like an encode and never starts for a cancelled job. Tested with the fake FFmpeg (a measure that never ends by itself).
  - 64f86731 (the nit): `publish`'s cancel check before the move is removed; `runJob` checks just before it with no wait between the two.
- 2026-12-03: **Wave 23 is DONE, and with it the automatic wave series.** Every part is merged into `wave-23`; the usage check was "allowed" (five_hour, no overage) at every phase, merge and launch, so no pause was needed.

## Results (closed 2026-12-03)
Every part is merged into wave-23 with `--no-ff`, with no conflicts.

| Part | Merge | What it added |
|---|---|---|
| w22-review-fixes | e697585b | The Wave 22 review's three findings and its nit (above). |
| wireguard-block | 0f0d110f | The WireGuard fix (below). 0ac55ac8: the service's RELEASE asks one decision, `KillSwitch.onRelease`, which `KillSwitchServiceStateMachineTest` now calls; the state machine adds WireGuard sessions that start up or fail, go down by themselves, lose their slot, or stop on request (4,000 seeds). `KillSwitchWiringTest` pins the service and engine lines to the decisions. |
| second-pass | a3ad14bc | Two fixes (below). Nexus (4dc233e8): `queue-sm.test.ts` also kills the process at any statement and reopens the Library and Knowledge, with two callers and switches flipped mid-run (100 seeds x 400 steps, 465 deaths); no bug. TunnelWall (373fa6d9, ac9dd3da): `store-sm.test.ts` runs the relay memory and node cache on the phone's driver over a fake expo-sqlite whose statements are async and whose transactions are expo's own, with overlapping writes and a death at any statement (300 seeds x 120 steps). Clipboard (f3859098): `ClipImageDeathStateMachineTest` (3,000 seeds) kills the process at every step of saving an image clip. HomeNet's device store already serializes its transactions, so it has no such bug. |
| a11y-copy | 67a2d786 | Five fixes (below). `packages/ui/src/__tests__/screens-static.test.ts` (e443b63c, adf39cc4) reads every React Native screen in `apps/*/`, the Electron pages (Design Editor's media window, the two editor engines), the extension pages (Sieve, Strongroom for Chrome) and Autonomous Browsing's renderer, and fails on: a pressable with no role or nothing to read; a switch or text field with no label; a fixed tap target under 44 dp without hitSlop; a page button with no name or field with no label; a button that stays down without aria-pressed; a page people see without the tokens and a data-brand; a colour or font not taken from `@apps-hub/ui` tokens; an emoji, an ALL-CAPS label or an uppercase transform; and an error that says nothing ("Unknown error"). Ten reviewed exceptions are listed with their reasons, and one that no longer matches fails. About 0.8 s. |
| final-summary | 1c47d07c | `docs/handoffs/waves-17-23-summary.md`: what each wave tested, every bug fixed with its commit, what cloud testing does not cover, and the owner's to-dos in order. |
| gate-fixes | 603a07f0 | 7d853329: the release tool type-checks again (below). |

### Bugs fixed (each in its own commit, with a test that fails without it)
- Release tool 515ec0e9, Design Editor 7057f1d1 and Design Editor (Mac) 55372331: the Wave 22 review's findings (above).
- TunnelWall e256913e (`WireGuardEngine.kt`, `KillSwitch.kt`, `OpenTunnelVpnService.kt`): a WireGuard tunnel that went down by itself (GoBackend's VpnService ended) posted DISCONNECTED and no RELEASE, so with the kill switch armed no block was raised, unlike an OpenVPN drop (Wave 17, Decision 5). After it was up and when not stopped on request, it now sends RELEASE with its own engine session, revoked when VPN consent is gone, and the service applies the same `KillSwitch.onRelease` as for OpenVPN. Engine sessions come from one shared counter, so a late release from a replaced engine of either kind is ignored.
- TunnelWall 373fa6d9 (`src/data/sqlite-driver.ts`): expo-sqlite's `withTransactionAsync` is not exclusive, and App.tsx starts writes without waiting (a drop's relay failure, then a list refresh, then the next relay's success). Two transactions overlapped: the second BEGIN failed, and its ROLLBACK undid the first one's writes. The driver now runs transactions one at a time; a failed one does not hold up the next (ac9dd3da).
- Clipboard f3859098 (`ClipStore.kt`, `ImageClip.kt`): a process death between saving an image clip's row and moving its picture into place left a row with no file, shown as a broken clip forever. The sweep deletes such rows, but never one still being written (marked under the store's lock).
- Design Editor (Mac) 5ead82c6 (`media-ui.js`, `media.html`): the media tools list showed the chosen tool only by colour; the tool buttons now carry aria-pressed.
- Design Editor 7550abaf (`design-editor-engine` `app.js`): Bold, Italic, Underline and the alignments showed whether they were on only by colour; they now carry aria-pressed.
- Design Editor ce1d0230 (`app.js`, `touch.js`, both pages): the side rail showed the open panel only by colour, on the Mac and on the phone (where Done left no trace); the rail tabs now carry aria-pressed through one `markRail`.
- Nexus 26dba265 (`app/editor.tsx`, `src/editor/bridge.ts`): a PDF that would not open showed the parser's message or "Unknown error". It now says the file couldn't be opened as a PDF and to check it in another app, or to remove the password from a locked one.
- Autonomous Browsing 678710e9 (`ThreadView.tsx`): the field that names a recorded automation had only a placeholder, and a failed save was not read out. The field is labelled and the failure is an alert.

Checked and not a bug:
- The React Native screens already passed the role, label, switch, text field and tap target rules; Sieve's and Strongroom for Chrome's pages already said their state (aria-selected, aria-current, aria-pressed, aria-sort).
- "Something went wrong" is used only as a notice or alert title above text that says what happened and what to do; it stays.
- The reviewer's exact budget case for 7057f1d1 (3090 x 2162, correction 3.915) named a length that planned here; another case found by fuzzing (7,811 s) was refused before the fix and is pinned instead.

### Mutation pass
Each mutant flipped one condition in `w23-mut-scratch` (or a part worktree while building) and was never committed. 38 mutants were run, and three oracle checks (the fakes commit instead of rolling back on death, or the restart skips recovery). 36 were killed by the suites, 2 by new tests (ac9dd3da kills `st-wedge`; adf39cc4 kills `html-no-tokens`, a page that builds its controls in script), each checked by re-applying its mutant; none is equivalent. The three oracle checks fail as they should.

| Part | Mutants | Killed | New test |
|---|---|---|---|
| wireguard-block (no release, ignore stopping, ignore up, release staleness, revoked) | 6 | 6 | 0 |
| second-pass, TunnelWall driver (no serializing, a wedged chain, expo's transaction called directly) | 3 | 2 | 1 |
| second-pass, Nexus (recover generation, switch-off epoch, wipe of read marks) | 3 | 3 | 0 |
| second-pass, Clipboard (thumbnail counts, no writing mark, expired only) | 3 | 3 | 0 |
| a11y-copy (the five fixes reverted, and one rule broken at a time in a screen, page or stylesheet) | 23 | 22 | 1 |

### Gates on wave-23
- First run: `pnpm typecheck` failed in `tools/release` (515ec0e9 read `formerly` through a ternary TypeScript does not narrow); fixed by 7d853329 (merge 603a07f0, no behaviour change). After the fix:
- `pnpm -r --workspace-concurrency=2 --no-bail --config.verify-deps-before-run=false test`: exit 0. Node tests 4660 pass, 0 fail (Wave 22: 4640). Autonomous Browsing vitest 663 pass in 35 files (Wave 22: 661 in 34).
- `pnpm typecheck`: exit 0.
- Release tests: 128/0 (Wave 22: 126).
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, run one module at a time: 17 modules, 4185 tests (Wave 22: 4179; the new `ClipImageDeathStateMachineTest` and the kill switch wiring and unit tests), 0 failures, 0 errors, stubcalls=0 in every module. No Kotlin changed after this run.

Phone checks: "Wave 23 (NOT RUN, after a release)" in `phone-checks.md`. AGENTS.md: the TunnelWall kill switch now names a WireGuard tunnel's own end as a drop, and the Shared UI section names the static check.

## Decisions taken
1. This phase-lead session had no Agent tool. The lead built each part itself, one at a time, and every review was a self-review: security review for the kill switch and the release path; code review for the rest.
2. TunnelWall: a WireGuard tunnel that goes down by itself counts as revoked only when `VpnService.prepare` says consent is gone; if that check throws, it counts as not revoked, so the block is held rather than lifted.
3. TunnelWall: transactions are serialized in the driver (`serialTransactions`), not in each store, so every store on it is covered.
4. Clipboard: a broken image row is deleted at the next sweep, not at start-up, so a row still being written is never touched.
5. Design Editor: a button that stays down says so with aria-pressed; Lock keeps its state in its label (Lock or Unlock).
6. Autonomous Browsing keeps its own design system (its tokens, IBM Plex, uppercase small labels): it is not a brand in `packages/ui`, so the static check holds it to names and labels only. Moving it onto `@apps-hub/ui` would be a feature.
7. The static check's colour exceptions are colours that are not UI chrome: the QR code, the Notch preview, the owner's own palette and its placeholder, PDF paper and ink (and Helvetica, the font the edit is saved in), YouTube's own page, and the editor rail and toast on `--ink`, which stays dark because the editor pages pin the light theme (rail text 9.9:1).
8. The reviewer's exact budget case did not reproduce; a case that did is pinned (see 7057f1d1).

## Next
- **The automatic wave series has stopped, by the owner's decision.** No session starts a Wave 24 on its own. Further work starts only when the owner asks for it.
- The owner's to-dos are in `docs/handoffs/waves-17-23-summary.md`, in order: deploy `tools/store-api` and run its checks; paste the Strongroom Unicode License v3 text; run the Mac Gradle gates and `pnpm run doctor`; run the phone checks for Waves 4 to 23; release each app at 2.0.0; deploy `tools/vault-api`; rotate the AI Gateway key.
- If an independent review of Wave 23 sends findings, fix them on `w23/w23-review-fixes`, each with a test that fails without it.
