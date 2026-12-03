# Wave 29: handoff (the owner's open decisions put in place)

The owner told us on 2026-12-03 to go with our own recommendations on the open decisions in
`waves-24-27-summary.md` ("Decisions") and to-do 2 of `waves-17-23-summary.md`. Done solo.

Branch `wave-29` was cut from `wave-28` at aa426e1a. Each part was on its own `w29/<part>` branch and worktree
(`/home/user/apps-hub-wt/w29-<part>`), merged `--no-ff` into `wave-29`.

## Start here (a fresh session)
Same as Wave 23 (`docs/handoffs/wave-23.md`, "Start here"). A new worktree needs `pnpm install --offline
--frozen-lockfile --ignore-scripts`.

## Rules (unchanged)
Usage check (`get_session`) before each part, merge and the gates; commits by Haroon Mukhtar only, no trailers; no push,
PR, release, deploy, phone, Electron run or Chrome e2e; no new dependency; `@apps-hub/ui` only; AGENTS.md privacy rules
stay true. Every usage check this wave read "allowed" (five_hour, not overage), so no stop was needed.

## Commits
| Part | Commit | Merge on `wave-29` |
| --- | --- | --- |
| Deputy repeating payments (`w29/deputy`) | 680c2360 | 42157bcc |
| Store descriptions, ST3 (`w29/store`) | 02d28609 | d7e9db61 |
| Songs, font, health text, call log, docs only (`w29/decisions-docs`) | 87f979f0 | 6254f6b5 |
| Strongroom licence | none: the text could not be fetched | |

## Decisions and what changed
1. **Deputy repeating payments: skipped.** `ScheduledRun.PAYMENTS_ALLOWED` is `false`. A repeating task whose text reads
   like a payment (`ScheduledRun.readsLikePayment`: the existing money words plus `PaymentGate.readsLikePayment`)
   never starts on its schedule: `ScheduledRun.begin` returns `Failed(NO_PAYMENTS)` and `Schedules.start` logs the skip
   and posts the existing "Deputy skipped <name>" notification with Run now. Only the owner's Run now tap
   (`Schedules.runNow`, `begin(byOwner = true)`) starts it, still behind the blockers (unlocked phone, service on, key,
   not busy) and the unchanged confirmation gate. Saving is no longer refused: `saveSchedule` returns
   `notice` (`ScheduledRun.PAYMENT_NOTICE`, one sentence), and the Repeating tab (and History's "Repeat this task")
   shows it after Save and when such a task is switched back on. Imported payment-like tasks are added, switched off,
   like any other. The skip text is now "This task reads like a payment, so Deputy didn't start it by itself. Tap Run
   now to start it; Deputy still asks you before it pays." The Repeating header says a task that pays waits for Run now.
   Tests: `ScheduledPaymentTest` (rewritten: a scheduled payment-like task never starts, a plain one does, Run now
   starts it, Run now still meets blockers, the notice is one sentence), `ScheduleTest`, `AgentLoopTest` (Pay goes
   through Run now to the same gate), `ScheduleStateMachineTest` (no payment-like task ever starts on its schedule;
   Run now starts any task with nothing in the way), and `repeat.test.ts` (wiring). AGENTS.md (Deputy) and
   `docs/deputy/SPEC.md` updated.
2. **Store one-line descriptions (ST3): done.** `packages/store-manifest` has an optional `description`
   (`DescriptionSchema`: control, format and line/paragraph separator characters refused before trimming, then 1 to
   120 characters). `tools/release/src/apps.ts` carries one line per Store app and `releaseAndroid` writes it;
   `upsertAndroidRelease` keeps a published description when a release brings none. The Store shows it first under the
   app's name on the list row and under each app in Setup and health (the Store has no separate detail screen; Setup
   and health is its per-app view). `descriptionLine` and `descriptions` are in `src/present.ts`. An old manifest
   parses and shows no line; the Kotlin update check reads with `org.json` and ignores the field. `tools/store-api`
   does not read manifest fields (it stores and serves the bytes), so it needed no change; a test shows the field is
   served byte for byte. Tests: store-manifest (+4), release (`apps.test.ts` checks every line: valid, one sentence,
   no emoji, no marketing words or personal details; `rollback.test.ts` checks the release writes it), store
   (`api.test.ts`, `store-ux.test.ts`), store-api (+1). AGENTS.md (Store) and `docs/app-store.md` updated.
   The lines:
   - HomeNet: Shows what is on your Wi-Fi network and helps you check your router and your connection.
   - TunnelWall: Connects to free VPN Gate servers or your own WireGuard servers, and can block the internet while the VPN is off.
   - Nexus: Keeps your PDFs, scans, notes and recordings in one searchable library, with optional AI through AI hub.
   - Design Editor: Makes cards, posters and reels from your photos and videos, with editing tools that run on the phone.
   - Store: Installs your apps and keeps them up to date.
   - Deputy: Does tasks in your other apps for you, and asks before it sends, pays or deletes anything.
   - Strongroom: Keeps your passwords and cards in an encrypted vault on the phone and fills them in for you.
   - Inflow: Saves your notifications, texts and chosen emails in an encrypted archive and keeps track of your spending.
   - Clipboard: Keeps what you copy for longer, so you can find it and paste it again later.
   - Halo: Lights the screen edge to your music and adds an always-on display and a pill around the camera.
   - AI hub: Holds your Gemini and Groq keys in one place and lets the apps you allow use AI.
3. **Reel songs: none bundled.** Recorded in `docs/design-editor/reel-redesign.md` (question c) and AGENTS.md. No code.
4. **Cinematic title font: the phone's own serif, no font file.** Recorded in `reel-redesign.md` (fonts, preset
   table, new question e) and AGENTS.md. No code.
5. **Inflow health text through AI hub: confirmed.** AGENTS.md (Inflow) now says "owner decision 2026-12-03:
   confirmed". Both switches stay off by default with the consent copy. No code.
6. **AI hub call log: kept as it is.** Recorded in AGENTS.md (AI hub) and `docs/handoffs/ai-hub.md`. No code.
7. **Strongroom Unicode License v3: NOT pasted.** `curl https://www.unicode.org/license.txt` got a 403 from the
   session's egress proxy (www.unicode.org is not an allowed host) and the web fetch tool could not resolve the host,
   so nothing was fetched and the TODO in
   `apps/strongroom/modules/strongroom-vault/android/src/main/resources/idna-uts46.txt` stays, untouched. No text was
   written from memory. To finish: allow www.unicode.org in the session's network settings (or do it on the Mac),
   check the text is headed "UNICODE LICENSE V3", and paste it verbatim as `#` lines at the TODO. The Strongroom JVM
   tests that read the file pass as it is (below). `waves-17-23-summary.md` to-do 2 says so.

## Gates on `wave-29` (actual output)
- `pnpm test` (pnpm -r, 51 of 52 workspace projects in scope): rc 0; 4,819 TS tests passed, 0 failed (4,809 in Wave 28
  plus 10 new), plus the autonomous-browsing vitest suite: 36 files, 666 tests passed.
- `pnpm typecheck`: rc 0, no errors.
- Release tool tests (`node --test tools/release/src/__tests__/*.test.ts`): 130 passed, 0 failed.
- `/home/user/jvmcheck/gate.sh --all`: 28 modules and apps, all errors=0.
- `run.sh`: deputy-agent tests=568, strongroom-vault tests=761 (`HostVectorsTest` 4 and `UrlMatchVectorsTest` 2, which
  load `idna-uts46.txt`, also run alone), store-installer tests=64; all failures=0 errors=0 stubcalls=0.
- `git diff wave-28 wave-29 -- pnpm-lock.yaml`: empty.
- Authors `wave-28..wave-29`: all Haroon Mukhtar <51625372+haroongondal@users.noreply.github.com>; no Co-Authored-By or
  "Generated with" lines.

## Review fixes
An independent review of Wave 29 found four minor issues (nothing blocking). They were fixed on `w29/w29-review-fixes`
(`/home/user/apps-hub-wt/w29-w29-review-fixes`, commit 6801424e, merged `--no-ff` as 76d1953a), each with a test
that fails before the fix:
1. **Deputy: nothing pinned that only Run now sets `byOwner`.** `Schedules` needs Android, so the JVM harness cannot
   reach it; `repeat.test.ts` now pins its source: exactly one `byOwner = true` (in `runNow`), the
   `private fun start(..., byOwner: Boolean = false)` signature, and `fire` calling `start(c, s, dueAt)` with no
   `byOwner`. Both edits the review named (fire passing `byOwner = true`, the default flipped to true) fail it. No Kotlin
   changed.
2. **Descriptions let invisible characters through.** `DescriptionSchema` now also refuses surrogates, private-use and
   unassigned code points, every `Default_Ignorable_Code_Point` (U+3164, U+034F, variation selectors), U+2800 and
   U+3164 by name, and more than three combining marks in a row (Urdu and Arabic vowel marks still pass). The bad list
   in `manifest.test.ts` has these inputs (100 stacked U+0301 included); the test file now writes every invisible
   character as an escape.
3. **A release with an undefined description erased the published one.** `upsertAndroidRelease` uses
   `app.description ?? existing?.description` and writes no key when neither has one. Test: "a release whose
   description is undefined keeps the published one".
4. **A publish dropped fields the tool does not know.** The manifest, app, Android and iOS schemas are now
   `z.looseObject`: unknown fields survive the release tool's read, upsert and write, and every known field is checked
   as strictly as before. Test in `publish.test.ts`: "a field this tool does not know survives a publish" (top level,
   app and Android entry). Two older store-manifest tests that expected unknown fields to be dropped now expect them
   kept. `docs/app-store.md` says to release only from current `main` (an older tool would wipe the descriptions).

Gates on `wave-29` after the merge (actual output): `pnpm test` rc 0, 4,824 TS tests passed, 0 failed (4,819 plus 5
new), autonomous-browsing vitest 36 files, 666 tests passed; `pnpm typecheck` rc 0, no errors; release tool tests 131
passed, 0 failed; store-api worker tests 24 passed, 0 failed. No Kotlin changed, so no JVM run was needed.
`git diff wave-28 wave-29 -- pnpm-lock.yaml` is empty; every commit is by Haroon Mukhtar with no trailers.

## Phone checks
Under "Wave 29 (NOT RUN)" in `phone-checks.md`: Deputy (payment-like repeating task skipped with Run now, Run now
starts it and still meets the gate, plain tasks still start) and Store (descriptions after the next releases; an old
manifest shows no line).

## Next
- Paste the Unicode License v3 text (item 7) before releasing Strongroom.
- The descriptions reach the Store with each app's next release.
- The Mac gates and phone checks for Wave 29.
