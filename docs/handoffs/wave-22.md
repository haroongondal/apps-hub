# Wave 22: handoff (on-device upgrades under random data, the apps' TypeScript glue, the Mac media runner's cancel race, and a mutation pass over what they touch)

This wave continues the owner's standing instruction of 2026-12-02:
- test the existing apps and their features, find bugs and fix them (no new features, no "Later ideas");
- start the next phase once the previous one is tested and fixed;
- take the recommended choice instead of waiting for the owner, and record it here;
- hand off before context runs out;
- pause at usage limits.

Branch `wave-22` was cut from `wave-21` at dba9ed28.

## Start here (a fresh session)
1. If the repo is not already present, attach `apps-hub-waves.bundle` and run `git fetch <bundle> 'refs/heads/*:refs/heads/*'`. Then create worktree `wave-22` with `git worktree add /home/user/apps-hub-wt/wave-22 wave-22`.
2. Install: `pnpm install --frozen-lockfile --ignore-scripts`.
3. Set up the harness: copy `tools/jvmcheck/` to `/home/user/jvmcheck/`, then read `tools/jvmcheck/README.md`.
   - `run.sh` runs the pure-Kotlin JVM tests (with the JDBC SQLite driver since Wave 19).
   - `gate.sh --all <repo>` compile-checks all 28 Android projects.
   - Both need Maven Central, which is reachable; Google Maven is blocked.
4. Read `docs/handoffs/wave-20.md` and `wave-21.md` for the method and the most recent fixes.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Before every agent launch, every merge batch and every phase boundary, call `get_session` with no id and read `external_metadata.rate_limit_info`.
- Continue only while `status` is "allowed" and `isUsingOverage` is false. An absent field counts as allowed.
- If `status` is "allowed_warning" or "rejected", or `isUsingOverage` is true (five_hour or seven_day):
  - launch nothing new and stop the running agents;
  - record the state below;
  - schedule `send_later` for `resetsAt` plus 5 minutes, with the message "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.

## Rules (same as Waves 7-21)
- Builders work only in `/home/user/apps-hub-wt/w22-<part>` on branch `w22/<part>`. The lead merges `--no-ff` into `wave-22`.
- Commits are authored by Haroon Mukhtar, with no Co-Authored-By, "Generated with" or Claude lines.
- The lockfile stays unchanged. No new repo dependencies. A test-only library may be added to the cloud harness (`tools/jvmcheck`), never to an app's build.
- No push, release, deploy, phone or Electron run.
- Never use `git stash`; it is shared by all worktrees. Commit small and often.
- Every fix gets its own commit with the test that shows the bug.
- Run `gate.sh` (errors=0) and `run.sh` after any Kotlin change.
- Mutants are never committed: mutate in a scratch worktree (`w22-mut-scratch`), reset it after each run.
- Reviews:
  - security review for anything touching privacy, secrets, the Deputy gate, Black out, autofill, the vault or the Store's release path;
  - code review for the rest.
- Merge conflicts in a package.json `test` list: take the union of both sides, then check every listed file exists.
- After all merges:
  - run `pnpm -r --workspace-concurrency=2 --no-bail test`, `pnpm typecheck` and `node --test tools/release/src/__tests__/*.test.ts`;
  - run `gate.sh --all` and run.sh on every module, in sequence, to avoid running out of memory;
  - do a docs pass (AGENTS.md stays in the present tense, with no Wave history, and the "## Android permissions" format is kept exactly);
  - add a phone-checks section if needed, close this handoff and make a bundle.

## Parts (one builder each)
Areas Waves 17 to 21 did not cover: what an app update does to the data already on the phone, the apps' own TypeScript glue, and the Mac runner left open by Wave 21.

- **migrations-pbt:** property tests of every on-device database and file-format upgrade, with random data:
  - Inflow's schema from each older version (0 to 11) to the current one, running the real migration SQL and the v5 and v6 code steps on SQLite through the harness (JDBC). SQLCipher itself is out of scope. Pull the upgrade out of `SqlItemStore.ensureSchema` into pure code over a small database port only as far as needed, behaviour unchanged.
  - Nexus `library.db`: the `library`, `scan` and `knowledge` tracks from every older combination, then the opening steps (`Library.open`, `ScanStore.open`, `Knowledge.open` with its embedding retag).
  - TunnelWall's `opentunnel.sqlite3` (node cache, settings, relay history) as older builds left it.
  - Clipboard's `clips.db` (version 1 to 2) and its stored settings.
  - AI hub's settings files (switches, models, usage, pending, call log, key health) as older builds wrote them.
  - Deputy's settings and repeating tasks (`deputy-settings`, the schedule history files, task export and import versions).
  - Strongroom: the vault store (version 1 to 2) and the entry and header JSON across the shapes older builds wrote, on both readers (`strongroom-core` and Kotlin) through seeded shared vectors.
  - Invariants: no row lost or duplicated; every privacy flag and switch keeps its value (an off switch never turns on, a kept-out or blocked item stays so); a migration interrupted at any step and run again ends in the same state as one that was never interrupted; a second run changes nothing.
- **app-glue:** seeded state machines for the React Native TypeScript glue in `apps/*/src` that has pure logic: Inflow `lockGrace` and the screens' state helpers, the Store screens' install and update helpers, Nexus's share intake screen state, Halo and Clipboard settings helpers, HomeNet `orderHomeWatch`. Pull out pure logic only where needed to test it, behaviour unchanged.
- **mac-cancel-race:** Wave 21 left the Design Editor Mac media runner's cancel race (a job cancelled during its final copy can still be published; a cancel between two size attempts starts one more) for a session that can run Electron. Reproduce and fix it with a fake Electron, as Wave 17's sm-desktop did; Electron is never launched.
- **mut-pass:** the same hand-run mutation pass as Waves 19 to 21 over the guards each part touches (the upgrade steps and their flags, the glue helpers' guards, the runner's cancel checks).
  - Flip one condition at a time in the scratch worktree and run the tests. Where no test fails, add one that does (on the part's branch or `w22/mut-pass`). Record every mutant and its result in the ledger.
- **w21-review-fixes** (only if an independent review of Wave 21's fixes sends findings): fix confirmed ones on `w22/w21-review-fixes`, each with a failing test.

The property and state-machine tests are deterministic, seeded and fast (under about 10 s per suite), like Waves 17 to 21: random data and sequences, invariants checked after every step, the seed and the failing case printed. Each oracle is checked by mutating the code under test and seeing the suite fail.

## Current state
- 2026-12-03: plan written; usage "allowed" (five_hour, no overage).
- 2026-12-03: closed. Every part is merged and every gate passes (below). Usage stayed "allowed" (five_hour, no overage) at every check; the wave did not pause.

Wave 21 review: the independent review found Wave 21's fixes clean except one finding, fixed on `w22/w21-review-fixes` (merged 112ca730) with a test that fails without it:
- 1f826a85 (Design Editor, `media-core` `budget.ts`): with the encoder's measured correction over 1, the "too long" length could sit just past a sound tier, so the length it named was planned at a lower sound rate and refused again. The length is now settled at the sound tier that length itself gets. The reviewer's case is pinned, 30,000 random sources check that the named length always plans, and the reviewer's fuzz script ran 300,000 cases with none bad.

## Results (closed 2026-12-03)
Every part is merged into wave-22 with `--no-ff`, with no conflicts. The plan's `mut-pass` branch is named `w22/mut-guards`.

| Part | Merge | What it added |
|---|---|---|
| w21-review-fixes | 112ca730 | The budget fix (above). |
| migrations-pbt | 8705f77f, d6a2e664 | No bug in the upgrades; one regression of this part's own extraction, caught by the end gates (below). Inflow (7a5a975d): the upgrade moved out of `SqlItemStore.ensureSchema` into `InflowMigration` over a small database port, behaviour unchanged; `InflowMigrationPropertyTest` runs the real SQL and the v5 and v6 code steps from every version 0 to 11 with random rows (180 seeds), stopped at any statement and run again (120). Nexus (f2f62d97): `library-upgrade-pbt.test.ts`, the `library`, `scan` and `knowledge` tracks from every older combination, killed at any call and reopened. TunnelWall (25287f6c): `database-upgrade-pbt.test.ts` (400 seeds). Clipboard (b3d604fe) and Strongroom's vault store (d948d7b9): version 1 to 2 with a stop at any step. Strongroom (036f6dae): `entry-shape-vectors.json`, 2,500 seeded entry and header shapes older and newer builds wrote, read by `strongroom-core` and Kotlin `EntryShapeVectorsTest`: 0 disagreements. AI hub (e7ed6b4e) and Deputy (3eb78f9e): every stored settings, schedule, history and task-export shape round trips or falls back; an off switch never reads on, an import is always off. |
| app-glue | f43babe4 | Two fixes (below). Seeded state machines: Inflow `lockGrace` (2fa95136, 3,000 seeds) and the to-do date and AI limit fields (fa84541b); Store row buttons and the mobile-data question (3fabdd51, b61ad768); Halo always-on themes and slots (2,000 seeds); Clipboard's screen helpers (cfa201f3); HomeNet `orderHomeWatch` (87badd3c, 1,500 seeds: native calls in order, never two at once, the screen on the newest answer that worked). |
| mac-cancel-race | cdc1106a | Two fixes (below). A fake `node:fs/promises` (rename, copy and stat hooks) and a steerable fake FFmpeg in `apps/design-editor/test/stubs`; `media-cancel.test.mjs` and a state machine of 150 queues (492ad29f) that cancel while queued, during a pass, between passes, between size attempts, during the move and during the cross-volume copy. It catches both bugs on the old code. Electron was never launched. |
| mut-guards | ff1eabd1 | f3b90b64: a job cancelled during the cross-volume copy never gives the file its real name (kills `pub-copy`). |

### Bugs fixed (each in its own commit, with a test that fails without it)
- Design Editor 1f826a85 (`media-core` `budget.ts`): the Wave 21 review finding above.
- Inflow 260843d9 (`src/lockGrace.ts`): a system picker or permission prompt that began while Inflow was already in the background reset the time away, so Inflow could come back unlocked however long it had been gone. Starting a prompt no longer touches the time Inflow left. Latent: no screen starts a prompt from the background today.
- Nexus 6946b81c (`src/nexus/share-intake.ts`): the start-up sweep kept a share inbox whose name dated it more than a day in the future (a clock set back after a share), so its copies stayed forever. Inboxes more than a day away from now in either direction are deleted.
- Design Editor (Mac) 9a5d6321 (`media.js`): a job cancelled while its result was being moved or copied into place was still published under its real name and shown as done. The runner checks for a cancel before the move, after the copy (the partial copy is removed) and after publishing (the file is deleted and the job reads cancelled).
- Release tool 4148c942 (`tools/release/src/schemas.ts`, found by the end gates): 7a5a975d moved Inflow's `SCHEMA_VERSION` into `InflowMigration.kt`, so the release schema check read no version for the Inflow archive and listed the new file as unregistered; a release would have stopped there. The registry now reads the version from `InflowMigration.kt` and keeps `SqlItemStore.kt` as the file that opens the database. The release suite's own tests are the failing test.
- Design Editor (Mac) 64938487 (`media.js`): a cancel between two size attempts, between the two x264 passes, or before the first pass started still started one more FFmpeg run and a retry. The loop and `runFfmpeg` now stop before spawning when the job is cancelled.

Checked and not a bug:
- Inflow's to-do date field: in a zone with daylight saving, editing a time in the repeated autumn hour shifts it by one hour. Pakistan has no daylight saving; not changed.
- Deputy's schedule history reads a RUNNING line with no run id as live; `started()` always names the run, so no such line is written.
- AI hub reads stored switches such as "TRUE" or `"false"` case-insensitively (kotlinx); the hub only writes plain booleans.
- Nexus's share screen: a second share that arrives while the owner is on Add for the first is discarded when that Add leaves the screen. It fails closed (nothing is added unasked); the owner shares again. The screen lifecycle was not extracted.

### Mutation pass
Each mutant flipped one condition in the scratch worktree `w22-mut-scratch` (or a part worktree while building) and was never committed. 43 mutants were run by script over the guards the parts touch: 40 were killed by the suites, 1 by a new test (f3b90b64, checked by re-applying it), and 2 are equivalent. While building migrations-pbt, each oracle was also checked by hand: Nexus's retag without `DELETE FROM kn_chunks` and with `embed_only` changed were killed; dropping `keep_item_tags` in the library step 2 rebuild survives and is equivalent (foreign keys are off during the DROP).

| Part | Mutants | Killed | New test | Equivalent |
|---|---|---|---|---|
| app-glue, Inflow (lock grace, due date, AI limit) | 10 | 9 | 0 | `lg-bg-noreset` (the lock is sticky and the next return to the app clears the time away) |
| app-glue, Nexus (inbox sweep, share payload) | 3 | 3 | 0 | none |
| app-glue, HomeNet `orderHomeWatch` | 4 | 4 | 0 | none (`ohw-tail` hangs the suite and is killed by the 120 s limit) |
| app-glue, Halo (themes and slots) | 6 | 6 | 0 | none |
| app-glue, Clipboard (to-do title, pause, picker, swipe) | 5 | 5 | 0 | none |
| app-glue, Store (row buttons, key check, mobile data) | 5 | 5 | 0 | none |
| mac-cancel-race (cancel checks, the partial copy) | 6 | 4 | 1 | `pub-pre` (the same check runs in `runJob` with no wait between the two) |
| Kotlin guards beside the stored-settings tests (AI hub Strongroom refusal and lookalike name, Deputy cost limit, imported task switch) | 4 | 4 | 0 | none |

### Gates on wave-22
- First run: `pnpm test` and the release tests failed in `tools/release` (3 schema registry tests), fixed by 4148c942 (above). After the fix:
- `pnpm -r --workspace-concurrency=2 --no-bail --config.verify-deps-before-run=false test`: exit 0. Node tests 4640 pass, 0 fail (Wave 21: 4611). Autonomous Browsing vitest 661 pass in 34 files.
- `pnpm typecheck`: exit 0.
- Release tests: 126/0 (Wave 21: 126).
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, run one module at a time: 17 modules, 4179 tests (Wave 21: 4167; the new `InflowMigrationPropertyTest`, `EntryShapeVectorsTest`, `StoredSettingsPropertyTest` and `StoredStatePropertyTest`), 0 failures, 0 errors, stubcalls=0 in every module. No Kotlin changed after this run.

Phone checks: "Wave 22 (NOT RUN, after a release)" in `phone-checks.md`.

## Decisions taken
1. This phase-lead session had no Agent tool. The lead built each part itself, one at a time, and every review was a self-review: security review for the Inflow lock and the Nexus share sweep; code review for the rest.
2. Inflow: starting a system picker or permission prompt never changes the time Inflow left; only a return to the app does.
3. Nexus: a share inbox dated more than a day from now in either direction is swept at start-up.
4. Design Editor (Mac): a job cancelled at any point before it reads done is never published under its real name; a file already published when the cancel lands is deleted and the job reads cancelled.
5. Inflow's upgrade code was moved into `InflowMigration` only as far as needed to test it on JDBC SQLite; SQLCipher itself stays out of the harness.
6. Not fixed, recorded above: the daylight-saving hour in Inflow's date field, the Deputy history line with no run id, and the Nexus share screen's second share during Add.
7. Mutation pass: the three equivalent mutants stay unkilled; no source change was made to kill them.
8. AGENTS.md is unchanged: each fix makes the code do what it already says (Inflow's lock judges the time away; Nexus deletes inboxes older than a day).

## Next
- Owner (from Wave 21, still open): deploy `tools/store-api` and check the manifest ETag and first-write behaviour.
- Run "Wave 22 (NOT RUN, after a release)" and the earlier waves' unrun checks in `phone-checks.md` after the next release.
- The standing order continues: test the existing apps, find bugs and fix them. Areas not yet covered by a property or state-machine pass: the Nexus share screen lifecycle, the Store screens beyond their pure helpers, and the Electron windows themselves (needs a session that can run Electron).
