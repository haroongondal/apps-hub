# Wave 8: handoff (test-and-fix sweep of the parts that are not Android)

This wave continues the owner's standing instruction of 2026-12-02: keep going phase after phase, take the recommended choice, and hand off before context runs out. Wave 7 swept the Android modules. Wave 8 sweeps everything else with the same method (see wave-7.md, "Method"). The branch is `wave-8`, cut from `wave-7` at f9517388.

## Areas (one builder each: worktree `/home/user/apps-hub-wt/w8-<area>`, branch `w8/<area>`)
- **sieve:** `apps/sieve` and `packages/sieve-core`: filter compiler, settings, backup v2, picker. Do not run perf.mjs or e2e.
- **extension:** `apps/strongroom-extension`, plus `packages/strongroom-core` where it is shared: fill and save rules, domain matching, sync client, OTP words.
- **browsing:** `apps/autonomous-browsing` (vitest; no Electron): routines, dry run, scheduler gate, navigation default-deny, key storage.
- **pdf:** `packages/pdf-editor-engine` (Black out, TJ editing, save paths) and `apps/pdf-editor-desktop` logic that runs without Electron.
- **contracts:**
  - `packages/app-link-contract` and `packages/autopilot-contract`.
  - Check that every share and action declared there matches each app's Kotlin provider or activity: names, columns, permissions, the guards in AGENTS.md, and the Store links map.
  - Also `packages/ui`: tokens, contrast, the RTL helpers and UndoBar.
- **vaultapi:** `tools/vault-api` (Cloudflare Worker; test only, never deploy) and `tools/store-api` (pure TS): auth, sync merge, input limits, error leaks.

## Rulings
- Same as Wave 7: no Electron e2e, no network-heavy perf runs, no deploy, no push, no phone.
- Authors are the owner, with no Claude lines, and the lockfile stays unchanged.
- Each fix is its own commit with its test.
- Review: a security review for extension, browsing, vaultapi, contracts and the pdf Black out; a code review for the rest. Fix the findings, merge, and run the full gates.

## Current state
- Builders started 2026-12-02.
- Ledger: `w8-ledger.md` in the session scratchpad.

**Resume:** for each `w8/<area>` branch with commits that are not merged, review it, fix, and merge. If an area has no branch, start its builder.

## Done (2026-12-02)

**Wave 8 is DONE.** All six areas are swept, reviewed, fixed and merged: sieve, extension, browsing, pdf, contracts and vaultapi. The docs pass is cba58484.

Gates on wave-8:
- `pnpm -r test`: exit 0, no failing tests.
- typecheck: exit 0.
- release: 76/0.
- Harness: strongroom-vault 687/0, deputy-agent 460/0, inflow-core 749/0.

The most important fixes:
- **PDF Black out:** text survived through form `/Kids`, `/IRT`, action `/Fields`, pattern cells, soft masks and an ExtGState font. These now refuse the save or get emptied. A Save that hung is fixed.
- **Extension:**
  - A page could keep the vault unlocked forever. This is fixed.
  - A password change saved the old password. It now saves the new one, safely.
  - Username matching is the same on both sides.
  - Fill stays in its own form.
- **Sieve:** allowlisting `www.com` or `www.co.uk` turned blocking off for a whole TLD. `||*^` blocked everything.
- **Browsing:** a shared host (s3, storage.googleapis.com, …) covered other owners' subdomains. Userinfo leaked into the dry-run report.
- **vault-api:**
  - The code was mailed before a refusal.
  - Lost-access recovery could be blocked or broken by a stranger. It now allows 5 requests side by side and 1 per hour per network.
  - Bodies are capped at 16 KiB.
- **store-api:** a short signing key was accepted, and a part upload could overwrite the file.
- **Contracts:**
  - A new wiring test reads all 11 apps' source.
  - Deputy runsReader accepted a shared uid.
  - UI contrast now meets AA for every brand.

**Owner to-dos:**
- Deploying vault-api applies migration 0004 through the workflow.
- Chrome checks for the extension are in phone-checks.md, Wave 8.

**Next:** Wave 9.
- Android stubs in tools/jvmcheck, so more modules' tests run.
- A red-team pass by threat across all apps:
  - OTP and secret leakage;
  - prompt injection;
  - lock screen;
  - exported components;
  - file and share intake.
