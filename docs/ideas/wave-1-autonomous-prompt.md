# Wave 1 from ideas round 3, autonomous run: small slices, one agent per app folder

You are the lead of a build job in /Users/outsentia/Documents/apps-hub. Build the Wave 1 slices below, each in its own app folder, test them, and leave them committed on local branches for the owner to review.

**The owner is offline for a long time and has pre-approved this run.** Work from start to finish without asking anything. The owner's decisions are already made (section 1). Any spec, design or plan you or a skill writes counts as approved. Section 0.1 says how to rule on everything else.

**Base:** `origin/main`. This prompt was checked against 4a9fadb0 (2026-11-27). If main has moved past that, check each item's file:line before starting, and list any drift in the handoff.

**Source:** the ideas come from `docs/ideas/round-3.md` (branch `ideas/round-3`, which may exist only as a bundle). This prompt is self-contained: each item names its evidence.

## 0. Rules

### 0.1 Autonomy

- **Never wait for a person.** Do not use AskUserQuestion, EnterPlanMode or ExitPlanMode, and never end a turn with a question.
  - When a skill or workflow asks for approval of a spec, design or plan (brainstorming, writing-plans, a "does this look right?" step), treat it as approved.
    - Write the document to `docs/handoffs/wave-1/` on the `wave-1` branch, mark it "Approved by the owner in advance (autonomous run)", and continue.
  - When a choice is open, rule on it yourself and write a line in the handoff: `Ruling: <what> — <why> — <cost if wrong>`. Prefer, in this order:
    1. the option that keeps privacy and the owner's rules (section 0.3);
    2. the smaller change;
    3. the option that is easy to revert.
- **Park, don't stop.**
  - Park an item, with the reason and what was tried, and move on to the next, when:
    - it is blocked, or
    - it breaks a gate you cannot fix in two attempts, or
    - it turns out to need something this prompt forbids (a new dependency, a schema change not named here, a phone check, a change outside its folder).
  - A parked item never blocks the other folders.
- **Allowed stops:** exactly two.
  - The whole wave is finished and reported.
  - Your own context reaches about 85%. Finish the current step, write a dated resume prompt into `docs/handoffs/wave-1.md`, commit it, and stop.
  - To make the second unlikely, keep your own context small:
    - delegate every implementation, review and gate run to agents;
    - ask each agent for a report of at most 300 words;
    - never paste test output or diffs into your own context beyond the pass/fail line and the failing test names.
- **Out of scope, never done:**
  - Push, PR, merge, release, version bump, Worker deploy.
  - Anything on the phone.
  - Deleting branches or worktrees other sessions made.
  - Touching another session's uncommitted files.
  - These are not "ask first" items; they are simply left for the owner.

### 0.2 Working rules

- **Nothing reaches main or the phone in this run.** No push, no PR, no merge, no `pnpm release`, no version bump.
  - If the owner says go later, follow the release order in `docs/handoffs/phone-checks.md` (about lines 57-64): AI hub, then Deputy, then the rest.
  - Merges carry `[skip ci]`; releases run locally with `pnpm release <id>`.
- **Commits:** the owner is author and committer. Check that `git config user.name` is Haroon Mukhtar before the first commit. No Co-Authored-By line, no "Generated with" line, and no Claude name in any commit or PR text.
- **Worktrees:** do not switch branches in the main checkout; other sessions have uncommitted work there.
  - Run `git fetch origin`.
  - Create one worktree per app folder at `/Users/outsentia/Documents/apps-hub-wt/w1-<app>`, on branch `w1/<app>` from `origin/main`.
  - Create an integration worktree on `wave-1` that merges them at the end.
- **Multi-agent:** use `cd-engineering-tools:parallel-agents-coord`, never superpowers:subagent-driven-development.
  - One implementer per app folder; at most 10 agents alive at once, reviewers included.
  - Each implementer works only in its own worktree.
  - No dependency is added in Wave 1, so `pnpm-lock.yaml` must not change. An agent that thinks it needs a dependency stops and reports.
- **The phone is out of scope for this run.**
  - Do not run adb, and do not claim the device.
  - Installs go only through the Store, never `adb install`, and the owner uses the phone too.
  - Prove all behaviour with JVM and node tests.
  - Write every phone check into `docs/handoffs/phone-checks.md` as NOT RUN, for after a release.
- **Repo rules (AGENTS.md and CLAUDE.md):**
  - Erasable TypeScript only, with `.ts` imports.
  - A new `*.test.ts` file runs only once it is added to its package's `test` script.
  - A new native function updates the TS contract, the adapter and the Kotlin side.
  - Screens use `@apps-hub/ui`; plain words, sentence case, no emoji.
  - Call `AppLinkTarget` before every share read, start or broadcast to a sibling.
  - New exported components get the same guard as their neighbours.
  - Use `pnpm run doctor`, not `pnpm doctor`.
- **Do not touch `packages/ui`** in this wave: a ui change makes every app update.
- **Respect the source-pin tests.** They read the code itself and fail on certain words or calls. Update a pin only when the item changes the thing it pins, and say so in the commit. In Inflow: `HubRoutingTest`, `HealthConsentWiringTest`, `DigestWiringTest`, `SiblingTrustWiringTest`.
- **Handoff:** keep `docs/handoffs/wave-1.md` on `wave-1`, with the ledger: agent, branch, commits, tests run with their real output, rulings, and the phone checks left. At about 85% context, stop and print a dated resume prompt instead of compacting.

## 1. Owner decisions (already made; do not ask)

1. **P1 medicine reminders after a reboot: yes.** The boot receiver re-arms them too. `DigestWiringTest`'s "summary only" pin is updated with it.
2. **P6 "your PIN has been reset" and "device registered" texts: leave as is.** The OTP check keeps treating them as codes (it fails safe). Only add a test that records today's behaviour, so a later change is deliberate.
3. **P4 money CSV export: not in this run.** It waits for the owner's backup decision.
4. **F9 Halo tiles and F4's Nexus launcher shortcuts: not in this run.** No phone result shows that HyperOS lists third-party tiles or shortcuts. F4's notification Stop action **is** in the run.

## 2. Work by folder

Each item says what to build, where, and how to prove it.

Path abbreviations:
- **K** = `apps/inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore`
- **PM** = `apps/pdf-editor-mobile`
- **KC** = `packages/knowledge-core`

### apps/inflow (agent: inflow)

- **P1. Medicine reminders after a reboot** (decision 1).
  - **What:** `DigestBootReceiver` in `K/android/DigestAlarm.kt` also calls `MedicineReminders.rearm(app)`. Today only `InflowListener.onListenerConnected` (`K/android/InflowListener.kt:29`) does. `rearm` must stay idempotent.
  - Update the class comment, and the pin in `DigestWiringTest.kt` (about line 54, which asserts the receiver names no `MedicineReminders`). `ManifestTest` already covers the boot action.
  - **Prove:** a JVM test that boot re-arms medicines once and the summary once. Fix the AGENTS.md Inflow sentence about what boot re-arms.
- **I1 slice. "Looks paid?" on a waiting bill.**
  - **What:** when a waiting BILL suggestion has a matching money-out transaction, its card shows "Looks paid?" with Done and Not yet.
    - A match is the same amount, within 7 days of the due date, and not an own transfer.
    - Compute the match when suggestions are listed (a ledger query), so there is no schema change.
    - Done uses the existing done move. Not yet hides the prompt for that one transaction.
  - **Never close a bill by itself.** The bill amount is "the largest number in the text" (`K/core/SuggestionRules.kt:35`, a marked shortcut), so matches can be wrong.
  - **Prove:** unit tests for a match and for near misses (another amount, 8 days off, an own transfer), and for Not yet.
- **I2. Dated to-dos in the digest, and a count in the briefing.**
  - **Digest:** `K/core/Digest.kt` (lines 51-64 hold the spent, bill and event lines today) gets a due-today and overdue to-do line. To-do titles count as personal, so a digest that shows one is `VISIBILITY_SECRET`, as today's rule does for personal lines.
  - **Briefing:** `K/core/Briefing.kt` and `K/android/BriefingSource.kt` (bills and events only today) get a code-built line "N to-dos due today": a count, never a title.
  - Keep AI and health words out of the briefing and summary files (`HealthConsentWiringTest`).
  - **Prove:** tests next to `DigestTest` and the briefing tests, including a hostile to-do title that must never reach the briefing.
- **P5. Ask AI finds names and words.**
  - **What:** `AskPlan(from, to, pkgs, money)` (`K/core/Ask.kt:19`) gains optional `words` and `sender`.
    - `askItems` (`K/android/SqlItemStore.kt:215`, called from `K/android/AiRunner.kt:205`) filters with `SearchText.likeTerms` (`K/core/SearchText.kt:19`) and the sender before it takes the newest that fit.
    - The plan prompt learns the two fields.
  - The never-send filters (OTPs, blocked apps, items saved before AI was turned on, the health rules) stay unchanged and are tested to stay so.
  - Do not add health words to `AiRunner.kt` (`HubRoutingTest`).
  - **Prove:** `AskRunTest` cases with a fake plan, including Urdu words.
- **P6 (Inflow part). Urdu and Arabic digits.**
  - **What:** fold U+0660–0669 and U+06F0–06F9 to ASCII before `OtpDetector.isOtp` (`K/core/OtpDetector.kt:33-38`) and before `Amounts`. Both use `\d`, which the JVM reads as ASCII only.
  - `isOtp` is the only guard before AI and the Nexus shares.
  - Apply decision 2.
  - **Prove:** `OtpDetectorTest` cases with Urdu-digit codes and amounts, and with "your PIN has been reset … call 1326".
- **P4. Money CSV export:** not in this run (decision 3).
- **No overlap with recent commits:** #113, #120 and #126 touched `autoReceipts.ts`, `TxnSheet.tsx` and the briefing refresh, not these files.
- **Gate:** `cd apps/inflow/android && JAVA_HOME=$JAVA_HOME ./gradlew :inflow-core:testDebugUnitTest :app:assembleDebug`, plus the app's `test` and `typecheck`.

### apps/pdf-editor-mobile, Nexus (agent: nexus)

Nexus changed a lot since the ideas review:
- "What do you know about me": `KC/src/profile.ts`, `PM/src/nexus/about-you.ts`.
- Plain-text answers.
- Text read from shared PDFs by a hidden reader: `PM/src/nexus/PdfTextWorker.tsx`.
- Offline Arabic and Urdu OCR in Scan text.

The branch `nexus-know-me-2` holds nothing beyond main. Read `docs/handoffs/nexus.md` (lines 68-75) first.

- **N1. Keep "what do you know about me" inside its limits** (new, from the re-read).
  - **Size:** one profile question can send about 52,000 characters in a single chat, with no overall cap:
    - up to 28 chunks of 1,200 characters (`KC/src/chunk.ts:3`)
    - 6 graph atoms
    - up to 3 CVs of 6,000 characters (`PM/src/nexus/about-you.ts:11-13`)
    - The fix: add a character budget in `Knowledge.ask` (`KC/src/knowledge.ts`, around 550-600) that trims the lowest-ranked sources first, with the CVs cut before the owner's own items. Inflow already had to cap its Ask request to stay under the provider's size limit.
  - **Probe embeddings:** the 7 probe sentences (`LIFE_AREAS`) are embedded again on every profile question; the phone run timed out at exactly that step (`nexus.md:73`).
    - The fix: store the probe vectors in `kn_meta`, keyed by the embedding model and dimensions, and re-embed only when that key changes.
  - No new data flow.
  - **Prove:** knowledge-core tests that a large library stays under the budget, that the trim order holds, and that the probes are embedded once per model key.
- **F1. Share and copy minutes, transcripts and Ask answers as text.**
  - Today every share in Nexus is a PDF (`PM/app/(tabs)/library.tsx:138`, `PM/app/editor.tsx:179`, `PM/src/cv/store.ts:57`, `PM/src/scan/export.ts:17`). Answers (`ExchangeView`, `PM/app/(tabs)/index.tsx:123-139`), minutes and transcript rows (`PM/app/item.tsx:124-190, 242, 382`) cannot even be selected.
  - **What:** a pure TS text builder in `PM/src/nexus/`:
    - minutes: summary, decisions, and actions with times
    - a transcript with times
    - an answer, with its sources' titles
  - Add Share (RN core `Share.share`) and Copy buttons.
    - For Copy, reuse the linked `TextOcr.copy` (`packages/text-ocr`, Android only, so guard for iOS) rather than adding expo-clipboard.
    - Leave the `NAME_NUDGE` line (`index.tsx:187`) out of copied answers.
  - Sharing happens only on a tap. Items read from other apps keep their read-only rules.
  - **Prove:** node tests for the builder with Urdu and English lines, added to `PM/package.json`'s `test` script.
- **F3. Open PDFs with Nexus.**
  - **What:** add a `VIEW` + `DEFAULT` filter for `application/pdf` to `ShareActivity` (`PM/modules/audio-chunks/android/src/main/AndroidManifest.xml:19-33`).
    - `ShareActivity.kt:29` rejects any action but SEND today.
    - `streamsOf` (lines 81-86) reads only `EXTRA_STREAM`, so add a branch that reads `intent.data`.
  - The file still passes through `ShareRules.sourceAllowed` (`core/ShareRules.kt:62`) and the "Add to Nexus?" screen. Nothing is stored before Add.
  - After Add, `PdfTextWorker` indexes it. `addPdf` (`PM/src/library/files.ts:23-40`) emits nothing, so emit the queue event the worker listens for, so that indexing starts at once.
  - **Prove:** `ShareRulesTest` cases for a VIEW intent (a `content://` source allowed; `file://` and Nexus's own authorities refused).
- **F4. Stop on the meeting notification.** No launcher shortcuts in this run (decision 4).
  - **What:** in `MeetingService.kt`, `notice()` (lines 38-53) gets a Stop action: a service PendingIntent handled in `onStartCommand` (lines 19-31) that calls `MeetingRecorder.stop(...)` (`MeetingRecorder.kt:63`) and then `stopSelf`.
  - The app then shows the existing "Save the meeting you were recording?" offer (`meetingState` returning 'unsaved', `PM/src/nexus/meeting-session.ts:27-32`). It never saves or discards by itself.
  - **Prove:** a JVM test for the action handling.
- **N2. Small fix:** `PdfTextWorker`'s set of PDFs already tried lives in memory (`PdfTextWorker.tsx:26`), so a PDF that times out costs up to 60 s on every launch. Keep the set in `kn_meta` with the item id and a try count, and give up after 3 tries. Also fix `nexus.md:74`, which still says the PDF fix is on a branch.
- **Gate:** `cd apps/pdf-editor-mobile/android && JAVA_HOME=$JAVA_HOME ./gradlew :pdf-scan:testDebugUnitTest :audio-chunks:testDebugUnitTest :nexus-links:testDebugUnitTest :text-ocr:testDebugUnitTest :app:assembleDebug`, plus the `test` scripts of `pnpm --filter pdf-editor-mobile`, knowledge-core and library-core, and `pnpm typecheck`.

### apps/clipboard (agent: clipboard)

- **I3. "Add to Inflow" on any text clip.**
  - Today only an IBAN gets it (`src/inflow.ts:9` `ibanTodo`, used at `src/smart.ts:65`).
  - **What:** offer it on every text clip except passwords, codes and clips marked sensitive. The title is the first 200 characters, the note is "From Clipboard", and there is no `dueAt`.
  - Inflow's ADD_TODO screen asks first. The Store-signed phone check already confirmed that link (`phone-checks.md:21`). Inflow to-dos never reach AI or a share, so nothing new leaves Inflow.
  - **Prove:** extend `src/__tests__/inflow.test.ts` and `ClipLinksTest`.
- **F8. "Save to Clipboard" and "Pin to Clipboard" in the text-selection menu.**
  - **What:** an exported activity for `ACTION_PROCESS_TEXT` in `modules/clipboard-core`'s manifest.
    - It shows a one-tap sheet: Save, Pin, Cancel.
    - It **never saves on launch alone**: any app can start it with planted text, such as a fake IBAN that later feeds Add to Inflow.
    - Cap the text at 2,000 characters and apply the same kind rules as a capture (codes store no text).
  - **Prove:** a JVM test for the cap and the kinds.
- **F7. Add search** (there is none today; the screen shows the newest 200, `App.tsx:11`, via `ClipStore.kt:132`).
  - **What:**
    - A search field on the home screen.
    - A native `search(q, limit, offset)` in `ClipStore`.
    - Matching in Kotlin after folding the text with a mirror of `packages/library-core/src/normalize.ts`, kept in step with shared test vectors (the way Inflow's `SearchText.kt` mirrors it).
  - No schema change. The bubble stays as it is (it must not take focus).
  - **Prove:** a JVM test with 500 clips, including Urdu and Arabic variants.
- **Gate:** `cd apps/clipboard/android && JAVA_HOME=$JAVA_HOME ./gradlew :clipboard-core:testDebugUnitTest :app:assembleDebug`, plus `test` and `typecheck`.

### apps/store (agent: store)

- **F2. Update all.**
  - **What:** one button when two or more updates are pending.
    - Install one app at a time, in the foreground, and wait for `InstallResultReceiver` before the next.
    - The order is AI hub first, then Deputy, then the rest (matching `phone-checks.md`'s release order), and **the Store last**: installing the Store ends the queue.
    - On Xiaomi each app still needs a tap (`Installer.kt:94`). Say so on the button's first use.
    - A failure or a Cancel stops the queue with a plain message.
  - Write F2's text in its own section of `docs/app-store.md`; that file just gained a rollback section.
  - **Prove:** a pure TS test of the queue order and of stopping on a failure or a cancel.
- **P7 (Store part). The Autostart card for background checks.**
  - **What:** `needsAutostart` is `Object.hasOwn(SERVICES, app.id)` (`src/health.ts:127`), with `SERVICES` (lines 13-21) holding deputy, clipboard, halo and inflow. Give it its own list that also holds `netlens` (background who's-home check) and `open-tunnel` (Shields' network watch).
  - Leave Strongroom out: it has no background job.
  - The card's steps passed the phone check (`phone-checks.md:13`, check 8).
  - **Prove:** extend `health.test.ts`.
- **Gate:** `cd apps/store/android && JAVA_HOME=$JAVA_HOME ./gradlew :store-installer:testDebugUnitTest :app:assembleDebug`, plus `test` and `typecheck`.

### apps/ai-hub (agent: ai-hub)

- **I4. Serve the `health` row.**
  - The contract lists `ai-hub` (`packages/app-link-contract/src/health.ts:27`) and the Store shows "Not reported". The hub manifest (`apps/ai-hub/modules/ai-hub-core/android/src/main/AndroidManifest.xml`) has only the AI_HUB permission and the service; apiVersion 3 (#115) changed neither.
  - **What:**
    - Declare and use `com.haroon.permission.AUTOPILOT` as the other apps do.
    - Add a provider on `com.haroon.aihub.applink` that serves only `health`, through `appHealthShare('ai-hub')`:
      - accessibility and listener null
      - `ai_source` none
      - `last_seen_at` from a heartbeat written when the hub opens or serves a call, never by a query
    - Copy `AppLinkGuard` and `AppLinkCaller` from `packages/app-link-contract/android/`, changing only the `package` line, and register the copies in `copies.test.ts`.
    - Leave the AI_HUB entries as they are (`ClientContractTest` and `RequestTest` pin them).
  - No key data goes in the row. A key-status column is out of scope.
  - **Prove:** a provider JVM test (the signed caller allowed, an unsigned caller refused, a query writes nothing), plus the Store's health tests.
- **Gate:** `cd apps/ai-hub/android && JAVA_HOME=$JAVA_HOME ./gradlew :ai-hub-core:testDebugUnitTest :app:assembleDebug`, plus the app-link-contract tests.

### apps/halo (agent: halo)

- **P2 (Notch part). "Enabled but stopped".**
  - `src/IslandScreen.tsx:16` is `notchStatus(NotchIsland.isRunning())`, with only 'on' and 'off' (`src/island/status.ts`).
  - **What:** add a module function that reads whether the Notch accessibility service is enabled in Settings, and map three states: off, on, and enabled but stopped.
  - Copy Clipboard's wording and steps (`apps/clipboard/App.tsx:145-162`): turn it off and on, and allow Autostart.
  - **Prove:** extend `island-status.test.ts`.
- **F9. Tiles:** not in this run (decision 4).
- **Gate:** `cd apps/halo/android && JAVA_HOME=$JAVA_HOME ./gradlew :halo-engine:testDebugUnitTest :notch-island:testDebugUnitTest :app:assembleDebug`.

### apps/deputy (agent: deputy)

Deputy now asks AI hub first and falls back to its own key (#116, not released). Nothing below touches that code.

- **P2 (Deputy part). "Enabled but stopped".**
  - **What:** `getServiceState` (`DeputyAgentModule.kt:71-82`) reads only Settings.Secure. Add `connected`, true while `DeputyAccessibilityService.instance` is set (`android/DeputyAccessibilityService.kt:14-15`, cleared at lines 23-24), and split the Setup notice the same way as Halo.
  - No "Deputy was stopped" notification: a process HyperOS kills gets no `onUnbind`. The health row stays as it is.
- **I6. Ping Halo when a gate opens or closes.**
  - **What:** send the data-free `com.haroon.autopilot.CHANGED` broadcast to `com.haroon.halo` only: explicit, no extras, permission AUTOPILOT, sent after `AppLinkTarget.trustedReceiver` (already copied in, `applink/AppLinkTarget.kt:39`).
    - Send only while the `waiting` link share is on (`OwnerStore.linkShares` "waiting", `android/OwnerStore.kt:128`).
    - Send at most once a minute: copy the 60 s limiter from Inflow's `K/core/ChangedPing.kt`.
    - Hook it at gate open and close (`core/Gate.kt`, around line 30; gates live at `AgentRuntime.kt:42`).
    - Add `<package android:name="com.haroon.halo"/>` to `<queries>` (`modules/deputy-agent/android/src/main/AndroidManifest.xml:82-90`, which lists only Inflow).
  - Background: Deputy's `waiting` share already carries the live `waiting_for_ok` row. A gate times out at 5 minutes, while Halo re-reads every 15.
  - Note the open phone finding: a shell `am broadcast` of CHANGED to Halo was not visibly refused (`phone-checks.md:27`). Don't rely on Halo's receiver guard in tests; test Deputy's send rules.
  - **Prove:** a JVM test for when it sends, and that the switch off or an untrusted receiver means no send.
- **I1 (Deputy part). Tell Inflow a bill was started.**
  - **What:** PROPOSE_TASK's `ref` is validated (`core/Proposal.kt:24`) but dropped: `Proposal` (line 7) has no field for it, and `from()` (lines 35-44) leaves it out. Inflow's Pay with Deputy sends the suggestion id there.
    - Carry `ref` in `Proposal`.
    - When the owner taps Start on such a draft, write `started` for that suggestion through Inflow's update path (`AutopilotProvider.update` accepts it; Deputy already writes state for replies in `RunSuggestionActivity.kt`), after `AppLinkTarget.trustedProvider`.
    - A cancelled draft writes nothing.
  - **Prove:** JVM tests: Start writes; Cancel writes nothing; a missing or untrusted Inflow means no write.
- **Gate:** `cd apps/deputy/android && JAVA_HOME=$JAVA_HOME ./gradlew :deputy-agent:testDebugUnitTest :app:assembleDebug`.

### apps/netlens, HomeNet (agent: homenet)

- **P7 (HomeNet part). "Last check ran …".**
  - **What:** add `lastCheckAt` to `HomeWatchStore`, written **only** by the background worker (`HomeWatchWork.kt`). The existing heartbeat is also written when the app opens, so it can't serve.
    - Return it from `status()` (`HomeWatchStore.kt:106-121`).
    - Since #119, the JS side goes through `packages/core/src/home-watch-controller.ts`, so add the field to its binding type.
    - `src/components/BackgroundChecks.tsx` shows "Last check ran 40 minutes ago".
    - When that is older than three times the chosen interval, show a Notice with the Autostart and battery steps (the Store card's wording).
  - **Prove:** a Kotlin JVM test that opening the app does not move it and a worker run does; a `packages/core` test of the stale rule.
- **Gate:** `cd apps/netlens/android && JAVA_HOME=$JAVA_HOME ./gradlew :netlens-core:testDebugUnitTest :app:assembleDebug`, plus `pnpm --filter @apps-hub/core test`.

### apps/strongroom (agent: strongroom)

- **P6 (Strongroom part). Urdu and Arabic codes.**
  - **What:** in `core/SmsCodes.kt:23-26`, fold Arabic-Indic and Persian digits to ASCII and add رمز، كود، کوڈ، تصدیق، التحقق to `KEYWORD`. Mirror the keywords in `FormDetector.OTP_WORD` (`FormDetector.kt:91`).
  - Leave the extension (`apps/strongroom-extension/src/content.ts:33`, now 0.5.0) for a later version, unless a test keeps the two lists in step.
  - **Prove:** `SmsCodesTest` and `FormDetectorTest` cases.
- **F10. Generate button in Add and Edit.**
  - **What:** add a module function over `PasswordGenerator` (`core/PasswordGenerator.kt`, today used only at `StrongroomAutofillService.kt:21`) to `StrongroomVaultModule.kt` and `modules/strongroom-vault/src/index.ts`, with length and symbols options.
  - Add a Generate button by the login password field (`src/EditScreen.tsx`, about line 169).
  - #122 rewrote EditScreen for pass expiry and Wi-Fi passes, so build on its current state; the Wi-Fi password field (about line 214) does not get the button. Nothing is logged.
  - **Prove:** `PasswordGeneratorTest`. The phone check needs the owner's hands (screenshots are blocked).
- **Gate:** `cd apps/strongroom/android && JAVA_HOME=$JAVA_HOME ./gradlew :strongroom-vault:testDebugUnitTest :app:assembleDebug`.

### Sweep after the folder agents merge into `wave-1` (agent: sweep)

- **P3. arm64-only APKs.**
  - **What:** set `reactNativeArchitectures=arm64-v8a` (line 31 of `android/gradle.properties`) in ai-hub, clipboard, deputy, halo, netlens, open_tunnel_vpn and store. Inflow, Strongroom, Nexus and Design Editor already ship arm64 only; Strongroom went from 73.6 to 36.6 MB this way.
  - Add a guard test, because a fresh prebuild resets the file.
  - Note in `docs/toolchain.md` that x86 emulator builds need `-PreactNativeArchitectures=x86_64`.
  - **Prove:** each app's `:app:assembleDebug`. Record each APK's size before and after in the handoff.

## 3. Works with the other apps (CLAUDE.md)

- **Gives:**
  - Deputy tells Inflow a bill started (I1) and tells Halo a gate is waiting (I6).
  - AI hub tells the Store it is alive (I4).
  - Clipboard and Nexus hand text out only on a tap (I3, F1, F3).
- **Uses:** Inflow's ADD_TODO screen (I3), Inflow's suggestion state (I1), Halo's re-read on CHANGED (I6).
- **Channel:** AI hub newly joins it, with a health row and no personal data. No new share carries personal data, and no new switch is needed.
- **Privacy rules:**
  - OTPs, Strongroom content and blocked items never cross.
  - The briefing gets a to-do count, not titles.
  - Nothing starts without the owner's tap; F8 asks before saving.
  - N1 sends less than today, never more.

## 4. Review and finish

- **Order:**
  - Start all folder agents at once (Inflow, Nexus, Clipboard, Store, AI hub, Halo, Deputy, HomeNet, Strongroom: 9 agents).
  - Then run the reviews.
  - Run the sweep only after every folder is merged into `wave-1`.
  - Stay at or under 10 agents alive at once.
- **Review only the risky commits,** with the invariant-reviewer or security-engineer agent:
  - I4 (a new exported provider)
  - I6 (a broadcast)
  - F8 and F3 (new exported intent filters)
  - P6 (the OTP guard)
  - I1 (suggestion state across apps)
  - P1 (alarms)
  - N1 (what goes to AI)

  Review the rest of each folder in one batch. At most one fix round per finding, each with a test that fails without the fix.
- **Merge** each `w1/<app>` into `wave-1`. Then, from a clean export (`git archive HEAD`), run `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm typecheck`, `pnpm run doctor`, and every app gate above. Report the real output.
- **Docs:** a docs-keeper agent updates the AGENTS.md paragraph for each changed behaviour:
  - Inflow: boot, digest, briefing and Ask
  - Nexus: VIEW, Stop, Share/Copy and the Ask budget
  - Clipboard: the selection menu and search
  - AI hub: the provider
  - Deputy: the ping and the write-back
  - HomeNet: last check
  - Store: Update all and the Autostart list
  - Strongroom: codes and the generator

  Also update the handoffs and add the post-release checks to `docs/handoffs/phone-checks.md` as NOT RUN.
- **Commit** on the branches with the owner as author and no Claude lines. Do not push.
- **Report in chat:**
  - what was built per folder, with commits
  - test and gate results
  - what was skipped and why
  - your rulings
  - the phone checks left for after a release
- **Final report:** write it at the top of `docs/handoffs/wave-1.md`, and print it in chat:
  - what was built per folder, with commits
  - what was parked and why
  - every ruling
  - the test and gate results
  - the phone checks left for after a release
  - the exact commands the owner can run on return: push `wave-1`, open a PR, and release in the order from `phone-checks.md`

  Do not run any of those commands, and do not end with a question.
