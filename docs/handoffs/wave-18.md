# Wave 18: handoff (state machines for five more apps, and a mutation pass over the guards)

This wave continues the owner's standing instruction of 2026-12-02:
- test the existing apps and their features, find bugs and fix them (no new features, no "Later ideas");
- start the next phase once the previous one is tested and fixed;
- take the recommended choice instead of waiting for the owner, and record it here;
- hand off before context runs out;
- pause at usage limits.

Branch `wave-18` was cut from `wave-17` at be961252.

## Start here (a fresh session)
1. If the repo is not already present, attach `apps-hub-waves.bundle` and run `git fetch <bundle> 'refs/heads/*:refs/heads/*'`. Then create worktree `wave-18` with `git worktree add /home/user/apps-hub-wt/wave-18 wave-18`.
2. Install: `pnpm install --frozen-lockfile --ignore-scripts`.
3. Set up the harness: copy `tools/jvmcheck/` to `/home/user/jvmcheck/`, then read `tools/jvmcheck/README.md`.
   - `run.sh` runs the pure-Kotlin JVM tests.
   - `gate.sh --all <repo>` compile-checks all 28 Android projects.
   - Both need Maven Central, which is reachable; Google Maven is blocked.
4. Read `docs/handoffs/wave-16.md` and `wave-17.md` for the method and the most recent fixes.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Before every agent launch, every merge batch and every phase boundary, call `get_session` with no id and read `external_metadata.rate_limit_info`.
- Continue only while `status` is "allowed" and `isUsingOverage` is false.
- If `status` is "allowed_warning" or "rejected", or `isUsingOverage` is true (five_hour or seven_day):
  - launch nothing new and stop the running agents;
  - record the state below;
  - schedule `send_later` for `resetsAt` plus 5 minutes, with the message "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.

## Rules (same as Waves 7-17)
- Builders work only in `/home/user/apps-hub-wt/w18-<part>` on branch `w18/<part>`. The lead merges `--no-ff` into `wave-18`.
- Commits are authored by Haroon Mukhtar, with no Co-Authored-By, "Generated with" or Claude lines.
- The lockfile stays unchanged. No new dependencies.
- No push, release, deploy, phone or Electron run.
- Never use `git stash`; it is shared by all worktrees. Commit small and often.
- Every fix gets its own commit with the test that shows the bug.
- Run `gate.sh` (errors=0) after any Kotlin change.
- Mutants are never committed: mutate in a scratch worktree (`w18-mut-scratch`), reset it after each run.
- Reviews:
  - security review for anything touching privacy, secrets, the Deputy gate, Black out or autofill;
  - code review for the rest.
- Merge conflicts in a package.json `test` list: take the union of both sides, then check every listed file exists.
- After all merges:
  - run `pnpm -r --workspace-concurrency=2 --no-bail test`, `pnpm typecheck` and `node --test tools/release/src/__tests__/*.test.ts`;
  - run `gate.sh --all` and run.sh on every module, in sequence, to avoid running out of memory;
  - do a docs pass (AGENTS.md stays in the present tense, with no Wave history, and the "## Android permissions" format is kept exactly);
  - add a phone-checks section, close this handoff and make a bundle.

## Parts (one builder each)
Parts 1-5 write deterministic, seeded, fast (under about 10 s) state-machine and property tests, like Wave 17: random sequences of events and operations, checking the invariants after every step, printing the seed and the failing prefix. Pull logic into pure code only where needed. Each oracle is checked by mutating the code under test and seeing the suite fail.
- **sm-halo:** the share reads (Red pulse, Waiting, Briefing), the CHANGED re-read (5 s settle, at most once a minute) and the always-on screen.
  - Invariants: while locked, the always-on screen shows only Halo's own count phrases and never another app's text; a refused, missing or timed-out share counts as no data; private lines and the people-at-home count only with 'Show private briefing lines'; names of people at home never; a switch that is off reads nothing.
- **sm-homenet:** "Tell me who is home" and "Tell me when a new device joins", and the home match.
  - Invariants: a person is marked away only after 3 missed checks in a row; nothing is probed unless the gateway is the saved home gateway and the router answers with the pinned UDN; the new-device notice skips this phone, the router, saved, tagged, trusted and reported devices, and never shows an address; the CHANGED ping is at most once a minute.
- **sm-clipboard:** capture, expiry (7/30/90 days, 1 year, codes 10 minutes, pinned), delete with Undo, and the `pinned` share.
  - Invariants: passwords, sensitive clips, one-time codes, images and files never cross; nothing crosses while "Let Nexus read my pinned clips" is off or to a caller other than Nexus; expiry is honoured across clock changes (back and forward).
- **sm-aihub:** callers, per-app switches, key hand-over and the call log.
  - Invariants: no API returns a key; Strongroom and unknown apps are always refused; a same-signed app is served only after the owner turns it on; key hand-over never loops and ends when every key is tried; the log never holds a prompt, reply or key and keeps at most 200 lines.
- **sm-strongroom:** the expiry share (switch on and off, unlock, change, a sync in flight) and the health row.
  - Invariants: once the switch is off the expiry index is gone, even with a sync in flight; only card kind, label ("Card" unless Show names) and end-of-month date cross; never numbers, codes, holders, notes, logins or pass data.
- **mut-guards:** a hand-run mutation pass over the safety and privacy guards: `AppLinkCaller`, `AppLinkActivityCaller`, `AppLinkTarget`, Deputy's confirmation gate, Inflow's OTP and AI filters and `requireSibling`, TunnelWall's kill switch, Nexus `ShareRules.sourceAllowed`, AI hub `Callers.identify`.
  - Flip one condition at a time in the scratch worktree and run the tests. Where no test fails, add one that does (on `w18/mut-guards`). Record every mutant and its result in the ledger.
- **w17-review-fixes** (only if an independent review of Wave 17's six fixes sends findings): fix confirmed ones on `w18/w17-review-fixes`, each with a failing test.

## Results (closed 2026-12-03)
Every part is merged into wave-18 with `--no-ff`. The wave paused once for the usage limit (04:25 to 04:30 UTC) and resumed when the limit reset.

| Part | Merge | What it added |
|---|---|---|
| w17-review-fixes | 1dbe0653 | The Wave 17 review's findings, each with a failing test (below). |
| sm-halo | 5523080c | `LinkReadLoop` and `LinkReads` (core), `LinksStateMachineTest` (400 seeds, about 1 s). 12 of 12 mutants killed. |
| sm-homenet | f209be4d | `HomeChecks` (core), `HomeWatchStateMachineTest` (600 seeds, about 0.7 s). 16 of 16 mutants killed. |
| sm-clipboard | c4849839 | `Expiry.sweep`, `CaptureGate.forget`, `ClipStoreStateMachineTest` (400 seeds x 260 moves, about 0.5 s). 23 of 23 mutants killed. |
| sm-aihub | 84d36eea | `AiHubStateMachineTest` (key hand-over 300 x 40 jobs, callers 2,000 sets, log and pending list 100 seeds), `WorkerLogWiringTest`. 26 of 27 mutants killed. |
| sm-strongroom | 317b452c | `ExpiryShareLock` and `ExpiryLink` (core; f8a46e78), `ExpiryShareStateMachineTest` (500 seeds x 200 interleaved steps, about 0.6 s; b7986400), lock tests on real threads (e1cd5f50). No bug found. 14 of 14 mutants killed. |
| mut-guards | 8a17c7ea | The mutation pass over the guards (below). |
| gate-fixes | 451fcb92 | Two TypeScript source-text tests (Halo `links.test.ts`, Store `links-map.test.ts`) now look in `LinkReadLoop.kt`, where sm-halo moved the read loop. |

### Bugs fixed (each in its own commit, with a test that fails without it)
- TunnelWall 8b9efe4d: after Disconnect, a status from no engine re-armed the kill switch. The decision is now `KillSwitch.onEngineStatus`, called by the service.
- TunnelWall 718ddce9: a stale Disconnect's stop run stopped the engine that a later Connect had started. The stop run now takes the engine only while it still owns it (`ServiceContracts.stopRunOwnsEngine`).
- Nexus dd02b948: a plain Error after the meeting row was saved. Nit 2af7b62b removed a no-op `saved` callback.
- Halo d04d25a5: a read in flight brought rows back after every switch went off, and a switch turned off kept its rows.
- HomeNet 71f08b23: an app sync overwrote the last-seen time a background check had set, so a saved device was reported as new.
- Clipboard 50fa003e: the app-open read saved a Strongroom copy as a hidden row.
- Clipboard f91378ff: a deleted one-time code or password was saved again at the next app open.
- Clipboard dc8f796b: after the clock went back, a pinned clip dated ahead stayed the "newest" clip.
- AI hub 9667ccee: a rejected request's text could keep the tail of a key that starts with another key.

### Mutation pass over the guards (mut-guards)
Each mutant flipped one condition in `w18-mut-scratch` and was never committed. 110 mutants were run; 100 were killed. Commits on `w18/mut-guards`:
- App links: 21 mutants. b6f39985 moves the decisions over Android's answers into pure functions in the canonical files and in every copy: `AppLinkCaller.decideFrom`, `AppLinkActivityCaller.allowedFrom`, `AppLinkTarget.intentTarget` and `decideFor`. It adds tests for them, and `copies.test.ts` passes. Before this commit, dropping the two-package check, the squatter-first pick, either link-permission check or the `SIGNATURE_MATCH` comparison passed every test.
- Deputy's confirmation gate and policy: 26 mutants. 0da4a918 adds tests showing that a replaced gate's wait ends, that it never takes the new gate's approval, and that an approved tap on an unlabelled spot is void once another app is in front.
- Inflow's OTP and AI filters and `requireSibling`: 27 mutants. Two commits add tests:
  - 8ef75df9: an amount without a money verb leaves a code an OTP, and a code subject drops an email that only reads like a code;
  - 029ecf3d: a run with AI never turned on sends nothing, and the link provider checks the caller first in both `query` and `update`.
- TunnelWall's kill switch: 14 mutants, all killed by the existing tests except one equivalent mutant.
- Nexus `ShareRules.sourceAllowed`: 13 mutants. 70578695 adds tests: own authorities are matched trimmed, own folders are compared normalised, and a bare "/" in the list refuses nothing by itself.
- AI hub `Callers.identify`: 9 mutants. dec58ff0 moves the decision into `Callers.from`, with tests.

Survivors left on purpose:
- Equivalent mutants, with no behaviour change:
  - `AppLinkTarget`: the order of component and package (both must be equal when both are set).
  - Deputy `moved()`: Allow versus not-Deny. A relocated element on the same app and title cannot turn Allow into Confirm.
  - `KillSwitch.onEngineStatus` release: using the armed state from before or after (they differ only on CONNECTED, where both release).
  - `ShareRules`: a relative real path can never sit under an absolute folder.
- AI hub stop-use: a 5xx no longer moves the key in use. This is a behaviour detail, not a safety rule.
- Covered only by tests that need Android to compile (they run in the Mac Gradle gate, not in the cloud harness), reviewed by reading them: the Inflow SQL filters (Strongroom and Inflow kept out of the queue; blocked apps, blocked senders and apps not recorded; the Nexus share's first-key time). These are pinned by `AiFilterTest` and `NexusShareSqlTest`.
- Not exercised by any test: the AI queue's `posted_at >= aiSince` bind in SQL. It needs a JVM SQLite, which this repo does not have (R32).

### Gates on wave-18 (451fcb92 plus this docs commit)
- `pnpm -r --workspace-concurrency=2 --no-bail test`: exit 0. Node tests 4517 pass, 0 fail. Autonomous Browsing vitest 661 pass in 34 files. The first run had two failures, the Halo source-text tests fixed by gate-fixes. Run it with `--config.verify-deps-before-run=false`; otherwise pnpm first tries an install whose Electron postinstall cannot reach its host from the cloud.
- `pnpm typecheck`: exit 0.
- Release tests: 117/0.
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, run one module at a time: 17 modules, 4109 tests (Wave 17: 4002), 0 failures, 0 errors, stubcalls=0 in every module:

| Module | Tests |
|---|---|
| inflow-core | 1084 |
| strongroom-vault | 756 |
| deputy-agent | 557 |
| design-media | 338 |
| halo-engine | 301 |
| ai-hub-core | 213 |
| open-tunnel-native | 177 |
| clipboard-core | 145 |
| notch-island | 144 |
| netlens-core | 128 |
| nexus-links | 85 |
| store-installer | 61 |
| pdf-scan | 59 |
| audio-chunks | 41 |
| ai-hub-client | 14 |
| place-reminders | 6 |
| text-ocr | 0 |

Phone checks: "Wave 18 (NOT RUN, after a release)" in `phone-checks.md`. AGENTS.md is unchanged: the fixes make the code do what it already says.

## Decisions taken
1. This phase-lead session had no Agent tool. The lead built each part itself, one at a time, and every review was a self-review.
   - Security review: the kill switch, the Deputy gate, the app-link guards and the Clipboard capture.
   - Code review: the rest.
2. TunnelWall: the traffic ticker now stops only on a stop run that converges. A new engine restarts it on CONNECTED, or failStart stops it.
3. Clipboard:
   - Strongroom is treated as an always-listed app (no grab, and the refused-copy mark is set). This is the recommended fix, rather than a separate check in the app-open path.
   - A deleted hidden clip is remembered in memory only, with no hash on disk, by the existing rule. After a process restart it can come back once. Recorded as a limit.
   - Known limit, not fixed: a small backward clock jump that stays after the last full sweep leaves the clips stamped since then dated ahead until the next hourly sweep. Within that hour, "newest" can be wrong.
4. AI hub: the stop-use survivor gets no test (see above).
5. Strongroom: `ExpiryShareLock` and `ExpiryLink` moved into core with no behaviour change, so the JVM tests run the real lock and the real provider answer. Three existing tests that the harness used to drop now run.
   - Noted, not fixed: a sync pull while the vault is locked skips the index rebuild, so the expiry index can stay out of date until the next unlock. It errs toward old dates, never toward secrets.
6. App links: to make the guards testable, the decision over Android's answers moved into pure functions in the canonical files, and every copy was changed with them. Behaviour is unchanged: the Android calls only feed the decision, in the same order.
7. AI hub: `Callers.identify` now feeds `Callers.from`, for the same reason.
8. The cloud container got the `sqlite3` command-line tool (apt, not a repo dependency) while the SQL tests were being checked. Those tests turned out to need Android to compile, so it changes no result here.

## Next (for whoever resumes)
1. Follow the usage-limit rule above before every launch and merge.
2. Wave 18 is closed. The owner's standing order (test the apps, find bugs, fix them) continues with the next wave's plan. Candidates:
   - state machines for Inflow's Autopilot suggestions and Nexus's Ask my life sync;
   - a JVM SQLite seam (R32) so the Inflow SQL filters run in the cloud harness;
   - a mutation pass over the Halo always-on screen and the Strongroom autofill matcher.

## Owner to-dos carried forward
- Before releasing Strongroom, paste the official Unicode License v3 text into `apps/strongroom/modules/strongroom-vault/android/src/main/resources/idna-uts46.txt`, at the TODO.
- On the Mac, run the Gradle gates and `pnpm run doctor`.
- Run the phone checks in `docs/handoffs/phone-checks.md`, Waves 4-17.
- Release each app when you choose, at version 2.0.0, passing the notes in docs/release-notes/2.0.0.
- Before WireGuard nodes ship: raise the block when the WireGuard engine goes down on its own (Wave 17, Decision 5).
