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
