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
- 2026-12-03: closed. Every part is merged and every gate passes (below). Usage stayed "allowed" (five_hour, no overage) at every check; the wave did not pause.

Wave 19 review: no bugs. The independent review found 06134b6d, bafa74cb, 527605e6 and 8337364c clean and sent two nits, both done on `w20/w19-review-fixes` (merge 4c87ea74):
- 98538cbe: `AiFilterTest` also covers `billPayee`, `keepNeverSent`, `otpSweepCandidates` and `otpStatedCandidates`.
- b5826a21: decision 3 in `ecosystem-fixes.md` (the write-once APK key) is marked superseded by the per-build keys (527605e6).
- A note for the docs: a push reply that raises both `rev` and `latestRev` still passes bafa74cb's check, and no client check can stop it, so the docs do not say the fix stops a forged reply.

## Results (closed 2026-12-03)
Every part is merged into wave-20 with `--no-ff`, with no conflicts.

| Part | Merge | What it added |
|---|---|---|
| store-manifest-race | be564ed4 | The manifest fix (below). The release state machine checks that every release reported as published stays in the manifest until a later release of the same app replaces it; with the Worker's condition removed it fails (seed 5). 41c02ce2: a write with the right version but no body is refused. |
| sm-knowledge | 1ba5e039 | Three fixes (below). `queue-sm.test.ts` (82b029a1): the queue and Ask my life's sources, 60 seeds x 220 steps, about 9 s. `queue-guards.test.ts` (0c51db7b, b975eea5): six guards the mutation pass found untested. |
| sm-library | ae0c7f82 | The folder and tag name fix (below). `library-sm.test.ts` (5a4f2a45): folders, items, tags, search and undo against a model, 60 seeds x 120 steps, about 10 s. f29287ff: a folder name's limit counts characters, not UTF-16 units. |
| sm-sieve | a569094d | The repeated-filter fix (below). `sieve-sm.test.ts` (b96b8f3e): 150 settings walks x 60 steps against a model of Chrome's `requestDomains`, `regexFilter` and match-pattern matching, and 600 random filter lists (a bad line spoils no other, comment padding and line order change nothing); about 4.5 s. 9c340df7: an exception that leaves out sites with `~` never unhides everywhere. |
| sm-opentunnel-core | 77786caf | The relay history fix (below). `relay-sm.test.ts` (efd91d0b): 300 sessions x 40 steps; random VPN Gate bodies with junk and repeated rows cut into random chunks, probes at random concurrency with late and silent relays, ranking with history, the failover pass with throws and cancels, drops, restarts, refresh rules, the clock moved forward and back; about 4 s. |
| sm-autopilot | 915660b1 | The caption fix (below). `autopilot-sm.test.ts` in Nexus (b0a61617): 400 seeds x 50 taps and edits across the Nexus, Clipboard and Design Editor hand-overs. Every hand-over passes the sender's `decideTarget`, the receiver's `allowedActivityCaller` and `validateExtras`; nothing reaches a receiver without a tap; the `today` share holds only the owner's own due titles, one plain line each, never half an emoji, and fits the share. About 1.2 s. 6f673c8d: the `today` file's 64 KB cap is tested where only a byte count keeps it under. |

### Bugs fixed (each in its own commit, with a test that fails without it)
- Store and release 613308a8: two releases of different apps at once both read `manifest.json`, added their entry and wrote it back with no condition, so the slower write dropped the other app's release. The Worker (`tools/store-api`) now serves the manifest's ETag and takes a manifest write only with `If-Match` (or `If-None-Match: *` for the first), as an R2 conditional put: 412 on a stale version, 428 with no condition. The release tool re-reads and re-applies its entry on 412 (up to 5 tries) and refuses a Worker that sends no ETag. **Needs a Worker deploy before the next release** (Next).
- Nexus 7814e573 (`knowledge-core`): an item kept out while its concepts were being read still sent those concept names to the embedding model. Keep out is checked again just before.
- Nexus 57645a72 (`knowledge-core`): a switch-off whose delete of the read mark failed was never finished (the retry looked only for copies), so the next switch-on skipped every older row. The retry now also looks for the marks.
- Nexus 208df5e4 (`content.ts`): a small recording kept out while its language was being read was still uploaded for transcription. Keep out is checked again just before the upload.
- Nexus Library d6841ec2 (`library-core`): SQLite's NOCASE folds only ASCII, so "École" and "école" could be two folders side by side, and "Ödeme" and "ödeme" two tags. Names are now compared with full Unicode case. Libraries that already hold two such tags keep both until the owner renames one onto the other.
- Sieve bbd4fcb5 (`sieve-core`): a filter Chrome refuses (for example `$removeparam=über`) that a list repeated was reported only on its last copy; the other copies made no rule and no error, and My filters counted them as saved. Every copy is now an error on its own line.
- TunnelWall 57212025 (`open-tunnel-core`): relay history stamped ahead of the clock (written before the clock was set back) kept its full bonus or penalty, and the "answered" lift, until the clock caught up. Past one minute of slack it now counts for nothing, as `listIsStale` already treats a list stamped in the future.
- Design Editor 2d87e8e4 (`src/reel/links.ts`): "Send it with Deputy" cut a long caption one character at a time, joining the text again each pass. A pasted 40,000-character caption took 11.7 s on the UI thread; it is now one pass.

Checked and not a bug: the `today` snapshot also drops one item at a time to fit 64 KB, but it holds at most 100 items.

### Mutation pass
Each mutant flipped one condition in `w20-mut-scratch` and was never committed. 184 mutants were run over the guards each part touches. 174 were killed by the suites, 4 by new tests (41c02ce2, f29287ff, 9c340df7, 6f673c8d, each checked by re-applying its mutant), and 6 are equivalent:

| Part | Mutants | Killed | New test | Equivalent |
|---|---|---|---|---|
| store-manifest-race (the Worker's conditional write, the retry loop) | 23 | 21 | 1 | `etag-on-all`: an ETag on downloads changes nothing |
| sm-knowledge (keep-out, pause, attempts, the switch-off wipe) | 31 | 30 | 0 | `store-live2`: the item insert and its job sit behind the same `live()` check, and a wipe in between deletes the job with the item |
| sm-library (name rules, the cycle check, tags, the tag filter, normalisation) | 36 | 34 | 1 | `tagnamed-order`: names are unique ignoring case, so one tag matches at most |
| sm-sieve (limits, the allowlist, broken lines) | 39 | 37 | 1 | `extended-sel`: the raw-line check runs first on the same text |
| sm-opentunnel-core (scoring, fade, failover) | 25 | 23 | 0 | `rank-stable` (Array sort is stable since ES2019, Hermes included) and `service-empty` (`fetchSource` already throws on an empty body) |
| sm-autopilot (the app-link contract checks, the Nexus, Clipboard and Design Editor builders, the `today` file) | 30 | 29 | 1 | none |

In sm-autopilot the state machine alone killed 12 of 30; the four package suites killed the other 17 that reached them, and `today-bytes` needed 6f673c8d.

### Gates on wave-20 (915660b1 plus this docs commit)
- `pnpm -r --workspace-concurrency=2 --no-bail --config.verify-deps-before-run=false test`: exit 0. Node tests 4574 pass, 0 fail (Wave 19: 4542). Autonomous Browsing vitest 661 pass in 34 files.
- `pnpm typecheck`: exit 0.
- Release tests: 124/0 (Wave 19: 119).
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, run one module at a time: 17 modules, 4163 tests (as in Wave 19; the only Kotlin change is one line in `AiFilterTest`), 0 failures, 0 errors, stubcalls=0 in every module.

Phone checks: "Wave 20 (NOT RUN, after a release)" in `phone-checks.md`.

## Decisions taken
1. This phase-lead session had no Agent tool. The lead built each part itself, one at a time, and every review was a self-review: security review for the Store release path, Nexus keep-out and source wipe, and the app-link flows; code review for the rest.
2. Release: the release tool refuses a Worker that sends no ETag (fail closed) instead of falling back to an unconditional write, so the Worker must be deployed before the next release.
3. Library: folder and tag names compare with full Unicode case. Two tags that already differ only in an accented letter's case stay until the owner renames one onto the other; no migration merges them.
4. Knowledge state machine: Undo is modelled as the reverse operations, not a snapshot.
5. TunnelWall: history stamped more than a minute ahead of the clock counts for nothing, like `listIsStale`. A clock set back still lengthens the influence of stamps that are not in the future; no clock reading can see that, so it is accepted.
6. Sieve: a Chrome match pattern cannot escape `*`, so an excluded pattern built from a page path with `*` in it, or with a port, can leave out more pages than asked. Accepted, as before.
7. Mutation pass: the six equivalent mutants listed above stay unkilled; no source change was made to kill them.
8. AGENTS.md is unchanged: each fix makes the code do what it already says. `docs/app-store.md` describes the conditional manifest write (613308a8).

## Next
- Owner: deploy `tools/store-api` (the conditional manifest write), then check that a manifest write with a stale `If-Match` gets 412 and that `If-None-Match: *` works on R2 for a new bucket. Until the deploy, the release tool refuses to release.
- Run "Wave 20 (NOT RUN, after a release)" and the earlier waves' unrun checks in `phone-checks.md` after the next release.
- The standing order continues: test the existing apps, find bugs and fix them.
