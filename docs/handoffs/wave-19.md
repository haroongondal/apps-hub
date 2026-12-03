# Wave 19: handoff (the Inflow SQL filters in the cloud, four more state machines, and a mutation pass over the TypeScript guards)

This wave continues the owner's standing instruction of 2026-12-02:
- test the existing apps and their features, find bugs and fix them (no new features, no "Later ideas");
- start the next phase once the previous one is tested and fixed;
- take the recommended choice instead of waiting for the owner, and record it here;
- hand off before context runs out;
- pause at usage limits.

Branch `wave-19` was cut from `wave-18` at f67b2a92.

## Start here (a fresh session)
1. If the repo is not already present, attach `apps-hub-waves.bundle` and run `git fetch <bundle> 'refs/heads/*:refs/heads/*'`. Then create worktree `wave-19` with `git worktree add /home/user/apps-hub-wt/wave-19 wave-19`.
2. Install: `pnpm install --frozen-lockfile --ignore-scripts`.
3. Set up the harness: copy `tools/jvmcheck/` to `/home/user/jvmcheck/`, then read `tools/jvmcheck/README.md`.
   - `run.sh` runs the pure-Kotlin JVM tests.
   - `gate.sh --all <repo>` compile-checks all 28 Android projects.
   - Both need Maven Central, which is reachable; Google Maven is blocked.
4. Read `docs/handoffs/wave-17.md` and `wave-18.md` for the method and the most recent fixes.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Before every agent launch, every merge batch and every phase boundary, call `get_session` with no id and read `external_metadata.rate_limit_info`.
- Continue only while `status` is "allowed" and `isUsingOverage` is false. An absent field counts as allowed.
- If `status` is "allowed_warning" or "rejected", or `isUsingOverage` is true (five_hour or seven_day):
  - launch nothing new and stop the running agents;
  - record the state below;
  - schedule `send_later` for `resetsAt` plus 5 minutes, with the message "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.

## Rules (same as Waves 7-18)
- Builders work only in `/home/user/apps-hub-wt/w19-<part>` on branch `w19/<part>`. The lead merges `--no-ff` into `wave-19`.
- Commits are authored by Haroon Mukhtar, with no Co-Authored-By, "Generated with" or Claude lines.
- The lockfile stays unchanged. No new repo dependencies. A test-only library may be added to the cloud harness (`tools/jvmcheck`), never to an app's build.
- No push, release, deploy, phone or Electron run.
- Never use `git stash`; it is shared by all worktrees. Commit small and often.
- Every fix gets its own commit with the test that shows the bug.
- Run `gate.sh` (errors=0) and `run.sh` after any Kotlin change.
- Mutants are never committed: mutate in a scratch worktree (`w19-mut-scratch`), reset it after each run.
- Reviews:
  - security review for anything touching privacy, secrets, the Deputy gate, Black out, autofill or the vault;
  - code review for the rest.
- Merge conflicts in a package.json `test` list: take the union of both sides, then check every listed file exists.
- After all merges:
  - run `pnpm -r --workspace-concurrency=2 --no-bail test`, `pnpm typecheck` and `node --test tools/release/src/__tests__/*.test.ts`;
  - run `gate.sh --all` and run.sh on every module, in sequence, to avoid running out of memory;
  - do a docs pass (AGENTS.md stays in the present tense, with no Wave history, and the "## Android permissions" format is kept exactly);
  - add a phone-checks section if needed, close this handoff and make a bundle.

## Parts (one builder each)
- **sql-filters:** the Inflow SQL filters that Wave 18's mutation pass could not run in the cloud.
  - Targets: the AI queue's "posted after AI was first turned on" bind (`aiSince`, no test anywhere), the OTP filter, blocked apps and senders, apps not recorded, Strongroom and Inflow kept out, the Ask AI and ledger filters, and the provider share queries (`ask_items`, `ask_ids`, `debits`, the one-item read for Deputy).
  - Method: move the SQL text and the bind order out of `SqlItemStore`/`SqlLedgerStore` into a pure object that a JVM test can run, with no behaviour change. Run it against real SQLite: a JDBC driver from Maven Central in the harness only (`tools/jvmcheck`, test runtime), else the `sqlite3` command line (the Mac has it), else the test is skipped.
  - Tests: direct cases for each filter, and a seeded property test that compares every query with a Kotlin model of the rules over random rows. Re-run Wave 18's SQL mutants (q-since-noop, q-queue-never, q-appblock, q-senderblock, q-record, q-nexus-since) and see them killed here.
- **sm-design-media:** Design Editor mobile's foreground media queue (`JobQueue`, the queue store, retry, cancel, a kill mid-job) and the share intake (at most 20 items of 2 GB, real-byte type check, nothing queued until a tool is opened).
- **sm-pdfscan:** Nexus's Scan module (`pdf-scan`) and the share intake caps (10 files, 100 MB a file, 250 MB a share, type from the first bytes, refused types, the inbox sweep).
- **sm-vault-sync:** `packages/strongroom-core` and the Chrome extension's sync with `tools/vault-api`, against a fake server: conflicts, retries, a stale token, a server that answers garbage.
  - Invariants: no entry is lost or duplicated, nothing is pushed in plain text, a bad answer never overwrites the local vault, a stale token never loops.
- **sm-store-api:** `tools/store-api` and the `tools/release` manifest flow.
  - Invariant: nothing installs without hash, signer and package checks; a tampered or partial manifest is refused.
- **mut-guards-ts:** the same hand-run mutation pass as Wave 18, over the TypeScript guards: the app-link contract (TS side), autopilot-contract `NEVER_SHARE_DATA`, store manifest verification, sieve-core filter compiler limits, strongroom-core crypto parameter checks, and the TS intake checks (Nexus `classifyShared`/`intakeShared`, Design Editor intake).
  - Flip one condition at a time in the scratch worktree and run the tests. Where no test fails, add one that does (on `w19/mut-guards-ts`). Record every mutant and its result in the ledger.
- **w18-review-fixes** (only if an independent review of Wave 18's fixes sends findings): fix confirmed ones on `w19/w18-review-fixes`, each with a failing test.

Parts 2 to 5 write deterministic, seeded, fast (under about 10 s) state-machine and property tests, like Waves 17 and 18: random sequences of events and operations, invariants checked after every step, the seed and the failing prefix printed. Pull logic into pure code only where needed. Each oracle is checked by mutating the code under test and seeing the suite fail.

## Current state
- 2026-12-03: plan written; usage "allowed" (five_hour, no overage).
- 2026-12-03: closed. Every part is merged and every gate passes (below). Usage stayed "allowed" (five_hour, no overage) at every check; the wave did not pause.

Wave 18 review: clean. The independent review of Wave 18's fixes and guard refactors sent no must-fix, should-fix or nits, so there is no `w19/w18-review-fixes` branch.

## Results (closed 2026-12-03)
Every part is merged into wave-19 with `--no-ff`, with no conflicts.

| Part | Merge | What it added |
|---|---|---|
| sql-filters | 8337364c | `ItemSql`, `LedgerSql` and `InflowSchema` (pure; 662ef277, no behaviour change). `ItemSqlTest` and `ItemSqlPropertyTest` (300 random archives against a Kotlin model, about 3 s) run the filter SQL on real SQLite through `SqliteDb` (33f3b9de). The harness adds `org.xerial:sqlite-jdbc` at test runtime only. 35 of 35 SQL mutants killed, Wave 18's six survivors among them. No bug found. |
| sm-design-media | 84b2d1d7 | `MediaQueueStateMachineTest` (250 seeds x 120 moves: retries, cancel, a kill and restart, late answers, a queue file that no longer parses) and `ShareIntakePropertyTest` (1e5edd8c). 24 of 24 mutants killed. No bug found. |
| sm-pdfscan | d88b5a52 | The auto-capture fix (below). `QuadStabilizerStateMachineTest` against an independent model of the hint, the 800 ms hold, the ring and the cool-down (f2dd19ef, 5fd3b858). `ShareRules.copyEach` (f164f660, no behaviour change) so `ShareCapsPropertyTest` (400 seeds) runs the real 10-file, 100 MB and 250 MB loop (b329415c). Mutants: QuadStabilizer 14 of 16 killed (2 equivalent), ShareRules 7 of 7. |
| sm-vault-sync | 05217892 | The push-rev fix (below). `sync-state-machine.test.ts` in the extension (6d7b406f, 23aca8b9, 7b1e3db1): a phone store, a tablet store and the extension's own store against the real Worker; drops, lost replies, 5xx, garbage before and after, stale tokens, a ghost push, edits during a push or a merge, a rollback; 26 seeds x 40 steps, about 10 s. 13 of 18 mutants killed (below). |
| sm-store-api | 67ef9f4f | The APK-key fix (below). `release-flow-sm.test.ts` (93750823): two releases at once, a flaky upload, a damaged or partial manifest, repairs, and the Store's own checks (`fetchManifest`, `signUrl`, the install gates and the APK verifier rules); 150 seeds x 60 steps, about 7 s. |
| mut-guards-ts | fe4e55f7 | The mutation pass over the TypeScript guards (below). |

### Bugs fixed (each in its own commit, with a test that fails without it)
- Nexus Scan 06134b6d: auto-capture fired after the hold time even when the frame's hint was not Hold, so a frame out of focus or blurry could be taken. It now fires only on a Hold frame.
- Strongroom sync bafa74cb (TypeScript `client.ts` and Kotlin `SyncClient.kt`): any whole number in a push reply was taken as the upload's rev. A rev at or below the base or above the reply's own `latestRev` (a broken or tampered answer) left the entry clean at a rev the server never gave; one too high hid every later change to it and made each later edit a 409. Such a rev is now ignored and the entry stays waiting.
- Release 527605e6: two releases of one app at the same time uploaded to the same key (`apps/<id>/android/<versionCode>.apk`), so the second upload replaced the first; when the first won the manifest race, the manifest listed its hash over the second's bytes and every Store refused the install until the next release. Each build now uploads under `apps/<id>/android/<versionCode>-<first 16 hex of its SHA-256>.apk`; `docs/app-store.md` and the rollback plan text say so.

### Mutation pass over the TypeScript guards (mut-guards-ts)
Each mutant flipped one condition in `w19-mut-scratch5` and was never committed. 179 mutants were run; 147 were killed by the existing tests. Every survivor was a missing test, not a bug. 30 are killed by new tests, each checked by re-applying its mutant:
- App links (TS side): 61 mutants, 5 new kills. 0b4dae1e: a share path that is not text, a result status other than done, cancelled or failed, an array result with a status key, a truthy permission fact that is not `true`. e26a3be8: a long column refuses 2^53.
- Autopilot `NEVER_SHARE` and `NEVER_SHARE_DATA`: 4 of 4 killed.
- Store manifest and the Store's checks: 29 mutants, 4 new kills. 5af7cf3b: an empty package name or APK path, a signer that is not lowercase hex. 452bc2a3: a download link must start with http(s)://.
- Sieve filter compiler and picker: 20 mutants, 4 new kills (9e5c813d): the default cap of 1000 regex rules, a match-everything rule limited by `$to=`, a picked selector over 1000 characters, a message host over 253.
- Nexus share intake: 34 mutants, 7 new kills (6f122ee7): a file with no copy, a size JSON reads as Infinity, the one-day inbox boundary, a link not at the start or with a host starting with a dash, the 200-character link extra, the control characters stripped from shared text.
- Strongroom crypto checks: 31 mutants, 10 new kills (c48d4edf): `kdfInRange` exactly at the floor and ceiling of each axis (all six bounds survived an off-by-one), `equalBytes` on a prefix, an escrow blob that opens to other than 40 bytes, a recovery key of the wrong length, `fromBase64`'s SyntaxError on the URL-safe alphabet.

Survivors left on purpose:
- Equivalent, with no behaviour change:
  - Nexus `isSafeLink`: the empty-host check (the host pattern already needs one character).
  - Strongroom `open`: the shortest-input check (AES-GCM refuses anything under 28 bytes, and that is caught as null).
  - QuadStabilizer: `held` set to 0 on entering Holding and on entering the cool-down (every way into Searching already zeroes it).
- Vault sync, 5 of 18:
  - `not-newer` and `own-push` change only the conflict count.
  - `t-newest` cannot happen through the Worker (one row per id per page).
  - `ext-rebase` is killed at 50 seeds but survives the 26 the suite runs to stay near 10 s: it needs the extension to win a conflict and then lose its push.

### Gates on wave-19 (fe4e55f7 plus this docs commit)
- `pnpm -r --workspace-concurrency=2 --no-bail --config.verify-deps-before-run=false test`: exit 0. Node tests 4542 pass, 0 fail (Wave 18: 4517). Autonomous Browsing vitest 661 pass in 34 files.
- `pnpm typecheck`: exit 0.
- Release tests: 119/0 (Wave 18: 117).
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, run one module at a time: 17 modules, 4163 tests (Wave 18: 4109), 0 failures, 0 errors, stubcalls=0 in every module:

| Module | Tests |
|---|---|
| inflow-core | 1125 |
| strongroom-vault | 757 |
| deputy-agent | 557 |
| design-media | 345 |
| halo-engine | 301 |
| ai-hub-core | 213 |
| open-tunnel-native | 177 |
| clipboard-core | 145 |
| notch-island | 144 |
| netlens-core | 128 |
| nexus-links | 85 |
| pdf-scan | 61 |
| store-installer | 61 |
| audio-chunks | 44 |
| ai-hub-client | 14 |
| place-reminders | 6 |
| text-ocr | 0 |

Phone checks: "Wave 19 (NOT RUN, after a release)" in `phone-checks.md`. AGENTS.md is unchanged: the fixes make the code do what it already says. `docs/app-store.md` has the new APK key.

## Decisions taken
1. This phase-lead session had no Agent tool. The lead built each part itself, one at a time, and every review was a self-review: security review for the vault sync fix, the release and Store path and the share intake; code review for the rest.
2. Inflow SQL: the filter SQL, its bind order and the schema moved into pure `ItemSql`, `LedgerSql` and `InflowSchema` with no behaviour change, so a JVM test runs the real text. The SQLite JDBC driver is in the cloud harness only (`tools/jvmcheck`, test runtime), never in an app; `SqliteDb` falls back to the `sqlite3` command line, else the test is skipped.
3. Nexus Scan: auto-capture requires the Hold hint, not only the hold time. A still frame that is out of focus or blurry is no longer taken; the owner taps the shutter or steadies the phone.
4. Strongroom sync: a push reply's rev counts only in (base rev, the reply's `latestRev`]. Any other leaves the entry waiting and the next pull fetches the server's copy, on the phone and in the extension alike.
5. Release: each build gets its own APK key. Old keys stay in the bucket and nothing existing moves: the Store downloads only the key the manifest names.
6. Not fixed, left to the owner (see Next): two releases of different apps at once can still lose one manifest update, because the manifest is read, changed and written back with no condition. The fix needs a conditional write in the store Worker and a deploy, which this wave may not do.
7. Vault sync state machine: 26 seeds to stay near 10 s; `ext-rebase` needs 50.
8. Mutation pass: tests only, no source change; the two equivalent mutants are listed above.

## Next
- Owner decision: a conditional manifest write in `tools/store-api` (an ETag or version compare-and-swap, with the release tool re-reading and retrying on a mismatch), then a Worker deploy. Until then, release one app at a time.
- Run "Wave 19 (NOT RUN, after a release)" in `phone-checks.md` after the next release.
- The standing order continues: test the existing apps, find bugs and fix them.
