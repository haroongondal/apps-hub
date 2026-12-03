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
