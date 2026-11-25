# Wave 1 from ideas round 3: small slices, one agent per app folder

You are the lead of a build job in /Users/outsentia/Documents/apps-hub. Build the Wave 1 slices below, each in its own app folder, test them, and leave them ready for the owner to review. Date: 2026-11-25 or later. Base: `origin/main` (8631d144 when this was written; use the current tip).

The ideas come from `docs/ideas/round-3.md` on branch `ideas/round-3`. That branch may exist only as a local bundle; if `git branch --list ideas/round-3` is empty, this prompt is self-contained. Each item below names its evidence, so you do not need the report.

## 0. Rules

- **Nothing reaches main.** CI releases every Store app touched by a push to main, and the owner decides every release. No merge to main, no push, no PR, no release, no version bump, unless the owner says go in this session.
- **Commits:** the owner is author and committer (check `git config user.name` is Haroon Mukhtar before the first commit). No Co-Authored-By line, no "Generated with" line, no Claude name anywhere in a commit or PR text.
- **Do not switch branches in the main checkout**; other sessions have uncommitted work there. Run `git fetch origin`, then create one worktree per app folder under `/Users/outsentia/Documents/apps-hub-wt/w1-<app>` on branch `w1/<app>` from `origin/main`, plus an integration worktree on `wave-1` that merges them at the end.
- **Multi-agent:** use `cd-engineering-tools:parallel-agents-coord` (never superpowers:subagent-driven-development). One implementer per app folder, at most 10 agents alive at once, reviewers included. Each implementer works only in its own worktree and folder. No dependency is added in Wave 1, so `pnpm-lock.yaml` must not change; if an agent thinks it needs one, it stops and reports.
- **Phone:** the owner and other sessions use the phone too. Claim `device:<ro.serialno>` with coord before installing or driving it, and release it after. Only the lead (or one agent the lead names) touches the phone, one run at a time.
- **Links between apps cannot be phone-checked on debug builds** (debug builds are not on the shared signing key, so signature-guarded shares and actions refuse them). Prove link behaviour with JVM and node tests; list the phone checks the owner should run after a release.
- **Follow AGENTS.md and CLAUDE.md:**
  - Erasable TypeScript only, with `.ts` imports.
  - A new `*.test.ts` file runs only once it is added to its package's `test` script.
  - Every new native function touches the TS contract, the adapter and the Kotlin side (no Swift for these Android-only apps).
  - Shared UI from `@apps-hub/ui`; plain words, sentence case, no emoji.
  - `AppLinkTarget` before every share read, start or broadcast to a sibling.
  - New exported components get the same guard as their neighbours.
- **Do not touch `packages/ui`** in Wave 1: a ui change releases all 11 apps.
- **Handoff contract:** keep `docs/handoffs/wave-1.md` on `wave-1`, with the ledger (agent, branch, commits, tests run with real output, rulings, phone checks run and not run). At about 85% context, stop and print a dated resume prompt instead of compacting.

## 1. Owner decisions to ask at the start (one AskUserQuestion, then go)

1. **P1 medicine reminders after a reboot:** OK to re-arm them from the boot receiver too? Today only the notification listener re-arms them. AGENTS.md's "the older reminders are not re-armed" refers to bill reminders.
2. **P6 Inflow "PIN has been reset" and "device registered" texts:** today the OTP check deletes them after 10 minutes like a code ("PIN" plus a 4-digit number). Keep them as account alerts instead, or leave as is?
3. **P4 Inflow money export as CSV** (a plain file saved through the system file picker, never automatic): build it now, or wait for the backup decision?
4. **Tiles and launcher shortcuts:** before F4 (Nexus shortcuts) and F9 (Halo tiles), run one phone check, with the owner's OK, of whether HyperOS Control Center shows a third-party Quick Settings tile and whether the launcher shows app shortcuts. Use any already-installed app that has them; if none, skip F4's shortcuts and F9 and say so.

If the owner is away, rule as follows and record each ruling in the handoff: 1 yes, 2 keep as is (fails safe), 3 wait, 4 skip.

## 2. Work by folder

Each item: what, where, how to prove it. "K" means `apps/inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore`.

### apps/inflow (agent: inflow)

- **P1. Medicine reminders after a reboot** (decision 1).
  - **What:** `DigestBootReceiver` in `K/android/DigestAlarm.kt` also calls `MedicineReminders.rearm(app)`. Today only `InflowListener.onListenerConnected` (`K/android/InflowListener.kt:28`) does it. `rearm` must stay idempotent.
  - **Prove:** a JVM test that a boot re-arms medicines once; fix the AGENTS.md Inflow line about what boot re-arms.
- **I1 slice. "Looks paid?" on a waiting bill.**
  - **What:** when a waiting BILL suggestion has a matching money-out transaction (same amount, within 7 days of the due date, own transfers excluded), its card shows "Looks paid?" with Done and Not yet.
    - Compute the match when suggestions are listed (a ledger query), so there is no schema change.
    - Done uses the existing done move; Not yet hides the prompt for that transaction only.
  - **Never close a bill by itself.** The bill amount is "the largest number in the text" (`K/core/SuggestionRules.kt:34`, marked shortcut), so matches can be wrong.
  - **Prove:** unit tests for match, near miss (different amount, 8 days off, own transfer) and Not yet.
- **I2. Dated to-dos in the digest, a count for Halo.**
  - **Digest:** `K/core/Digest.kt` gets a due-today and overdue to-do line. To-do titles count as personal, so a digest showing one is `VISIBILITY_SECRET`, as today's rule does for personal lines.
  - **Briefing:** `K/android/BriefingSource.kt` and `K/core/Briefing.kt` get a code-built line "N to-dos due today", a count only, never a title. The briefing must stay free of free text.
  - **Prove:** tests next to `DigestTest` and the briefing tests, including a hostile to-do title that must not appear in the briefing.
- **P5. Ask AI finds names and words.**
  - **What:** `AskPlan` in `K/core/Ask.kt` (today only from, to, apps, money) gains optional `words` and `sender`. `SqlItemStore.askItems` filters with `SearchText.likeTerms` and the sender before taking the newest that fit. The plan prompt learns the two fields.
  - The never-send filters (OTPs, blocked apps, items before AI was turned on, health rules) are unchanged and tested to stay so.
  - **Prove:** `AskRunTest` cases with a fake plan, including Urdu words.
- **P6 (Inflow part). Urdu and Arabic digits.**
  - **What:** fold U+0660–0669 and U+06F0–06F9 to ASCII before `OtpDetector.isOtp` and `Amounts` (`K/core/OtpDetector.kt:23`, `K/core/Amounts.kt:5`; both use `\d`, which the JVM reads as ASCII only). `isOtp` is the only guard before AI and the Nexus shares.
  - Apply decision 2.
  - **Prove:** `OtpDetectorTest` cases with Urdu-digit codes and amounts, and the "PIN has been reset … call 1326" text.
- **P4 Inflow money CSV export:** only if decision 3 is yes. Reuse `DoctorPdf`'s `ACTION_CREATE_DOCUMENT` path and `SqlLedgerStore.between()`; show a plain warning before saving; nothing automatic.
- **Gate:** `cd apps/inflow/android && ./gradlew :inflow-core:testDebugUnitTest :app:assembleDebug`, plus `pnpm --filter inflow test` and `typecheck`.

### apps/pdf-editor-mobile, Nexus (agent: nexus)

- **F1. Share or copy minutes, transcripts and Ask answers as text.**
  - **What:** a pure TS text builder in `src/` (minutes: summary, decisions, actions with times; transcript with times; an answer with its sources' titles), plus Share and Copy buttons on `app/item.tsx` and the Ask answer in `app/(tabs)/index.tsx`. Use RN core `Share.share`; no new dependency (there is no expo-clipboard in package.json, so Copy uses the share sheet's copy, or skip Copy).
  - Items read from other apps keep their read-only rules; sharing happens only on a tap.
  - **Prove:** node tests for the builder with Urdu and English lines (add the file to the `test` script).
- **F3. Open PDFs with Nexus.**
  - **What:** add `ACTION_VIEW` for `application/pdf` to `ShareActivity` in `modules/audio-chunks` (its manifest). The same `ShareRules.sourceAllowed` checks and the "Add to Nexus?" screen apply, and nothing is stored before Add.
  - **Prove:** a `ShareRulesTest` case for a VIEW intent; the manifest test if one covers ShareActivity; phone: open a PDF from Files.
- **F4. Stop on the meeting notification**, and launcher shortcuts only if the decision 4 check passed.
  - **What:** add a Stop action to `MeetingService`'s notification. Stop must lead to the existing "Save the meeting you were recording?" offer and never save or discard by itself.
  - Shortcuts (Voice note, Meeting, New note) open the screen only; recording still needs a tap.
  - **Prove:** a JVM test for the action; phone: start a meeting, stop it from the shade, see the Save offer.
- **Gate:** `cd apps/pdf-editor-mobile/android && ./gradlew :pdf-scan:testDebugUnitTest :audio-chunks:testDebugUnitTest :app:assembleDebug` (check the module names in `settings.gradle`), plus the app's `test` and `typecheck`.

### apps/clipboard (agent: clipboard)

- **I3. "Add to Inflow" on any text clip.**
  - **What:** today only IBANs get it (`src/inflow.ts` `ibanTodo`, `src/smart.ts`). Offer it on every text clip except passwords, codes and clips marked sensitive. The title is the first 200 characters and the note "From Clipboard"; no `dueAt`.
  - Inflow's ADD_TODO screen asks first. Inflow to-dos never reach AI or a share, so this is no new outflow.
  - **Prove:** extend `inflow.test.ts` and `ClipLinksTest`.
- **F8. "Save to Clipboard" and "Pin to Clipboard" in the text-selection menu.**
  - **What:** an exported activity for `ACTION_PROCESS_TEXT` in `modules/clipboard-core`'s manifest. It shows a one-tap sheet (Save, Pin, Cancel) and **never saves on launch alone**, because any app can start it with planted text, such as a fake IBAN that later feeds Add to Inflow.
  - Cap the text at 2,000 characters and apply the same kind rules as a capture (codes store no text).
  - **Prove:** a JVM test for the cap and kinds; phone: select text in Chrome, then More, then Pin.
- **F7. Search past the 200 newest clips.**
  - **What:** a search field on the home screen and a native `search(q, limit, offset)` in `ClipStore` that matches in Kotlin after folding text with a mirror of `packages/library-core/src/normalize.ts`. Mirror it the way Inflow's `SearchText.kt` does, with shared test vectors.
  - No schema change. The bubble is unchanged (it must not take focus).
  - **Prove:** a JVM test with 500 clips, including Urdu and Arabic variants.
- **Gate:** `cd apps/clipboard/android && ./gradlew :clipboard-core:testDebugUnitTest :app:assembleDebug`, plus `test` and `typecheck`.

### apps/store (agent: store)

- **F2. Update all.**
  - **What:** one button when two or more updates are pending. Install one app at a time, in the foreground, waiting for `InstallResultReceiver` before the next. The order is AI hub first, then the other apps, **then the Store last**: installing the Store kills the queue.
  - Xiaomi still asks for a tap per app (`Installer.kt` forces USER_ACTION_REQUIRED). Say so on the button's first use.
  - **Prove:** a pure TS test for the queue order and for stopping on a failure or a cancel; phone: update 3 apps, count taps.
- **P7 (Store part). Autostart card for background checks.**
  - **What:** in `src/health.ts`, `needsAutostart` today follows `SERVICES` (deputy, clipboard, halo, inflow). Make it its own list that also holds `netlens`, plus `open-tunnel` for Shields' network watch. Leave Strongroom out: it has no background job.
  - **Prove:** extend `health.test.ts`.
- **Gate:** the store-installer JVM tests and `:app:assembleDebug`, plus `test` and `typecheck`.

### apps/ai-hub (agent: ai-hub)

- **I4. Serve the `health` row.**
  - **What:** today the contract lists `ai-hub` (`packages/app-link-contract/src/health.ts:27`) and the Store shows "Not reported", because the hub has no provider and no AUTOPILOT permission.
    - Declare and use `com.haroon.permission.AUTOPILOT` as the other apps do.
    - Add a provider on `com.haroon.aihub.applink` serving only `health` through `appHealthShare('ai-hub')`: accessibility and listener null, `ai_source` none, and `last_seen_at` from a heartbeat written when the hub opens or serves a call, never by a query.
    - Copy `AppLinkGuard` and `AppLinkCaller` from `packages/app-link-contract/android/` with only the `package` line changed, and register the copies in `copies.test.ts`.
  - No key data in the row. The key-status extra is out of scope.
  - **Prove:** a provider JVM test (the caller allowed, an unsigned caller refused, a query writes nothing), plus the Store's health tests.
- **Gate:** `:ai-hub-core:testDebugUnitTest :app:assembleDebug`, plus the app-link-contract tests.

### apps/halo (agent: halo)

- **P2 (Notch part). "Enabled but stopped".**
  - **What:** `src/IslandScreen.tsx` shows one "Notch is off" notice for both "not enabled" and "enabled but the system stopped it". Split them by reading the enabled state from Settings (new module function) next to the existing `isRunning()`.
  - Copy Clipboard's wording and steps (`apps/clipboard/App.tsx:145-162`, `ClipboardCoreModule.kt:52`): turn it off and on, and allow Autostart.
  - **Prove:** a pure test of the state mapping; phone: enable, force-stop Halo, open the Notch screen.
- **F9. Quick Settings tiles for edge lights and the always-on screen:** only if the decision 4 check passed. Two `TileService` classes that flip `enabled` and `aod.enabled` through `SettingsStore.write`. Unlock required on a locked phone.
- **Gate:** `cd apps/halo/android && ./gradlew :halo-engine:testDebugUnitTest :notch-island:testDebugUnitTest :app:assembleDebug`.

### apps/deputy (agent: deputy)

- **P2 (Deputy part). "Enabled but stopped".**
  - **What:** `getServiceState` (`DeputyAgentModule.kt`) reads only Settings.Secure. Add `connected` (the bound service instance is live) and split the Setup notice the same way as Halo.
  - **No "Deputy was stopped" notification:** a process HyperOS kills gets no `onUnbind`. The health row is unchanged.
- **I6. Ping Halo when a gate opens or closes.**
  - **What:** send the data-free `com.haroon.autopilot.CHANGED` broadcast to `com.haroon.halo` only, explicit, with no extras and permission AUTOPILOT, after `AppLinkTarget.trustedReceiver`. Send it only while "Share what is waiting with my other Haroon apps" is on, at most once a minute (copy Inflow's `ChangedPing` limiter).
  - Add `<queries><package android:name="com.haroon.halo"/>`.
  - Deputy's `waiting` share already carries the live `waiting_for_ok` row, and the gate times out at 5 minutes (`Gate.kt`) while Halo re-reads every 15.
  - **Prove:** a JVM test for when it sends, and that the switch off or an untrusted receiver means no send.
- **I1 (Deputy part). Tell Inflow a bill was started.**
  - **What:** PROPOSE_TASK's `ref` is validated (`core/Proposal.kt:24`) but never used; Inflow's Pay with Deputy sends the suggestion id there (`ProposeTaskExtras.forBill`). When the owner taps Start on such a draft, write `started` for that suggestion through Inflow's existing update path (`AutopilotProvider.update` already accepts it; Deputy already does this for replies in `RunSuggestionActivity.kt`).
  - Call `AppLinkTarget.trustedProvider` first, and only on the Start tap. A cancelled draft writes nothing.
  - **Prove:** JVM tests for Start writes, Cancel writes nothing, and a missing or untrusted Inflow means no write.
- **Gate:** `cd apps/deputy/android && ./gradlew :deputy-agent:testDebugUnitTest :app:assembleDebug`.

### apps/netlens, HomeNet (agent: homenet)

- **P7 (HomeNet part). "Last check ran …".**
  - **What:** add a last-check time to `HomeWatchStore` that is written **only by the background workers** (`HomeWatchWork`). The existing heartbeat is also written when the app opens, so it cannot serve. Return it from `status()`.
  - `components/BackgroundChecks.tsx` shows "Last check ran 40 minutes ago". When that is older than three times the chosen interval, it shows a Notice with the Autostart and battery steps (same wording as the Store's card).
  - **Prove:** a Kotlin JVM test that app open does not move it and a worker run does; a pure test of the stale rule.
- **Gate:** `cd apps/netlens/android && ./gradlew :netlens-core:testDebugUnitTest :app:assembleDebug`, plus `pnpm test` for `packages/core` if touched.

### apps/strongroom (agent: strongroom)

- **P6 (Strongroom part). Urdu and Arabic codes.**
  - **What:** in `core/SmsCodes.kt`, fold Arabic-Indic and Persian digits to ASCII and add رمز، كود، کوڈ، تصدیق، التحقق to `KEYWORD`. Mirror the change in `FormDetector.OTP_WORD` and in the extension's `src/content.ts` if that keyword list is kept in step by a test.
  - **Prove:** `SmsCodesTest` cases.
- **F10. Generate button in Add and Edit.**
  - **What:** a module function over the existing `PasswordGenerator` (today used only by the autofill signup suggestion), with length and symbols options, on the edit screen's password field. Nothing logged.
  - **Prove:** `PasswordGeneratorTest` plus a phone check.
- **Gate:** `cd apps/strongroom/android && ./gradlew :strongroom-vault:testDebugUnitTest :app:assembleDebug`.

### Sweep after the folder agents merge into `wave-1` (agent: sweep)

- **P3. arm64-only APKs.**
  - **What:** set `reactNativeArchitectures=arm64-v8a` in `android/gradle.properties` for ai-hub, clipboard, deputy, halo, netlens, open_tunnel_vpn and store (Strongroom went from 73.6 to 36.6 MB this way). Add a guard test, because a fresh prebuild resets the file.
  - x86 emulator builds then need `-PreactNativeArchitectures=x86_64`; note it in docs/toolchain.md.
  - **Prove:** each app's `:app:assembleDebug`; record APK sizes before and after in the handoff.

## 3. Works with the other apps (CLAUDE.md)

- **Gives:**
  - Deputy tells Inflow a bill started (I1) and tells Halo a gate waits (I6).
  - AI hub tells the Store it is alive (I4).
  - Clipboard and Nexus hand text out only on a tap (I3, F1).
- **Uses:** Inflow's ADD_TODO screen (I3), Inflow's suggestion state (I1), Halo's re-read on CHANGED (I6).
- **Channel:** only AI hub newly joins it, with a health row and no personal data. No new share carries personal data, and no new switch is needed.
- **Privacy rules:** OTPs, Strongroom content and blocked items never cross. The briefing gets a count, not to-do titles. Nothing starts without the owner's tap; F8 asks before saving.

## 4. Review and finish

- **Review risky commits only**, using the invariant-reviewer or security-engineer agent: I4 (a new exported provider), I6 (a broadcast), F8 and F3 (new exported intent filters), P6 (the OTP guard), I1 (suggestion state across apps), P1 (alarms). Run one batch review for the rest of each folder. Allow at most one fix round per finding, with a test that fails without the fix.
- **Merge** each `w1/<app>` into `wave-1`, then run from a clean export (`git archive HEAD`): `pnpm install --frozen-lockfile`, `pnpm test`, `pnpm typecheck`, and every app gate above. Report the actual output.
- **Docs:** a docs-keeper agent updates the AGENTS.md paragraphs for each changed behaviour (Inflow boot and digest, Nexus VIEW and Stop, Clipboard selection menu and search, AI hub provider, Deputy ping and write-back, HomeNet last check, Store Update all, Strongroom codes and generator) and the handoff.
- **Phone checks:** run only those a debug build can show (F1, F3, F4 Stop, F7, F8, F2's single-app path, P2, P7, F10). List the link checks for the owner to run after a release (I1, I3, I4, I6).
- **Commit** on the branches with the owner as author and no Claude lines. Do not push.
- **Report in chat:**
  - what was built per folder, with commits;
  - test and gate results;
  - what was skipped and why;
  - the rulings you made;
  - the phone checks left for the owner.
- **End** by asking whether to push `wave-1` and open one PR into main (which would trigger releases of every touched app when merged).
