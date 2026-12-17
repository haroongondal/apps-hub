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
- 2026-12-03: closed. Every part is merged and every gate passes (below). Usage stayed "allowed" (five_hour, no overage) at every check; the wave did not pause.

Wave 20 review: the independent review found 7814e573, 208df5e4, d6841ec2, bbd4fcb5, 57212025 and 2d87e8e4 clean and sent two findings, both fixed on `w21/w20-review-fixes`, each with a test that fails without it:
- dc627c36 (Nexus, `knowledge-core` `sources.ts`): 57645a72 finished a switch-off whose read mark failed to delete only on a run while the switch was still off. When the owner tapped On again first, `turnOn` only saved the switch and the next run read from the old mark, so older rows never came back. The wipe now deletes the marks before the copies, and `turnOn` clears a mark that has no copies while the switch reads Off. Tested with the mark delete failing, the item delete failing, and the state an older build left.
- 80f8238f (Store Worker and release tool): Cloudflare may weaken the manifest's ETag to `W/"…"` when it compresses the reply; the tool sent that back as `If-Match`, the Worker refused it (400) and every release would have failed. The Worker also sends the version as `x-manifest-etag`, and the tool prefers it, else takes the ETag with one `W/` removed; anything that is not one quoted tag is still refused.
- The installed types do not declare R2's `onlyIf`, and Cloudflare's docs describe `If-None-Match: *` for the S3 API but not for the Workers binding (a Miniflare issue reported `*` reversed), so the first manifest write is an owner check after the deploy (Next).

## Results (closed 2026-12-03)
Every part is merged into wave-21 with `--no-ff`, with no conflicts.

| Part | Merge | What it added |
|---|---|---|
| sm-netlens-core | cf886f83 | The ping fix (below). `netlens-sm.test.ts` (61d9740a, 5f2cb11b, a133e3d5): sweep plans for 3,000 random hosts and prefixes, the scan engine (150 seeds), the ping engine with failing probes (300), ordered home-watch calls with stale answers (200 x 30), wake with early cancels (200) and person tags (1,500); about 1.1 s. 70d410ff: five guards the mutation pass found untested. |
| sm-aihub-client | 6f94a587 | The embed fix (below). `client-sm.test.ts` (e3053574): 300 seeds of chat, vision, embed and transcribe requests against fake hubs of version 1 to 3 that refuse, go away or change their embedding model (each request names the lowest version that carries it, an older hub is sent nothing, typed failures, the fallback rule, no prompt or reply logged or in an error); about 0.5 s. `fixtures/request-vectors.json` pins 300 built requests, which the new Kotlin `HubLimitsVectorsTest` runs through `HubLimits.check` and `requireHub`. ecd94696: a request sent without its picture or audio is caught. |
| sm-autofill | b6999833 | No bug. `autofill-sm.test.ts` (35c0cdd8): 40 seeds x 45 steps of saves, navigation, offers, fills after the tab moved, captures and the pending card across lookalike, IDN, port, http and subdomain hosts; about 4.6 s. `url-match-vectors.test.ts` writes 2,000 seeded URL pairs plus 9 hand-picked edges that the phone's new `UrlMatchVectorsTest` (ecf3fa99, 67174f33) reads: 0 disagreements. 2404bb65: a change form that names someone else never updates the site's one login. |
| sm-pdf-engine | 68e6c3ff | Two fixes (below). `pages-sm.test.ts` (4835b9e3): 200 seeds of random files (links, nested open and closed bookmarks, odd `/Rotate`) through move, turn, delete, merge and open, then Save, a PDF.js read back and a second Save; and an Undo model over 500 seeds. `textedit-sm.test.ts`: 120 seeds of retypes in the three standard fonts, Tj and TJ, with Black out boxes over whole lines, over two rounds of Save and reopen; covered text is gone from the whole file. About 7 s together. |
| sm-design-engine | a5099f75 | Two fixes (below). `media-sm.test.ts` (0dfb87fd, aa391c91): planSize over 4,000 random sources, 3,000 retry walks, 2,000 GIF walks and 1,500 queue runs under the runners' protocol. `test/undo-sm.test.mjs` (3d5a3444): app.js's record, commit, undo and redo over 1,500 seeds with hand-driven timers. |

### Bugs fixed (each in its own commit, with a test that fails without it)
- HomeNet 8add12dc (`packages/core` `ping-engine.ts`): one probe the native bridge failed (HANDSHAKE_FAILED, a lost native context) ended the whole diagnostics run with an error. It now counts as one lost probe.
- AI hub client 7987b081 (`contract.ts` `mergeEmbeds`): an embed request of more than 8 texts goes out in batches; if the owner changed the Embeddings model in AI hub between two batches (same dimensions), the reply named only the first model, so Nexus's model check passed and vectors from two models were stored side by side. Such a reply is now `provider-error` and the caller tries again.
- PDF Editor 84bc0908 (`pages.js` `addOutline`): a closed bookmark's `/Count` was minus its direct children; the PDF spec asks for minus every bookmark that shows once it is opened, so a closed part holding an open chapter saved too small a count.
- PDF Editor fc1fac3b (`pages.js` `undoTarget`, `core.js`): after the owner deleted a page, each Undo first took back that page's items one by one, so Undo seemed to do nothing. It now skips items on pages no longer in the file.
- Design Editor 6854ed19 (`media-core` `budget.ts`): with the encoder's measured correction over 1, a "too long" refusal named a length that was itself refused (the owner trimmed to it and was refused again). The length now uses the same correction, the sound tier that length would get, and one bps of room for rounding.
- Design Editor 3d5a3444 (`design-editor-engine` `app.js`): Redo did not commit an edit still inside its 150 ms wait, as Undo does, so a Redo right after an edit brought back the undone state over it and the edit was lost.

Checked and not a bug:
- A non-canonical bracketed host saved in the popup (`[::1.2.3.4]`, `[:]`) reads as written on the phone and in the extension; Chrome never sends such a host, so the login matches no page (fails closed).
- The ping engine's fallback now also turns a wholly missing native module into a run of lost probes rather than an error screen; the result reads 100% loss.
- The Mac media runner can still publish a job cancelled during its final copy, and starts one more size attempt when the cancel lands between attempts (it stops at that attempt's end). Android's service is not affected (`aborted` guards every step). Not changed: the runner needs Electron to test (Next).

### Mutation pass
Each mutant flipped one condition in a scratch or part worktree and was never committed. 130 mutants were run over the guards each part touches. 112 were killed by the suites, 13 by new tests (2404bb65, 67174f33, 70d410ff, ecd94696, aa391c91, each checked by re-applying its mutants), and 5 are equivalent:

| Part | Mutants | Killed | New test | Equivalent |
|---|---|---|---|---|
| sm-autofill (registrable domain, host rules, ports, the PSL, the service's fill, TOTP and capture checks) | 32 | 27 | 3 | `nord-mixed` (the same host gives the same registrable domain) and `psl-idn-rule` (the bundled list has no upper-case ASCII rule) |
| sm-netlens-core (the sweep clamp, probe ports and timeout, RST, loss, home-watch order, wake, tags, new devices, QR, IGD) | 43 | 36 | 5 | `native-limit` (the plan is already clamped to 254 hosts) and `rtt-null` (a null RTT stays null either way) |
| sm-aihub-client (versions, batches, fallback, errors, attachments; Kotlin `HubLimits` and `Kinds`) | 25 | 23 | 2 | none |
| sm-pdf-engine (copied pages, bookmarks and counts, turns, Undo, edits under a box) | 10 | 9 | 0 | `turn-base` (a negative `/Rotate` such as -90 reads as 270 in every reader) |
| sm-design-engine (the size budget and too-long length, retries, GIF, the queue, Undo and Redo) | 20 | 17 | 3 | none |

### Gates on wave-21
- `pnpm -r --workspace-concurrency=2 --no-bail --config.verify-deps-before-run=false test`: exit 0. Node tests 4611 pass, 0 fail (Wave 20: 4574). Autonomous Browsing vitest 661 pass in 34 files.
- `pnpm typecheck`: exit 0.
- Release tests: 126/0 (Wave 20: 124).
- `gate.sh --all`: 28 projects, 0 errors.
- Harness, run one module at a time: 17 modules, 4167 tests (Wave 20: 4163; the new `UrlMatchVectorsTest` and `HubLimitsVectorsTest`), 0 failures, 0 errors, stubcalls=0 in every module.

Phone checks: "Wave 21 (NOT RUN, after a release)" in `phone-checks.md`.

## Decisions taken
1. This phase-lead session had no Agent tool. The lead built each part itself, one at a time, and every review was a self-review: security review for autofill and Black out; code review for the rest.
2. HomeNet: a probe the native bridge fails counts as unreachable (lost), so the run finishes with its loss figure instead of stopping.
3. AI hub client: batches from two embedding models fail the whole request as `provider-error` (not `version` or a silent pick of one), so Nexus pauses and retries the item, and no fallback key is used.
4. PDF Editor: Undo still takes back added items only; a deleted page or a text edit is not undone (no new feature). Undo skips items on deleted pages.
5. Design Editor: the media-core queue reducer keeps its current transitions (a late done after a cancel still reads done, so a published file is never shown as cancelled); the Mac runner's cancel race is left for a session that can run Electron.
6. The Wave 20 review's R2 question: the installed types do not declare `onlyIf`, so the first manifest write stays an owner check (Next).
7. Mutation pass: the five equivalent mutants above stay unkilled; no source change was made to kill them.
8. AGENTS.md is unchanged: each fix makes the code do what it already says.

## Next
- Owner: deploy `tools/store-api`, then with the bearer: `curl -sI -H 'accept-encoding: gzip' -H 'authorization: Bearer …' <api>/manifest.json` shows `x-manifest-etag`; a manifest write with a stale `If-Match` gets 412; the first write to a new bucket (`If-None-Match: *`) works. Until the deploy, the release tool refuses to release.
- Run "Wave 21 (NOT RUN, after a release)" and the earlier waves' unrun checks in `phone-checks.md` after the next release.
- Design Editor on the Mac (needs Electron): stop the size retry loop when the job was cancelled between attempts, and decide whether a cancel during the final copy should delete the published file.
- The standing order continues: test the existing apps, find bugs and fix them.
