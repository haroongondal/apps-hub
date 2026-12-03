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
