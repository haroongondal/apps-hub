# Wave 21: handoff (autofill origin matching, NetLens core, the AI hub client, the PDF and Design engines, and a mutation pass over what they touch)

This wave continues the owner's standing instruction of 2026-12-02:
- test the existing apps and their features, find bugs and fix them (no new features, no "Later ideas");
- start the next phase once the previous one is tested and fixed;
- take the recommended choice instead of waiting for the owner, and record it here;
- hand off before context runs out;
- pause at usage limits.

Branch `wave-21` was cut from `wave-20` at f71efc9a.

## Start here (a fresh session)
1. If the repo is not already present, attach `apps-hub-waves.bundle` and run `git fetch <bundle> 'refs/heads/*:refs/heads/*'`. Then create worktree `wave-21` with `git worktree add /home/user/apps-hub-wt/wave-21 wave-21`.
2. Install: `pnpm install --frozen-lockfile --ignore-scripts`.
3. Set up the harness: copy `tools/jvmcheck/` to `/home/user/jvmcheck/`, then read `tools/jvmcheck/README.md`.
   - `run.sh` runs the pure-Kotlin JVM tests.
   - `gate.sh --all <repo>` compile-checks all 28 Android projects.
   - Both need Maven Central, which is reachable; Google Maven is blocked.
4. Read `docs/handoffs/wave-19.md` and `wave-20.md` for the method and the most recent fixes.

## Usage-limit rule (owner, 2026-12-03; mandatory)
Before every agent launch, every merge batch and every phase boundary, call `get_session` with no id and read `external_metadata.rate_limit_info`.
- Continue only while `status` is "allowed" and `isUsingOverage` is false. An absent field counts as allowed.
- If `status` is "allowed_warning" or "rejected", or `isUsingOverage` is true (five_hour or seven_day):
  - launch nothing new and stop the running agents;
  - record the state below;
  - schedule `send_later` for `resetsAt` plus 5 minutes, with the message "Usage limit reset: continue the current wave from its handoff".
- The owner's hard stop is the claude.ai setting Settings > Usage, which turns usage credits off or caps them.

## Rules (same as Waves 7-20)
- Builders work only in `/home/user/apps-hub-wt/w21-<part>` on branch `w21/<part>`. The lead merges `--no-ff` into `wave-21`.
- Commits are authored by Haroon Mukhtar, with no Co-Authored-By, "Generated with" or Claude lines.
- The lockfile stays unchanged. No new repo dependencies. A test-only library may be added to the cloud harness (`tools/jvmcheck`), never to an app's build.
- No push, release, deploy, phone or Electron run.
- Never use `git stash`; it is shared by all worktrees. Commit small and often.
- Every fix gets its own commit with the test that shows the bug.
- Run `gate.sh` (errors=0) and `run.sh` after any Kotlin change.
- Mutants are never committed: mutate in a scratch worktree (`w21-mut-scratch`), reset it after each run.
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
Areas Waves 17 to 20 did not cover.
- **sm-autofill:** the Strongroom Chrome extension's fill and save (`apps/strongroom-extension`, `packages/strongroom-core` `matching.ts` and `public-suffix.ts`): origin and registrable-domain matching, lookalike and IDN (punycode) domains, iframes, http against https, subdomains, ports, and a page whose origin changes between the offer and the fill.
  - Invariant: a login is never filled into or offered to a page whose origin does not match the saved one under the documented rule, and nothing is saved for a page the rule would not match back; the phone (`strongroom-vault` Kotlin) and the extension agree on every case (the shared vectors, extended where needed).
- **sm-netlens-core:** `packages/core`: the ping engine, sweep planning (clamped to a /24), the probe port list, the RST-is-alive classification through the fakes, router dashboard parsing (IGD, UPnP SOAP), guest Wi-Fi QR and wake PC (magic packet, broadcast arguments).
  - Invariants: the AGENTS.md NetLens hard rules (no ARP, RST is alive with its RTT, at most 64 in flight, the default ports and 350 ms, at most a /24).
- **sm-aihub-client:** `packages/ai-hub-client`, TS and Kotlin: request versions 1 and 2, error mapping (hub-missing, not-allowed, version, no-key, busy, timeout), the fallback rules, no prompt or reply in a log, the AIDL copy byte for byte.
- **sm-pdf-engine:** `packages/pdf-editor-engine` edit operations with undo and redo, and save and reload round trips: no object lost or duplicated, and the saved file still opens.
- **sm-design-engine:** `packages/design-editor-engine` canvas operations with undo and redo and serialisation round trips; `packages/media-core` job planning (presets, budget, queue, retry).
- **mut-pass:** the same hand-run mutation pass as Waves 19 and 20 over the guards each part above touches (origin matching and the public suffix rules, the probe classifier and sweep clamp, the hub client's version and error mapping, the engines' undo stacks and serialisers, media-core's planning limits).
  - Flip one condition at a time in the scratch worktree and run the tests. Where no test fails, add one that does (on the part's branch or `w21/mut-pass`). Record every mutant and its result in the ledger.
- **w20-review-fixes** (only if an independent review of Wave 20's fixes sends findings): fix confirmed ones on `w21/w20-review-fixes`, each with a failing test.

The state-machine parts write deterministic, seeded, fast (under about 10 s) tests, like Waves 17 to 20: random sequences of events and operations, invariants checked after every step, the seed and the failing prefix printed. Pull logic into pure code only where needed. Each oracle is checked by mutating the code under test and seeing the suite fail.

## Current state
- 2026-12-03: plan written; usage "allowed" (five_hour, no overage).

Wave 20 review: the independent review found 7814e573, 208df5e4, d6841ec2, bbd4fcb5, 57212025 and 2d87e8e4 clean and sent two findings, both fixed on `w21/w20-review-fixes`, each with a test that fails without it:
- dc627c36 (Nexus, `knowledge-core` `sources.ts`): 57645a72 finished a switch-off whose read mark failed to delete only on a run while the switch was still off. When the owner tapped On again first, `turnOn` only saved the switch and the next run read from the old mark, so older rows never came back. The wipe now deletes the marks before the copies, and `turnOn` clears a mark that has no copies while the switch reads Off. Tested with the mark delete failing, the item delete failing, and the state an older build left.
- 80f8238f (Store Worker and release tool): Cloudflare may weaken the manifest's ETag to `W/"…"` when it compresses the reply; the tool sent that back as `If-Match`, the Worker refused it (400) and every release would have failed. The Worker also sends the version as `x-manifest-etag`, and the tool prefers it, else takes the ETag with one `W/` removed; anything that is not one quoted tag is still refused.
- The installed types do not declare R2's `onlyIf`, and Cloudflare's docs describe `If-None-Match: *` for the S3 API but not for the Workers binding (a Miniflare issue reported `*` reversed), so the first manifest write is an owner check after the deploy (Next).
