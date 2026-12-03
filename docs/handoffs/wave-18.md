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

## Current state
- 2026-12-03 04:25 UTC: paused for the usage limit (five-hour window at `allowed_warning`; resets 04:30 UTC, resume scheduled
  for 04:35 UTC).
- Merged into wave-18 (`--no-ff`): w18/w17-review-fixes (1dbe0653), w18/sm-halo (5523080c), w18/sm-homenet (f209be4d),
  w18/sm-clipboard (c4849839).
- Built and gated, NOT merged yet: w18/sm-aihub at 18da25f9 (harness ai-hub-core 210/0, gate ai-hub-core 0, app-ai-hub 0;
  mutation pass done). Merge it first when resuming.
- Not started: sm-strongroom, mut-guards, end-of-wave gates and docs.

### Bugs fixed so far (each with a test that fails without it)
- Review of Wave 17 (w18/w17-review-fixes): TunnelWall 8b9efe4d (a status with no engine re-armed the kill switch after
  Disconnect; the decision is now `KillSwitch.onEngineStatus`, called by the service), Nexus dd02b948 (a plain Error after the
  meeting row is saved), nit 2af7b62b (no-op `saved` callback removed). Also TunnelWall 718ddce9 (new): a stale Disconnect's stop
  run stopped the engine a later Connect started; the stop run now takes the engine only when it still owns it
  (`ServiceContracts.stopRunOwnsEngine`).
- Halo d04d25a5: a read in flight brought rows back after every switch went off, and a switch turned off kept its rows.
- HomeNet 71f08b23: an app sync overwrote a background check's last-seen time, so a saved device was reported as new.
- Clipboard 50fa003e: a Strongroom copy was saved as a hidden row by the app-open read (Strongroom now counts as always listed).
- Clipboard f91378ff: a deleted one-time code or password was saved again at the next app open (kept in memory now).
- Clipboard dc8f796b: a pinned clip dated ahead after the clock went back stayed the "newest" clip (its `at` is clamped now).
- AI hub 9667ccee: a rejected request's text could keep the tail of a key that starts with another key (masked longest first).

## Decisions taken
- TunnelWall: the traffic ticker now stops only on a stop run that converges; a new engine restarts it on CONNECTED, or
  failStart stops it.
- Clipboard: Strongroom is treated as an always-listed app (no grab, refused-copy mark set), the recommended fix over a
  separate check in the app-open path.
- Clipboard: a deleted hidden clip is remembered in memory only (no hash on disk, by the existing rule); after a process
  restart it can come back once. Recorded as a limit.
- Clipboard (known limit, not fixed): a small backward clock jump that stays after the last full sweep leaves clips stamped
  since then dated ahead until the next hourly sweep; within that hour "newest" can be wrong.
- AI hub: a surviving mutant (a 5xx no longer moves the key in use) is a behaviour detail, not a safety rule; no test added.

## Next (for whoever resumes)
1. Follow the usage-limit rule above before every launch and merge.
2. Merge w18/sm-aihub (`--no-ff`), then build sm-strongroom, then mut-guards, then the end-of-wave gates and docs
   (scratch ledger: `w18-ledger.md`).

## Owner to-dos carried forward
- Before releasing Strongroom, paste the official Unicode License v3 text into `apps/strongroom/modules/strongroom-vault/android/src/main/resources/idna-uts46.txt`, at the TODO.
- On the Mac, run the Gradle gates and `pnpm run doctor`.
- Run the phone checks in `docs/handoffs/phone-checks.md`, Waves 4-17.
- Release each app when you choose, at version 2.0.0, passing the notes in docs/release-notes/2.0.0.
- Before WireGuard nodes ship: raise the block when the WireGuard engine goes down on its own (Wave 17, Decision 5).
