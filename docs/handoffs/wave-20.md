# Wave 20: handoff (the Store manifest race, five more state machines, and a mutation pass over what they touch)

This wave continues the owner's standing instruction of 2026-12-02:
- test the existing apps and their features, find bugs and fix them (no new features, no "Later ideas");
- start the next phase once the previous one is tested and fixed;
- take the recommended choice instead of waiting for the owner, and record it here;
- hand off before context runs out;
- pause at usage limits.

Branch `wave-20` was cut from `wave-19` at 2c8b0bb0.

## Start here (a fresh session)
1. If the repo is not already present, attach `apps-hub-waves.bundle` and run `git fetch <bundle> 'refs/heads/*:refs/heads/*'`. Then create worktree `wave-20` with `git worktree add /home/user/apps-hub-wt/wave-20 wave-20`.
2. Install: `pnpm install --frozen-lockfile --ignore-scripts`.
3. Set up the harness: copy `tools/jvmcheck/` to `/home/user/jvmcheck/`, then read `tools/jvmcheck/README.md`.
   - `run.sh` runs the pure-Kotlin JVM tests.
   - `gate.sh --all <repo>` compile-checks all 28 Android projects.
   - Both need Maven Central, which is reachable; Google Maven is blocked.
4. Read `docs/handoffs/wave-18.md` and `wave-19.md` for the method and the most recent fixes.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Before every agent launch, every merge batch and every phase boundary, call `get_session` with no id and read `external_metadata.rate_limit_info`.
- Continue only while `status` is "allowed" and `isUsingOverage` is false. An absent field counts as allowed.
- If `status` is "allowed_warning" or "rejected", or `isUsingOverage` is true (five_hour or seven_day):
  - launch nothing new and stop the running agents;
  - record the state below;
  - schedule `send_later` for `resetsAt` plus 5 minutes, with the message "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.

## Rules (same as Waves 7-19)
- Builders work only in `/home/user/apps-hub-wt/w20-<part>` on branch `w20/<part>`. The lead merges `--no-ff` into `wave-20`.
- Commits are authored by Haroon Mukhtar, with no Co-Authored-By, "Generated with" or Claude lines.
- The lockfile stays unchanged. No new repo dependencies. A test-only library may be added to the cloud harness (`tools/jvmcheck`), never to an app's build.
- No push, release, deploy, phone or Electron run.
- Never use `git stash`; it is shared by all worktrees. Commit small and often.
- Every fix gets its own commit with the test that shows the bug.
- Run `gate.sh` (errors=0) and `run.sh` after any Kotlin change.
- Mutants are never committed: mutate in a scratch worktree (`w20-mut-scratch`), reset it after each run.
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
- **store-manifest-race:** Wave 19's Next: two releases of different apps at the same time can lose one manifest update, because the release tool reads the manifest, changes it and writes it back with no condition.
  - Fix in code: the Worker (`tools/store-api`) serves the manifest's ETag and accepts a manifest write only with `If-Match` (or `If-None-Match: *` for the first one), passed to R2 as a conditional put; a failed condition is 412. The release tool re-reads, re-applies its entry and retries on 412.
  - Tests against the Worker in process: direct cases and the release state machine (`release-flow-sm.test.ts`) with the new invariant that every release reported as published is in the manifest unless a later release of the same app replaced it.
  - Do NOT deploy. The deploy is an owner to-do (Next).
- **sm-knowledge:** Nexus's job queue in `packages/knowledge-core` (embed, graph, minutes, transcribe pieces, retries, hub-not-ready pauses, keep-out mid-job) and Ask my life's source sync and delete (`sources.ts`; switch off mid-sync, the other app's switch off, a failed delete retried).
  - Invariants: kept-out items and source items never reach graph extraction or any AI call; turning a switch off leaves no rows, chunks, vectors or search rows; a hub pause never uses up attempts.
- **sm-library:** `packages/library-core` folders, tags, search and the Arabic and Urdu normalisation under random operations (rename, move, delete, undo), against a model.
- **sm-sieve:** the `packages/sieve-core` filter compiler and settings under random filter lists (rule limits, dedupe, allowlist precedence, broken lines).
- **sm-opentunnel-core:** relay ingestion, scoring and failover selection in `packages/open-tunnel-core` (Hermes-safe) under random relay lists and probe results.
- **sm-autopilot:** end-to-end flows across the contracts (Inflow suggestion to Deputy draft to the gate; Halo reads; Nexus `today`; CHANGED pings) with `packages/app-link-contract` and `packages/autopilot-contract` fixtures.
  - Invariants: OTPs, Strongroom content and items blocked from AI never cross; nothing starts without the owner's tap; the lock screen gets titles or counts only.
- **mut-pass:** the same hand-run mutation pass as Wave 19 over the guards each part above touches (the Worker's conditional write and the retry loop, the knowledge queue's keep-out and pause rules, library normalisation and folder rules, sieve limits and allowlist, relay scoring and failover, the autopilot contract filters).
  - Flip one condition at a time in the scratch worktree and run the tests. Where no test fails, add one that does (on the part's branch or `w20/mut-pass`). Record every mutant and its result in the ledger.
- **w19-review-fixes** (only if an independent review of Wave 19's fixes sends findings): fix confirmed ones on `w20/w19-review-fixes`, each with a failing test.

The state-machine parts write deterministic, seeded, fast (under about 10 s) tests, like Waves 17 to 19: random sequences of events and operations, invariants checked after every step, the seed and the failing prefix printed. Pull logic into pure code only where needed. Each oracle is checked by mutating the code under test and seeing the suite fail.

## Current state
- 2026-12-03: plan written; usage "allowed" (five_hour, no overage).
