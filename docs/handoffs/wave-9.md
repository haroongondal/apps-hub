# Wave 9: handoff (harness stubs and a red-team pass by threat)

This continues the owner's standing instruction of 2026-12-02. The branch is `wave-9`, cut from `wave-8` at 0b21d428.

## Parts
1. **stubs** (`w9/stubs`): add a small set of Android and androidx stand-ins to `tools/jvmcheck`. These are classes used only as types or for exceptions in otherwise pure code: Context, Intent, Uri, Bundle, ActivityNotFoundException, Log, SystemClock, and so on. The harness then compiles more of each module. A stub never fakes behaviour a test relies on; such a test stays dropped. Re-baseline every module.
2. **Red team.** One security agent per threat, each across all apps. Each one finds bugs, proves them with tests and fixes them in branch `w9/rt-<threat>`:
   - **otp:** one-time codes and secrets leaving their app (AI, shares, logs, notifications, Nexus, Halo, backups, exports, the clipboard).
   - **inject:** untrusted text reaching any model prompt or Deputy instruction outside a nonce fence or untrusted block (Inflow, Nexus, Deputy, Design Editor, Autonomous Browsing).
   - **lock:** anything shown on the lock screen or always-on screen beyond counts and titles (notifications from every app, Halo, Notch, widgets, tiles).
   - **exported:** every exported activity, provider, receiver and service, in every manifest; the permissions, caller checks and intent extras.
   - **intake:** every share or file intake (Nexus, Design Editor, Clipboard, Deputy, Strongroom picture scan, the Store download): limits, types and path checks.

## Rulings
- Same as Waves 7-8: authored by the owner with no Claude lines, the lockfile unchanged, each fix in its own commit with a test, no push, deploy, phone or Electron.
- Red-team fixes in the same file can collide: the lead merges in order and resolves.

## Current state
Started 2026-12-02. Ledger: `w9-ledger.md` in the scratchpad.

**Resume:** merge any `w9/*` branch that has commits not yet merged, after its review, then run the gates.

## Decision taken for the owner (2026-12-02, recommended approach)

Lock-screen notifications: marking a notification private (VISIBILITY_PRIVATE) hides its text only when the owner has turned off "Show sensitive content", and Android shows it by default. An app cannot force a channel's lock-screen visibility. So, recommended and applied:
- Personal detail is never in the content of a notification that can show on a secure lock screen.
- Medicine reminders say "Time for your <time> dose", with no name.
- Reply, bill and report notifications are generic, or hidden while locked (VISIBILITY_SECRET).
- Deputy's run notification says only "Deputy is working on a task". Its OK request and its finished or skipped notices show only after unlock, so the owner always unlocks before approving.
- HomeNet's new-device and Nexus's place reminders are generic or hidden while locked.
- Channels are not renamed, so the owner's sound and importance settings stay.

The owner can reverse any of this; it is a UX trade-off made for privacy.

## Done (2026-12-02)

**Wave 9 is DONE.** Merged:
- stubs 0ab350ac;
- rt-exported;
- rt-lock (redone);
- rt-intake;
- rt-inject, including d0ff5d72;
- rt-otp, including 2493c786;
- docs 8ef1b3f2.

**Gates** (`pnpm -r test` 0 failures, typecheck 0, release 76/0; harness 0 failures and stubcalls 0 in every module):

| Module | Tests |
|---|---|
| inflow | 1007 |
| strongroom | 696 |
| deputy | 494 |
| design | 328 |
| halo | 270 |
| ai-hub | 187 |
| open-tunnel | 148 |
| notch | 144 |
| clipboard | 118 |
| netlens | 111 |
| nexus-links | 76 |
| pdf-scan | 59 |
| store | 47 |
| audio | 34 |
| client | 14 |
| place | 6 |

**Most important fixes:**
- Personal text showed on the default lock screen in Inflow, Deputy, HomeNet, Nexus and Notch. Now it is generic or hidden while locked (owner decision recorded above).
- Strongroom's SMS receiver let any app inject fake codes.
- OTPs leaked through unusual separators, Arabic words, glued forms and code emails.
- Hidden characters steered the AI, including a gate verb hidden by a ZWSP. Deputy tag wrappers now carry a nonce.
- One crafted email could hang Inflow's Gmail thread.

**Next: Wave 10, red-team round 2:**
- storage at rest;
- network and hosts against AGENTS.md;
- permissions;
- battery and background work;
- accessibility of the RN screens.
