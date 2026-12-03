# Wave 17: handoff (fuzz and property-test the state machines)

This wave continues the owner's standing instruction of 2026-12-02:
- start the next phase once the previous one is tested and fixed;
- take the recommended choice instead of waiting for the owner, and record it here;
- hand off before context runs out;
- pause at usage limits.

Branch `wave-17` was cut from `wave-16` at f9ad09a2. All six parts are built and merged; see "Done" below.

## Start here (a fresh session)
1. If the repo is not already present, attach `apps-hub-waves.bundle` and run `git fetch <bundle> 'refs/heads/*:refs/heads/*'`. Then create worktree `wave-17` with `git worktree add /home/user/apps-hub-wt/wave-17 wave-17`.
2. Install: `pnpm install --frozen-lockfile --ignore-scripts`.
3. Set up the harness: copy `tools/jvmcheck/` to `/home/user/jvmcheck/`, then read `tools/jvmcheck/README.md`.
   - `run.sh` runs the pure-Kotlin JVM tests.
   - `gate.sh --all <repo>` compile-checks all 28 Android projects.
   - Both need Maven Central, which is reachable; Google Maven is blocked.
   - If `gate.sh` is missing from tools/jvmcheck, it lived only in /home/user/jvmcheck in the old container. Rebuild it as `docs/handoffs/wave-13.md` describes.
4. Read `docs/handoffs/wave-14.md`, `wave-15.md` and `wave-16.md` for the method and the most recent fixes.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Before every agent launch, every merge batch and every phase boundary, call `get_session` with no id and read `external_metadata.rate_limit_info`.
- Continue only while `status` is "allowed" and `isUsingOverage` is false.
- If `status` is "allowed_warning" or "rejected", or `isUsingOverage` is true (five_hour or seven_day):
  - launch nothing new and stop the running agents;
  - record the state below;
  - schedule `send_later` for `resetsAt` plus 5 minutes, with the message "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.

## Rules (same as Waves 7-16)
- Builders work only in `/home/user/apps-hub-wt/w17-<part>` on branch `w17/<part>`. The lead merges `--no-ff` into `wave-17`.
- Commits are authored by Haroon Mukhtar, with no Co-Authored-By, "Generated with" or Claude lines.
- The lockfile stays unchanged. No new dependencies.
- No push, release, deploy, phone or Electron run.
- Never use `git stash`; it is shared by all worktrees. Commit small and often.
- Every fix gets its own commit with the test that shows the bug.
- Run `gate.sh` (errors=0) after any Kotlin change.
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
Each builder writes deterministic, seeded, fast (under about 10 s) state-machine and property tests: random sequences of events and operations, checking the invariants after every step. Pull logic into pure code where needed.
- **sm-deputy:** the agent loop (steps, stop, timeouts, model errors, the back-and-forth stop, cost caps) and repeating schedules (time-zone and clock changes, skip and never catch up, a locked phone).
  - Invariant: nothing sends, pays, deletes or posts without the gate.
- **sm-nexus:** the Meeting service (start, stop, kill, resume, silenced, the "Save the meeting?" offer) and the library refold and VACUUM steps (resumable, foreign_key_check).
- **sm-store:** the install queue, Update all, resume of a partial download, the crashed-session sweep, and update checks.
  - Invariant: an install never happens without hash, signer and package checks, and never runs twice.
- **sm-inflow:** Gmail sync (cursor, retries, app-password stop, UIDVALIDITY changes), the AI batch queue and daily limit, medicine scheduling, and the report scheduling.
- **sm-tunnelwall:** connect, disconnect, failover, the kill switch, Shields and trusted Wi-Fi, and auto-select.
  - Invariant: while the block is on and no tunnel is up, no traffic is allowed, except the app's own package.
- **sm-desktop:** Autonomous Browsing scheduler and run states (the read-only gate at fire time and at run start), plus Design Editor Mac and PDF desktop IPC handlers, using fake Electron.
  - Never launch Electron.

## Current state
- 2026-12-03: **Wave 17 is DONE.** All six parts are merged into `wave-17`, the last merge is db360eb7, and every end-of-wave gate passes. The usage check was "allowed" (five_hour, no overage) at every launch, merge and phase change; no pause was needed.

## Done (2026-12-03)

Merged, each `--no-ff`: sm-deputy (213ae92e), sm-nexus (b86812e6), sm-store (17fc782b), sm-inflow (4763ff47), sm-tunnelwall (b1b0b991) and sm-desktop (db360eb7).

Every suite is seeded and runs in under about 4 s. Each oracle was checked by mutating the code under test and seeing the suite fail.

| Part | Tests added | Bugs fixed (each with its own commit and test) |
|---|---|---|
| sm-deputy | AgentLoopStateMachineTest (400 seeds: nothing sends, pays, deletes or posts without the gate), ScheduleStateMachineTest (300 seeds: zones, DST, clock changes, lock, phone off) | Repeating-task history kept lines past 30 days when nothing new was written (221a9da9) |
| sm-nexus | MeetingStateMachineTest, meeting-flow-sm (meeting flow moved into pure `meeting-flow.ts`), library-refold-sm (kills at any statement, VACUUM once) | A double tap on Start deleted the recording the first tap started (76b07d09); a save in flight cleared a meeting started since (a875a107); a session read failing after the row was saved failed the save (b19768f5) |
| sm-store | InstallStateMachineTest (hash, signer and package checked before every commit, one commit per job), update notices, update-queue-sm (Update all) | None |
| sm-inflow | MedicineRemindersStateMachineTest, AiRunStateMachineTest, ReportScheduleStateMachineTest, GmailSyncStateMachineTest | A week or month already reported was made and announced again after a time zone change (3921fd96) |
| sm-tunnelwall | KillSwitchServiceStateMachineTest (3000 seeds over a model of Android VPN interfaces), auto-select-sm | A status from the replaced engine armed the switch or lifted the block held for the next relay (84225c82) |
| sm-desktop | Autonomous Browsing `scheduler-sm.test.ts` (vitest, fake timers), Design Editor `ipc-sm.test.mjs` (fake Electron) | None |

Gates on wave-17 (db360eb7 plus this docs commit):
- `pnpm -r --workspace-concurrency=2 --no-bail test`: exit 0; node tests 4517 pass, 0 fail; Autonomous Browsing vitest 661 pass in 34 files.
- `pnpm typecheck`: exit 0.
- Release tests: 117/0.
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, run one module at a time: 17 modules, 4002 tests, 0 failures, 0 errors, stubcalls=0 in every module:

| Module | Tests |
|---|---|
| inflow-core | 1073 |
| strongroom-vault | 733 |
| deputy-agent | 549 |
| design-media | 333 |
| halo-engine | 292 |
| ai-hub-core | 205 |
| open-tunnel-native | 168 |
| notch-island | 144 |
| clipboard-core | 131 |
| netlens-core | 121 |
| nexus-links | 80 |
| pdf-scan | 59 |
| store-installer | 56 |
| audio-chunks | 38 |
| ai-hub-client | 14 |
| place-reminders | 6 |
| text-ocr | 0 |

Phone checks: "Wave 17 (NOT RUN, after a release)" in `phone-checks.md`. AGENTS.md is unchanged: the fixes make the code do what it already says.

## Decisions taken
1. This phase-lead session had no Agent tool. The lead built each part itself, one at a time, and every review was a self-review (security review for the Deputy gate and the kill switch, code review for the rest).
2. Deputy:
   - After a time zone change, a new-zone time that falls earlier than the stale queued slot is not run that day and is not logged as a skip. This keeps one run per local day.
   - Setting the clock back by hand and editing the task within the hour re-queues the same run time. It is rare and would need a stored last-due time, so it is left as is.
   - A phone-off period gets at most one late skip.
3. Nexus: if the app is killed between the VACUUM and its marker, VACUUM may run once more. This is harmless.
4. Inflow:
   - Neighbouring weeks or months around a time zone change may share or miss a few hours of transactions. Only a report covering more than half of a period stops that period from being made again.
   - The Gmail state machine mirrors `GmailSync.syncSender` around the real `GmailRetry`, because the real sync needs a live IMAP folder.
5. TunnelWall, noted and not fixed:
   - The WireGuard engine going down on its own posts DISCONNECTED with no RELEASE, so no block is raised. WireGuard nodes cannot be added today (VPN Gate is OpenVPN only), so this is not reachable. Fix it before WireGuard nodes ship.
   - A few milliseconds pass between an OpenVPN tunnel closing on a drop and the RELEASE that blocks again. This is inherent to the two-step hand-off.
6. Desktop: PDF Editor desktop's `main.js` has no IPC handlers to model. In the scheduler, arming the hold timer for any run would behave the same, because the timer checks the active run.

## Next (for whoever resumes)
1. Follow the usage-limit rule above before every launch.
2. Under the owner's standing instruction, pick the next wave from `docs/handoffs/` and the Autopilot "Later ideas", write its plan here first, and cut its branch from `wave-17`.
3. Before WireGuard nodes ship: raise the block when the WireGuard engine goes down on its own (Decision 5).

## Owner to-dos carried forward
- Before releasing Strongroom, paste the official Unicode License v3 text into `apps/strongroom/modules/strongroom-vault/android/src/main/resources/idna-uts46.txt`, at the TODO.
- On the Mac, run the Gradle gates and `pnpm run doctor`.
- Run the phone checks in `docs/handoffs/phone-checks.md`, Waves 4-17.
- Release each app when you choose, at version 2.0.0, passing the notes in docs/release-notes/2.0.0.
