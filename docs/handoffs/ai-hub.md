# Handoff: AI hub

## Resume prompt

Dated 2026-11-20. Work in `/Users/outsentia/Documents/apps-hub-wt/ai-hub` on branch `ai-hub`
(a worktree of `/Users/outsentia/Documents/apps-hub`, based on `origin/main` 8b805458). Read this
file completely first, then `docs/ai-hub/PLAN.md` (the approved design), then the P1 ledger
`.superpowers/sdd/ai-hub-p1/progress.md` (every `Task <N>: complete` line and every `Ruling:` line).
Trust the verified facts below and don't redo that work. Follow the handoff contract in
`~/.claude/CLAUDE.md`: update the session log and current state as milestones land, and at about
85% context finalize this file and print a new resume prompt instead of compacting. Execute
with `cd-engineering-tools:parallel-agents-coord` (section 0 loop with the ledger); use
`cd-engineering-tools:phased-orchestration` if a phase won't fit one context. Never use
`superpowers:subagent-driven-development`. Continue from "Current state + exact next step".

## Goal and fixed constraints

- A separate Android app `apps/ai-hub` (`com.haroon.aihub`, Store id `ai-hub`, brand `aihub`):
  single source of truth for Gemini and Groq (several keys per service, hand-over to the next
  key), a chat screen, a multi-agent harness, and the on-device ONNX models now in Design Editor.
  Every Store app talks to AI through it over a signature-protected AIDL bound service.
- No local LLM. Gemini and Groq only (no OpenAI, no Anthropic). Strongroom never calls the hub.
- Repo rules (AGENTS.md): Expo SDK 54 / RN 0.81.5, `@apps-hub/ui` for all UI, Kotlin owns logic
  and RN only renders, `node --test` for TS, Gradle JVM tests for Kotlin, F-Droid clean, no
  telemetry, erasable TypeScript, each package lists its test files by name.
- Commits: no `Co-Authored-By` or "Generated with" lines (owner memory overrides the harness).
  Commit only on this branch. Never push, merge or release without the owner's go.
- Phone: Store installs only, coord device claim, never an emulator, never `adb install`.

## Decisions made (with why)

- 2026-11-20, owner: approved PLAN.md with every default: apps drop their own keys after moving;
  the Mac Design Editor keeps its own keys; Deputy uses the hub as provider first (loop stays in
  Deputy); AIDL with one-way callbacks; photo index and gallery permission move to the hub; names
  `com.haroon.aihub` / `ai-hub` / `aihub`; release only on the owner's go.
- 2026-11-20, owner: hub holds the keys (reverses Model Host design §4).
- 2026-11-20, owner: no local LLM; only the Design Editor's ONNX models on device.
- 2026-11-24, ecosystem E2 (main session's call, owner to confirm; recorded in
  `docs/handoffs/ecosystem.md`): the hub keeps the keys (option A). Apps call `submit()`; no API
  hands a key to another app. Each app keeps its own key fields as a fallback when the hub is
  missing, refuses, has no key or speaks an older apiVersion. This differs from PLAN's "apps drop
  their own keys after moving"; the owner decides which stands.
- 2026-11-24, E2: unknown apps are denied by default. A same-signed app is served only after the
  owner turns it on (`switches[pkg] == true`). No app bound the hub before this, so nothing was
  grandfathered. A refused, undecided app is listed as pending (package and last time, at most
  20, one write per app per minute) so the owner can allow it.
- 2026-11-24, E2 (my call, owner decides if it stays): a per-call log in HubStore `call_log`
  (app, job, service, time; never prompt, reply or key; newest 200; Clear button), shown as
  "Recent requests". Decided (owner, 2026-12-03): it stays exactly as it is.
- 2026-11-24, E2: apiVersion 2 adds embed `dimensions` (rounded up to 128, 256, 512, 768, 1536 or
  3072, sent to Gemini as `dimensions`) and transcribe `segments` (Whisper `verbose_json`, reply
  gets `segments: [{start, end, text}]`). Version 1 requests are unchanged. The AIDL is unchanged.
  P2 streaming, planned as "v2", becomes apiVersion 3.
- 2026-11-24, E2 security fix: the client trusts `com.haroon.aihub` only when it is signed like
  the calling app (`checkSignatures` = `SIGNATURE_MATCH`) and exposes exactly one exported service
  guarded by `AI_HUB`; it binds that component and re-checks the signature in
  `onServiceConnected`. A squatted package name gets `not-allowed`, nothing is sent (`HubTrust`).

- 2026-11-25, fix/ai-hub (owner asked for it so Deputy can use the hub): apiVersion 3 adds, for chat
  and vision, `toolChoice` (auto, required, none), `reasoningEffort` (low, medium, high; Groq only),
  `service` (pin groq or gemini) and pictures inline in chat messages (`data:image/` URLs only); a
  version 3 reply adds `raw` (the assistant message as sent, so Gemini's thought signatures come back
  unrebuilt) and `service`. A v3 chat with a picture or a signed history runs on the owner's vision
  model (Gemini) and never falls back to Groq. A v1 or v2 request is answered exactly as before: the
  new fields are ignored and the reply has no `raw`. AIDL unchanged (the contract rides in the JSON),
  request cap stays 512 KB (Deputy's step is about 62 KB plus one 200-300 KB picture; big pictures
  should still go as the `vision` attachment because Binder carries the string as UTF-16). The
  per-call log is unchanged: counts and error kind only, never a prompt, picture or reply. No streaming.

## Evidence already verified (2026-11-20)

- Provider copies to consolidate, all on origin/main: Deputy `deputy-agent/core/Provider.kt`
  (`LlmProvider`, `OpenAiCompatProvider`, tools and images) and `android/KeyVault.kt` (Keystore
  AES-GCM); Inflow `inflow-core/core/AiProvider.kt` (trimmed copy, read timeout never re-sent);
  `packages/knowledge-core/src/openai.ts` + `providers.ts` (Nexus: embed, readImage, extract,
  answer, transcribe); Design Editor phone `src/editor/ai-keys.ts` + `ai.ts`; Mac
  `apps/design-editor/ai-keys.js`.
- Shared fallback rule in every copy: next key on 401, 403, Gemini 400 matching
  `API key not valid|API_KEY_INVALID`, or 429; stop on anything else; a limit is reported before
  a refusal. Keys: `gsk_` prefix is Groq, `AIza` or `AQ.` is Gemini (AQ. keys pass Bearer on the OpenAI route, checked 2026-11-24).
- Default models: Groq `openai/gpt-oss-120b` (chat), Gemini `gemini-3.5-flash-lite` (vision),
  `gemini-embedding-001` (embed), Groq `whisper-large-v3-turbo` (transcribe). Endpoints:
  `https://api.groq.com/openai/v1/`, `https://generativelanguage.googleapis.com/v1beta/openai/`.
- Signature-permission precedent: Deputy's `com.haroon.permission.AUTOPILOT`
  (`protectionLevel="signature"`) in `apps/deputy/modules/deputy-agent/android/src/main/AndroidManifest.xml`.
- Deputy is the template app: `App.tsx` + `index.ts`, module `modules/deputy-agent` with
  `core/` (pure, JVM-tested) and `android/`, committed `android/` prebuild, package.json scripts
  `prebuild`, `test`, `typecheck`. Module deps: okhttp 4.9.2, kotlinx-serialization-json 1.8.1,
  junit 4.13.2, kotlinx-coroutines-test 1.7.3.
- UI brands live in `packages/ui/src/tokens.ts` (`BrandKey` union and the brand table); run
  `pnpm --filter @apps-hub/ui build:css` after a change; its tests check staleness and WCAG AA.
- ONNX Runtime facts for P4: see `docs/ai-hub/PLAN.md` and memory `onnxruntime-android-telemetry`.

## File map

- `docs/ai-hub/PLAN.md`: approved design.
- `.superpowers/sdd/ai-hub-p1/`: P1 ledger, briefs, reports (not committed).
- `apps/ai-hub/`: the app (P1 creates it).
- `packages/ai-hub-client/`: the client (P3 first half): AIDL copy, Kotlin `AiHubClient`, TS
  `aiHub` API, shared fixture `fixtures/contract.json` (read by the hub's `ClientContractTest`).
  README has the error kinds and the fallback rule. No app uses it yet.

## Session log

- 2026-11-20: design approved; worktree and branch `ai-hub` created from origin/main; P1 ledger
  and briefs written; P1 started.
- 2026-11-20: P1 T1 (scaffold, brand aihub) dd937412; Transport contract 3f0d81f0; T3 (queue,
  caller policy, usage) 9d9dd1d1; T4 (key vault, store, transport) a7425871 + fix 682b6e79
  (vault never overwrites keys it can't open; clear() is the way out); T2 (providers, key
  hand-over, 42 tests) 84dfc98e. T5a (bound service, AIDL, worker) and T5b (module functions,
  screens) dispatched in parallel from 84dfc98e.
- 2026-11-20: P1 done. T5b screens 6a9f0b6c; T5a bound service, AIDL v1, caller check, worker
  259f4012. Wave review (no bypass of the caller check, keys or Strongroom block) and two
  automated security findings fixed in 84162c46, 41a91563, 15da0d61, then 4cab1dc0, 22e97cb4,
  1a748a04: embed replies as base64 float32 (max 8 texts); 8 requests per caller, 64 total;
  attachments regular files only (7 MB image, 25 MB audio), closed only by the thread reading
  them; key in use sticks; only never-connected requests are re-sent, no idle connection reuse;
  one KeyVault and HubStore per process. Final gates from a clean export of 1a748a04: pnpm test
  2463/0, typecheck clean, JVM 101/101, assembleDebug OK.

- 2026-11-23: merged origin/main into ai-hub (fa4f4a63; frozen install, ui 29/29, ai-hub 7/7,
  typecheck, JVM 101/101 + assembleDebug); pushed; PR #66 opened
  (https://github.com/haroongondal/apps-hub/pull/66). Release APK built (signed CN=Haroon Mukhtar,
  O=apps-hub); phone install waits in the coord queue.

- 2026-11-24 (eco/ai-hub, E2): default deny + pending list, per-call log and Recent requests,
  apiVersion 2 (embed dimensions, transcribe segments), `packages/ai-hub-client`. Gates: hub JVM
  tests and assembleDebug, ai-hub and ai-hub-client node tests and typecheck; client Kotlin
  compiled and tested inside the hub's Gradle build with an init script (see its README).
  Nothing run on a phone.

## Current state + exact next step

E2 (2026-11-24, branch eco/ai-hub): the client package exists and no app uses it yet. Next for P3:
wire the first caller (Inflow) to `ai-hub-client` with its own key as the fallback, after the
owner confirms option A, then the phone checks: a second app binds after the owner allows it; a
never-allowed app shows as pending; a differently signed app is refused; real Gemini and Groq
replies, including `dimensions` and `segments`.

Earlier state (P1):

P1 (hub and providers) is complete on `ai-hub` at 1a748a04. Nothing has run on a phone yet.
Deferred (ledger): linkToDeath on callbacks; request cap counts bytes while Binder carries UTF-16;
a FUSE proxy descriptor passes the regular-file check; a small failed oneway send surfaces as
DeadObjectException; VISION peaks near 35-40 MB per job (OOM is caught).

Next: P2 (chat screen: sessions in expo-sqlite, image attach, model picker, streaming, which adds
a streaming callback to the AIDL contract as v2). Start a P2 ledger at
`.superpowers/sdd/ai-hub-p2/progress.md` and follow the same loop. A Store release of the hub
needs the owner's go (PLAN P6), and the phone checks (a second app binding, a differently signed
app refused, real Gemini/Groq replies, cancel during a read) need a Store build first.

- 2026-11-25 (fix/ai-hub): apiVersion 3 built (see Decisions). Gates: hub JVM 139/0, ai-hub-client
  ts 13/0 and Kotlin 12/0 (compiled in the hub's Gradle build with the init script), ai-hub ts 9/0,
  app-link-contract 139/0, assembleDebug of apps/ai-hub OK. Not run on a phone. Next: Deputy moves
  onto the hub (fix/deputy-hub) using `aiHub.available(3)`, `service: 'gemini'` and `wantRaw`.
- 2026-11-25 (fix/ai-hub, security review fixes): a malformed content part (`{"type":{}}`, a non-object part, a part with no type) is now a BadRequest on every apiVersion instead of an exception on the Binder thread; a picture must be a `data:image/` URL on every apiVersion (deliberate tightening, v1/v2 text-only clients unaffected); v3 accepts only `text` and `image_url` parts (v1/v2 keep their leniency about other types). Known deferred, unproven: v3 replies are about twice the size (`raw` repeats the content) and are sent over the oneway callback (async buffer about 512 KB, UTF-16); a DeadObjectException is swallowed in Worker.send and the client then waits up to 5 minutes for a reply.

- 2026-12-02 Wave 1: the hub declares AUTOPILOT and serves a `health` row on `com.haroon.aihub.applink` for the Store; heartbeat on open or foreground and on allowed calls at most once a minute. Gates: harness 146/0/0. Not phone-checked; Android code not compiled in the cloud run, Mac gates required.

- 2026-12-02 Wave 2: transcribe `language` (`en`, `ur`, `ar`) on apiVersion 3, sent to Whisper only when present; hub tests 148, ai-hub-client 14. Not phone-checked; Android code not compiled in the cloud run; Mac gates required. Worker.kt and AiHubClient.kt not compiled.
- 2026-12-02 Wave 3: Key health with a Test button (KeyHealth.kt) and usage by day and job (30 days). Harness 163/0/0; AiHubCoreModule.kt and Worker.kt not compiled. Not phone-checked; Android code not compiled in the cloud run; Mac gates required (see phone-checks.md, Wave 3).
- 2026-12-02 Wave 7 (test-and-fix): keys must be visible ASCII; requests nested deeper than 64 levels refused; every com.haroon.strongroom.* package refused; empty or uneven embeddings refused. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 7).
- 2026-12-02 Wave 10: redirects off in the OkHttp transport, so a prompt is never re-sent to another host. Not phone-checked; Android code not compiled in the cloud run (see phone-checks.md, Wave 10).
- 2026-12-27 app upgrade (up/aihub; A1 to A5 of `app-review-2026-12-27.md`): a lost connection is its own error kind, `dropped` (`packages/ai-hub-client`, no apiVersion bump). Release Deputy and Nexus with the new client before AI hub: a build without it reads `dropped` as `provider-error`, and Deputy then sends the step up to three more times. `OkHttpTransport` tells never sent, dropped and timed out apart by how far the call got; `Provider.post` sends a dropped request once more per request, only while nothing of the answer has arrived. `AiHubService` is a `dataSync` foreground service while a request is open (`OpenWindow`); when Android refuses, the request runs without it. An app whose hub dies with the request in hand gets `dropped`, before that `hub-missing`. A request that is cancelled, or whose app dies while it is open (`CallerWatch`), is not sent again, logged, counted or held against a key (`finishRequest`). A 503 loses its `Retry-After` in the transport, because OkHttp resends on `Retry-After: 0` by itself. A request the service calls too long (HTTP 413, or Groq's 400 with code `context_length_exceeded`) is `too_large`, sent once, with the old words kept in the message; Gemini's own 400 for this is not mapped. Screen: newest failure at the top, Advanced for models and tokens, Remove for apps that are gone, the free Gemini key warning on every Gemini key. JVM and TypeScript tests only; the foreground service, the notice and Remove are not phone-checked.

- 2026-12-29 Jarvis, release 1 (branch `bl/jarvis`; design `docs/superpowers/specs/2026-12-27-jarvis-design.md`, phase 1 without the parts that read Inflow). One see-through card with two entries. `JarvisActivity` is
  not exported (Quick Settings tile, app shortcut, AI hub's own row) and sends what was heard by itself. `JarvisAssistActivity` is exported for Android's assist gesture, once the owner chooses AI hub under Digital assistant app; any
  app can start it, so there the owner taps Ask (`src/jarvis/entry.ts`, pinned by `jarvis-entry.test.ts`). ACTION_ASSIST is on an activity (no voice interaction service, so Android sends no screen
  text or picture). Logic in `apps/ai-hub/src/jarvis` (`pick.ts` asks and checks, `flow.ts` runs one sentence behind a port, `say.ts` holds the fixed sentences); Kotlin in `JarvisModule.kt`, `OwnHub.kt`, `JarvisLinks.kt`.
  Groq only, enforced in `JarvisRequest`; the AI gets the sentence and today's date. Four tools: phone facts, a to-do (Inflow's own Add screen), a task (Deputy's own Start), something else. No fingerprint, since nothing private
  is shown. AI hub can't depend on `ai-hub-client` (both hold the same AIDL classes), so Jarvis binds the hub's own service. Not phone-checked.
- 2026-12-29 Jarvis, release 2, AI hub's side (branch `bl/jarvis`). "How much did I spend" and "what is coming up" come from Inflow: the contract, its rules and a made-up example are `packages/autopilot-contract/fixtures/jarvis.json`,
  read by both apps' tests. Order: the AI picks a tool, a category and days (it never sees a row), then the fingerprint (`Fingerprint.kt`, once for each card, `CardTurn`), one read (`InflowReader.kt`), checked rows (`inflow.ts`), a fixed
  sentence (`private.ts`). "None" needs Inflow's `looked` row; anything else is "Inflow did not answer". Month and category change without AI. Inflow's side, its switch (off at first) and the Store's rows are in (`docs/handoffs/inflow.md`). Not phone-checked.
- 2026-12-29 Jarvis button inside the other apps (branch `bl/jarvis`; owner: "adjust jarvis in existing apps"). Built for Inflow (Home), Deputy (Tasks) and Nexus (Stream, not while Nexus records: Jarvis's speech window would take the microphone). Not released, not phone-checked.
  - **Way in:** `com.haroon.aihub.action.OPEN_JARVIS` (`links.ts`, no extras ever) opens `JarvisLinkActivity`: behind `com.haroon.permission.AUTOPILOT`, then `AppLinkActivityCaller`, then `JarvisLinks.BUTTONS` (Inflow, Deputy, Nexus), then
    the private `JarvisActivity` in its own task. No `launchMode` on it and `startActivityForResult` from the app: with anything else Android drops who asked. It reads nothing that came with the start. The card may listen and send by itself, since the owner just tapped.
  - **Which app it is over** stays in memory (`CardTurn.from`, for one card) and goes to no AI. Over Inflow, `added` closes the card and "Open Inflow" becomes "Back to Inflow".
  - **When the button shows:** the entry is `android:enabled="false"`; `android/JarvisButton.kt` switches it on while there is a Groq key, at every start of AI hub's process and after each change to the keys. The other app's check is one package query
    off the main thread (`jarvisLink.ready`), after the screen is drawn and each time the app comes back. After an update of AI hub the button appears once AI hub's process has run (opened, asked for AI, or read by the Store).
    After AI hub's storage is cleared the keys are gone but Android keeps the switch, so the button stays until AI hub's process next starts. A tap on it does that: the card opens, can't answer without a key, and the button is gone when the app comes back.
  - **Shared parts:** `JarvisButton` in `@apps-hub/ui` (look, words, when it hides), `jarvisLink` in `ai-hub-client` (the only place that names the action, `HubTrust.jarvisScreen` checks AI hub first). `wiring.test.ts` pins which apps have it, one button each, never Strongroom.
  - **Inflow** goes to the background when the card opens and locks, as on any other leave: coming back needs the fingerprint. But React Native draws nothing while Inflow is behind, so its lock screen is not on the glass yet and Home would stay readable round
    the card. A card that Inflow's button opened therefore has a solid black background (`JarvisActivity.cover`). The tile and the assist gesture can't tell which app is behind them, so over Inflow those two still show Home dimmed. The button is on Home alone.
  - **Release order:** Deputy first, because the released one may read AI hub's screen, where totals now show. Then AI hub and Inflow. An AI hub that has `ask_nexus` (next line) goes out only after the Nexus that takes it, or it offers something Nexus can't take yet.
    The button in each app hides itself until AI hub has the entry, so Nexus going first costs nothing.
- 2026-12-29 Jarvis after the review of release 2 (branch `bl/jarvis`). `CardTurn.unlock(card, answer, inSight, phoneLocked)` is the one rule for opening a card after the fingerprint; `OwnerAnswer` has one yes, given in `onAuthenticationSucceeded`. "Coming up" also holds
  bills whose reminder is set or rang and meetings put in the calendar (Inflow's `JarvisShares.stillDue`). The AI has to name both days of a period; with only the first, Jarvis asks which days.
- 2026-12-29 `ask_nexus` (branch `bl/jarvis`, not released, not phone-checked). A question about notes, documents, scans, recordings or the CV goes to Nexus's Ask chat.
  - **Plan (lead):** action ASK_NEXUS with one extra, the owner's own sentence, at most 300 characters, behind the link permission and the caller check; Nexus opens its one Ask chat with the question in the box and the owner taps Ask; it never sends by itself and never replaces typed words;
    answers that mix Nexus with Inflow stay out for now.
  - **AI hub:** a seventh tool, `ask_nexus`, without arguments, so nothing the AI wrote can go along. `something_else` no longer names Nexus. The emptied card waits behind Nexus: it hears Nexus's answer, only when it is in front again (the same after a task
    handed to Deputy). Since 2026-12-30 it looks from behind whether it is alone in its task and then closes (`WaitBehind`), so it stays neither in Recents nor under Nexus. It is not closed at the hand-over on purpose: while Nexus is still starting, that would take `AskNexusActivity`, which sits in the card's task, away before it has read the question.
  - **Nexus:** `AskNexusActivity` (`modules/nexus-links`) takes it from AI hub alone, puts it in `QuestionInbox` (memory, taken once) and opens Stream with `pdfeditor://?capture=jarvis`. That link holds no question, so another app that opens it brings nothing.
  - **The box:** blank, and the question goes in, in Ask. With words in it, they and their mode stay and the question waits in a notice above ("Use it", "Not now"). "Use it" puts what was typed in a notice of its own ("Put it back"), so nothing is lost (`bringQuestion`, `takeBeside` in `stream-ux.ts`).
  - **Unsaved work:** a link to a tab (this one, the widget's and the launcher's) closes every screen above the tabs. `app/+native-intent.ts` asks first (`src/library/leave.ts`) while the PDF editor has changes or an open signature field, a CV text or a memory is typed, scanned text
    or a corrected receipt is on the screen, a scanned page is being edited or a new scan has a typed title.
    "Stay" keeps the screen, and Jarvis's question waits until Stream is next in front. A scan in progress needs no question: its pages are on the phone after each photo, and Library offers to go on.
- 2026-12-30 The owner's broker account in Jarvis (branch `bl/broker`, not released, not phone-checked). Owner, 2026-12-29: Jarvis may show the last dated reading of the broker app and sends none of it to an AI; that app stays read-only for ever.
  - **Tool:** `broker_account`, the eighth, without arguments ("How are my stocks?", "How much cash is at my broker?"). The AI sees the sentence alone. Then the fingerprint, one read from Deputy (`JarvisReader.broker`), checked rows (`broker.ts`) and
    a fixed card (`brokerAnswer`): every figure Deputy has, "as of" its date and time, and "Older than a day." when it is. All figures show whatever was asked; no advice, nothing worked out.
  - **A line that is missing is named** (2026-12-30, after a reading came without the total loss and said nothing): `unreadText` in `broker.ts` goes through the eight lines the page always has and puts one sentence above the figures, "Deputy did not see your total profit or loss on the page. Look at it in your broker app."
    It works from the rows, so also for a reading Deputy saved before, and the contract is unchanged. "Portfolio holdings" is a heading on the page: shown when it has an amount, never missed.
  - **No reading yet, or an old one:** a button hands Deputy the fixed draft "Read my broker account", which the owner starts. Jarvis never opens the broker app.
  - **Contract:** `packages/autopilot-contract/fixtures/jarvis-broker.json`. Deputy's side is in `docs/deputy/SPEC.md` §8.2 and §11: its switch "Let Jarvis show my broker account" is off at first, and the Store lists it.
  - `InflowReader.kt` became `JarvisReader.kt`, since it now reads from two apps.
  - **Switched off is said first:** before the fingerprint Jarvis asks only whether the other app's switch is on. For Inflow that is `money_total/0/1`, the first millisecond of 1970, which holds nothing of the owner's; for Deputy `broker_reading/0`, which never has a figure.
  - **"How much did I send this month?"** (seen on the phone, 2026-12-30: answered with "Ask it there" once, right the next two times, so the AI's choice varies). The tool's text now says that sent, spent, paid or received alone is `all`. And when the AI still
    places such a sentence past the totals, `allMoney` in `pick.ts` gives the whole total, but only when every word is on its short lists (English, Roman Urdu, Urdu), so a name is never dropped, and not for what he or she sent ("is ne", "اس نے"). The hub's request takes no temperature.
  - **Release order:** Deputy before AI hub. With an older Deputy the tool says "Deputy did not answer". Then turn on the switch in Deputy, run "Read my broker account" once, and ask Jarvis.
- 2026-12-30 Inflow's totals and dates without a fingerprint, when the owner chooses it (branch `bl/jarvis-nofinger`, not released, not phone-checked). Owner, 2026-12-30: "Jarvis should be able to access inflow data without touch id."
  - **The choice is Inflow's:** Off, With my fingerprint, Without (`docs/handoffs/inflow.md`), one for "Money this month" and "Coming up". Before every answer, also a new month or category on an open card, `asks(app)` asks `money_total/0/1`.
    `JarvisSwitch.asks` (Kotlin) makes `off`, `fingerprint` or `nothing` of it. Only one clear `looked` row of Inflow's with `not_needed` in the column `fingerprint` is `nothing`; an older Inflow without that column, no answer in 8 seconds, two rows or any other word is `fingerprint`.
  - **What opens the card:** `CardTurn.openInflow`, only for the newest card, in sight, on an unlocked phone that has a screen lock (`isDeviceSecure`; without one Jarvis still asks and says what to set up). It is kept apart from `unlocked`, so "How are my stocks?" needs the finger whatever Inflow says.
    `ifOpen` checks before the read and again after it: rows are dropped when the card was left or replaced, or the phone locked, while the other app answered.
  - **What Without gives away:** anyone holding the unlocked phone can tap and read, and so can an app with accessibility access. Deputy blocks AI hub by default; if the owner lifts that on Deputy's Apps screen, Deputy's AI could see the totals on the card. Inflow says so under the control, in plain words.
  - **"is ne kitne paise bheje"** (he or she; seen on the phone, 2026-12-30): the AI called it `money_total`, so Jarvis would have shown the owner's own total. `someoneElse` in `pick.ts` now stops any total
    that is about someone else and answers "Ask it there": "Ahmed ne", "usne", "اسنے", "how much did he send", "how much did Ahmed send". It is a word check, so a verb it doesn't know ("how much did Ahmed give") still depends on the AI, and "how much did my company pay me" is refused too.
  - **Release order:** Inflow before AI hub. The AI hub that is out reads the longer row as before and keeps asking for the finger; a new AI hub with an older Inflow does the same.
