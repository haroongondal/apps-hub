# Ideas round 3 — reading ledger

Source: origin/main at 8631d144 (2026-11-25). Every record was read from code by a read-only agent and then summarised here by the lead. Paths are relative to the repo root. "Not read" lists what each reader skipped, so the owner can see the gaps.

---

## Deputy and AI hub

**Read:** AGENTS.md and CLAUDE.md (Deputy, ai-hub, ai-hub-client paragraphs); apps/deputy/CLAUDE.md; docs/handoffs/ai-hub.md (whole); docs/handoffs/deputy.md (Current state, C2, E3, P1-B, E2, AppLinkTarget; rest by grep); docs/handoffs/deputy-make-video.md (head); docs/ai-hub/PLAN.md; docs/deputy/PRD.md (FR-9, FR-10, AC-8..10), EVAL.md (headers).
Deputy code: `apps/deputy/modules/deputy-agent` core/{Tools, Action, Policy, Gate, Guard, DefaultTrust, TrustTable, VerbMatcher, RunStore, Schedule, Settings, Prompt, Proposal, SuggestionTask, LinkRows}.kt, head of AgentLoop.kt; android/{AgentRuntime, Schedules, DeputyAccessibilityService, DeputyLinkProvider, Notifier}.kt; DeputyAgentModule.kt; module manifest; accessibility XML; src/{setup.ts, History.tsx, Repeating.tsx, SavedTasks.tsx, RunPanel.tsx}; App.tsx; app.json; package.json.
Hub code: `apps/ai-hub` App.tsx, src/*.tsx, src/format.ts, module index.ts, AiHubCoreModule.kt, android/{AiHubService, Worker, HubStore, KeyVault}.kt, core/{KeyRing, Queue, CallerPolicy, Usage, Ledger, Jobs, Services, AiError, ApiVersion, Provider}.kt, manifests; `packages/ai-hub-client` README, AiHubClient.kt (head); packages/app-link-contract/src/health.ts; apps/store/src/health.ts; tools/release/src/apps.ts.
**Not read:** Deputy SPEC.md body, RESEARCH.md, test bodies (names only), DeviceAdapter.kt, StopChip.kt (grep only), hub AppsScreen/SettingsScreen bodies, ProposeTaskActivity/ShareActivity bodies, rest of AgentLoop.kt.

**Deputy today.** 19 model tools (core/Tools.kt): tap, tap_at, long_press, type_text, scroll, swipe, press, wait, look, open_app, open_link, open_settings, phone_info, set_alarm, set_timer, make_video, find_contact, open_chat, ask_user, finish. Gate per step in Policy.kt (blocked / read-only for banks / standard); asks on verb buttons, links, typing+Enter, replace, sensitive screens or the model's `irreversible` flag; 5-minute timeout = no (Gate.kt `TIMEOUT_MS`); Approve needs authentication (Notifier.kt). Caps: 30 steps, $1 per task, $5 per day, 10 minutes (Guard.kt). Route memory: `RunStore.recall` replays up to 15 step lines from the two most similar finished runs; pruned at 30 days / 200 runs; no screen shows it. Repeating tasks via WorkManager, skipped with "Run now" if locked/no service/busy (Schedules.kt, Schedule.kt). Entry points: in-app mic (RecognizerIntent, no language extra), text share sheet, PROPOSE_TASK, RunSuggestionActivity. No tile, shortcut, widget or assistant entry (grep TileService, ShortcutManager, AppWidget, VoiceInteraction, ASSIST: none).
**Data:** saved tasks and schedules in SharedPreferences `deputy-settings`; run history; `allowBackup=false`. Sends screen text and screenshots to the owner's own Gemini or Groq key.
**Links:** in: PROPOSE_TASK (draft only; `ref` validated at Proposal.kt:24 but never used), RunSuggestionActivity. Out: provider `com.haroon.deputy.applink` with `health` (always), `waiting` (switch), `runs` (Nexus only, switch). Reads Inflow `items/#`.
**How it breaks:** `ServiceState.accessibilityEnabled` reads Settings.Secure only, not the bound instance (DeputyAgentModule.kt); `onUnbind` clears `instance` silently (DeputyAccessibilityService.kt:23); survival evidence is one 57-minute test (handoff S9), nothing overnight; HyperOS drops gate heads-ups after 1–3 s, so the Stop chip carries them (StopChip.kt:114). VerbMatcher lowercases and splits on `[^a-z]+`, so Urdu/Arabic button labels never match (file says "shortcut: ... other languages are missed"). Costs and caps are USD only (History.tsx:70, RunPanel, Guard).

**AI hub today.** Four groups (App.tsx): Keys, Models per job, Apps (on/off, pending, lifetime calls/tokens, last used), Recent requests (newest 200, failures with kind and HTTP status). AIDL service behind `AI_HUB`; default deny; Strongroom always refused; 8 per caller / 64 total; foreground-first queue; 429 hold per service in memory (Queue.kt). Key hand-over on 401/403/429, but the refused set lives only inside one call (Provider.send). No quota, budget, cost or per-day view (grep quota/budget/daily/cost/price/pkr: none). Embed and transcribe record 0 tokens (Worker.execute). AIDL `status()` (key counts, `heldUntil`) is never called by the client or UI. No offline queue. Each call binds and cold-starts the full RN application (MainApplication.kt `loadReactNative`); not measured. Still apiVersion 2 (ApiVersion.kt).

**Disagreements and stale claims**
1. `HEALTH_AUTHORITIES` includes `ai-hub` (packages/app-link-contract/src/health.ts:27) and the Store lists it (apps/store/src/__tests__/health.test.ts:29), but the hub declares no provider and no AUTOPILOT permission: the Store can only show "Not reported" for the hub.
2. docs/handoffs/ai-hub.md "no app uses it yet" and the ai-hub-client README "No app depends on this package yet": three apps depend on it.
3. AGENTS.md hub paragraph, the hub handoff (E2 option A) and the client README (`canFallBack`) still describe an own-key fallback; the same AGENTS.md says Inflow, Nexus and Design Editor have none.
4. PLAN.md P2 (chat), P4 (on-device ML), P5 (harness) not built; handoff goal still lists them.
5. apps/deputy/CLAUDE.md says "Don't register deputy in tools/release/src/apps.ts"; apps.ts:34 registers it.
6. PRD FR-9 / AC-8 notification rules: no code (grep NotificationRule: none). SPEC names an Automations tab; the app has "Repeating".
7. Deputy handoff says "Phone checks not run" for repeating tasks, share target and PROPOSE_TASK; AGENTS.md calls them built.
8. Hub token counts understated (embed/transcribe = 0).
9. AGENTS.md says the hub never logs provider text; BAD_REQUEST returns up to 2,000 chars of provider body to the caller (keys redacted, not stored) (Provider.stopped).
10. docs/deputy/EVAL.md result columns empty; results live in the handoff.

---

## Inflow and autopilot-contract

K = `apps/inflow/modules/inflow-core/android/src/main/java/expo/modules/inflowcore`.

**Read:** AGENTS.md (Inflow); docs/handoffs/inflow.md (resume prompt, Current state, P2, E2, rulings), autopilot.md (Current state, Final state); notebox.md, vitals-sql-proof.md, inflow-ux-sql-proof.md by grep; spec 2026-11-18-autopilot-design.md (§13 Later ideas + greps). Kotlin core: Bank, Amounts, Ledger, Ingest, Sms, Capture, NotificationParser, OtpDetector, SearchText, FastPath, Ai, Ask, AskRun, Reports (ReportJson, ReportRun), TxnCategorize, Categories, Suggestion, SuggestionRules, SuggestionStore, SuggestionActions, MoneySuggestions, MoneySurprise, AutopilotSettings, Briefing, BriefingReaders, Digest, AddTodo, ProposeToDeputy, OpenPlan. Android: InflowListener, SmsReceiver, SmsImporter, AiRunner, GmailSync (top half), SuggestionNotifier, SuggestionRunActivity, BriefingSource, Lock, parts of SqlItemStore, SqlLedgerStore, InflowCoreModule. Module manifest, android/app data_extraction_rules.xml, inflow-core/src/index.ts, src/setup.ts, SetupScreen.tsx, health.ts, format.ts, money.ts, MoneyScreen.tsx and SettingsScreen.tsx (titles). packages/autopilot-contract/src/index.ts, inflow-shares.ts, fixtures, package.json.
**Not read:** Gmail/email parsing internals, MediaStore, Medicines, Doctor, Health*, AiHub/HubAi, AppLink* guards, most TS screens, most Kotlin test bodies, the 1,800-line inflow design spec.

**Today (verified).** InflowListener saves every notification into SQLCipher (SqlItemStore, schema v10). SmsReceiver only wakes SmsImporter (sync at 3 s and 30 s, and when Home opens). GmailSync reads IMAP for marked senders (defaults UBL and Alfalah, `GmailSync.DEFAULT_SENDERS`). Ledger: `Ledger.onItem` → BankParser → Dedup → own-transfer pairing → MoneySuggestions; only SMS and Gmail reach the ledger (Ingest.kt). AI: 30-minute batch through AI hub (`AiRunner PERIOD_MIN=30`). Suggestions REPLY, BILL, EVENT, MONEY; Pay with Deputy on bills. Ask AI = plan call + answer call. Weekly and monthly reports. 08:00/20:00 digest and the Halo briefing (Digest.kt, DigestAlarm.kt, BriefingRefresher). Vitals, medicines, journal. Receipt photos matched to transactions by OCR (src/receipts.ts, autoReceipts.ts, #110).
**Data:** items (text, email text, encrypted media), ai_results, txns + txn_sources, todos (with due_at), suggestions, reports, health_daily, medicines, dose_log, journal; Gmail address and app password in meta.
**Links:** out on `com.haroon.inflow.autopilot`: suggestions and items/# (Deputy), health (any sibling), briefing (Halo, `briefingShare`), ask_items/ask_ids (Nexus, `nexusAsk`), debits (Nexus, `nexusDebits`); CHANGED ping to Halo; RunSuggestionActivity and PROPOSE_TASK on a tap. In: ADD_TODO (Nexus action items and warranty Remind me, Clipboard IBAN). Reads HomeNet who_is_home, Strongroom expiry, Deputy waiting, Nexus today for the briefing.
**Permissions:** READ_SMS, RECEIVE_SMS, READ_MEDIA_IMAGES, INTERNET (IMAP), POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED, AUTOPILOT, Health READ_STEPS/SLEEP/HEART_RATE. No widgets, tiles, share target or per-app language (grep AppWidget, TileService, ShortcutManager, ACTION_SEND, BubbleMetadata, RemoteInput, localeConfig: none).
**How it breaks:**
- Gmail (15 min), AI (30 min) and reports run on in-process executors started only in `onListenerConnected`; no WorkManager or alarm (no androidx.work in build.gradle). A HyperOS kill stops them until the listener rebinds, and nothing triggers a rebind except `onListenerDisconnected` or the Reconnect button.
- OTP purge timer is in-process (InflowListener.kt:63, marked shortcut). Bill reminders are lost on reboot (SuggestionNotifier.kt:114, marked shortcut). Medicine and digest alarms are inexact (MedicineReminders.kt:112, DigestAlarm.kt:26).
- No backup: data_extraction_rules.xml excludes everything and the DB key is Keystore-bound (DbKey.kt); inflow.md:45 records a Store reinstall on 2026-11-16 that wiped the archive. No export (grep export/backup/restore/csv/createDocument: only DoctorPdf).
- Search is a LIKE scan over `items.search` (SqlItemStore.kt:496, marked shortcut); a contact rename (SqlItemStore.kt:523-527) and AI results never update it; `listTxns` has no query.
- BankParser covers only Alfalah and UBL (Bank.kt); other banks and wallets reach the ledger only through the AI ("Read by AI", "Other account", never paired). `Amounts.NUMBER` and `OtpDetector.DIGIT_TOKEN` use `\d` (ASCII-only in Java), so Urdu/Arabic-digit amounts and OTPs are missed (read, not run). The AI prompt forces English summaries (Ai.kt). formatAmount uses western grouping (src/money.ts).
- Reports: the model adds up the totals (`ReportJson.system()`); `ReportJson.parse` checks shape only; no report with AI off (`ReportRun.runDue`). `Ask.fit` keeps the newest ~12,000 characters, so month totals are partial. AskPlan has only from/to/apps/money (Ask.kt): no keyword or sender filter.
- To-dos with a due date (from Nexus Remind me and Clipboard IBAN) never ring and are not in the digest or briefing (grep todo near alarm/notification/briefing/digest: none).
- A paid bill stays WAITING until due + 3 days; only replies auto-close (`closeReplies`).

**Disagreements and dead code**
1. docs/handoffs/autopilot.md:87-95 says stage 1 is on an unpushed branch with nothing run on a phone; main has the code. Every phone-check list (autopilot.md 13 checks, inflow.md P2 line 366, E2 line 418) is still "NOT run": "built" means code-complete, not phone-proven.
2. inflow.md Current state (2026-11-18) says "not pushed" and "text-ocr not yet in main": both stale (#110).
3. K/core/BriefingReaders.kt:29 says "Nexus has not built this share yet"; it is built (nexus-links NexusLinkProvider.kt, src/nexus/today-share.ts).
4. The stage-2 "daily digest" listed as planned is partly built in Inflow (Digest.kt, DigestAlarm.kt, DigestBootReceiver).
5. Dead data: `lastCaptureAt` is written (InflowListener.kt:48), returned (InflowCoreModule.kt:185) and typed (index.ts:7) but no screen uses it; src/health.ts does `void now`, the staleness check was never written.
6. AI tags show only in ItemSheet.tsx:168; not searchable or filterable. Delivery kind is only a label.

---

## Design Editor (Mac and phone), media-core, design-editor-engine, benches

**Read:** AGENTS.md (design-editor); apps/design-editor/{CLAUDE.md, README.md}; handoffs design-editor-media (resume, decisions, current state), design-editor-phase-2, image-tools, photo-search, deputy-make-video (head and current state); specs photo-search, gallery-cleanup, heavy-edits (scope), timeline (stages), autopilot §8.6 and §13; gallery-cleanup and quick-edits phase-0 results. Phone code: both manifests, `DesignLinkProvider.kt`, `Handoffs.kt`, `PhotoSearch.kt`, `PhotoIndexRunner.kt`, `Gallery.kt`, `core/{PhotoIndex, Cleanup, VisionModels, Saves, ShareIntake, ClipTokenizer}.kt`, `DesignSaves.kt`, `Shares.kt`, `DesignMediaModule.kt` function list, `app/(tabs)/{photos, index}.tsx`, `app/reel.tsx`, `src/reel/links.ts`, `src/editor/{files, saved-list, bridge, ai-hub-route}.ts`. Packages: `packages/media-core/src/reel.ts`, `packages/design-editor-engine/{app.js (fonts, templates, brand, save, PDF), ai-layout.js, copy.js}`.
**Not read:** apps/design-editor/{main.js, media*.js, test/*}; Kotlin runners (Transformer, Gif, Ffmpeg), Waveform, video.tsx, ClipStrip; bench sources (results notes only); tools/icons; docs/design-editor/*; most of the 756-line media handoff.

**Today (verified).** Mac: Fabric 7.4 canvas, pages, 4 templates, brand kit, PNG/JPG/SVG/PDF, FFmpeg media tools. A design is one v2 JSON `{version,W,H,fonts,pages}` with images as data: URLs (`app.js` `snapshot()`). The brand kit lives in WebView localStorage (`app.js:69`), so it is in neither the design file nor shared Mac↔phone. Phone: same engine in a WebView, tabs Designs/Photos/Media/Queue. Built: photo search (CLIP B/32 on ONNX Runtime, `photo-index.bin`, 560 B/photo), Clean up (blurry, copies, look-alikes, screenshots, dark; Android's own trash dialog), quick edits (palette, auto-enhance, Person cut-out MODNet, Object cut-out U2-Netp, Real-ESRGAN upscale), photo-to-reel, Make a video stages 1–3, Design with AI via AI hub, image/video share intake, health row. ORT telemetry provider removed in the module manifest; `DataSafetyRulesTest` bans network code in design-media.
**Links:** out on a tap: Deputy PROPOSE_TASK (`src/reel/links.ts`), Nexus `ACTION_SEND_MULTIPLE` up to 10 photos (`Handoffs.sendToNexus`, `NEXUS_MAX_PHOTOS`), Store/AI hub. In: `health` only (`DesignLinkProvider`). `designeditor://` is declared but nothing handles it.
**Permissions:** INTERNET, READ_MEDIA_IMAGES, READ_MEDIA_VISUAL_USER_SELECTED, POST_NOTIFICATIONS, FGS mediaProcessing, AUTOPILOT.
**Gaps:** the photo index scans only while the Photos tab is open (`photos.tsx:71-73`); photos only, no video; `enableOnBackInvokedCallback=false`; designs list has no thumbnails and `MAX_SAVED = 50` drops older rows (`saved-list.ts`); export says "Saved" with no Share button; no filter for a shared .json design. CLIP tokenizer is English BPE (`ClipTokenizer.kt:12-26`); reel date words are English months/weekdays only (`reel.ts` RULES). Four bundled fonts are Latin only; nothing sets Fabric `direction`; AI layout limited to them (`ai-layout.js:5`). `TEMPLATES` = 4 English items (`app.js:325`). Reels letterbox landscape photos (`ComposeBuilder.fitTo`, scale-to-fit); `pickReelPhotos` ignores the blur/dark/dup data already in the index.
**Measured (Redmi Note 14 Pro 4G):** CLIP image 106 ms (1 thread) / 67 ms (2); text 176 ms; RAM 111/189 MB; models 216 MB; search ≤1 s on ~545 photos. Clean-up score 9.6 ms but the 512 px decode 143 ms. Cut-out 1.35–1.48 s. Upscale 156 s for 1080². Make smaller 10 s clip: 24 s. Steady (two passes): 2 min 58 s. Reverse peaks at 1.05 GB. Not measured: AC-1 (airplane), AC-3 (1,000 photos ≤5 min), AC-6.

**Disagreements and stale claims**
1. AGENTS.md's design-editor paragraph omits Find a photo, Clean up, quick edits and the ORT telemetry removal, all built (`core/{Cleanup,VisionModels}.kt`).
2. **"Brand kit from an image" is listed as in flight but is merged** (4fc78b36; `paletteOf` in `packages/design-editor-engine/image-maths.js`). The Mac README does not mention it.
3. design-editor-media resume prompt ("branch design-media-phase-4, PR #24 open") and photo-search resume prompt (e8d57be unmerged) are stale; image-tools Current state says "confirm a release ran after #50".
4. photo-search handoff says the manifest removes READ_MEDIA_IMAGES; the module manifest adds it.
5. Designed, not built: Heavy edits (no MI-GAN/LaMa/SlimSAM/YuNet/GFPGAN in code), Timeline stage 4 (text overlays), Autopilot cards via `designeditor://card`.

---

## Halo (with Notch) and Clipboard

**Read:** docs/handoffs/{edge-visualizer, notch, halo-sdd-ledger, clipboard, autopilot}.md and docs/clipboard/DESIGN.md in full; halo-stages-3-5 spec and plan, edge-visualizer spec, autopilot spec, ecosystem.md by grep. Halo engine: HaloService, RuleInputs, AudioTap, HaloListener, NotifyFlash, MediaWatch, PowerWatch, SettingsStore, ProbeLog, HaloLinkProvider, HaloHealth, EdgeOverlay, Settings.kt (top), Notified, AudioWatch, LinkSurfaces (headers), AodScreen, AodContent, BootReceiver, manifests, app.json, package.json, App.tsx, HomeScreen, setup.ts, LinksScreen, IslandScreen. Notch: NotchFeed, NotchAccessibilityService (top), MessageRow, MessagePeek, Calls, NotchSettings (top), notch_accessibility_service.xml, src/index.ts. Clipboard: App.tsx, rows.ts, smart.ts (top), ClipStore, CaptureService, ClipKind, CopySignal, Expiry, ClipLinks, ClipLinkProvider, ClipboardCoreModule, Bubble (panel), manifests, accessibility XML, package.json. Also app-link-contract health.ts and links.ts, apps/store/src/health.ts, packages/library-core/src/normalize.ts.
**Not read:** pattern and face code, EdgeView, DotsView, ThemeScreen, Notch Timer/Media/Progress/Alarm rows, test bodies, SwipeToDelete, rest of smart.ts and Bubble; halo.md and notch-widgets specs.

**Halo (0.7.1) today.** Edge lights from `Visualizer(0)` FFT (`AudioTap.kt`); notification flash with quiet hours and per-app colours (`NotifyFlash.kt`, `RuleInputs.kt`); always-on screen with 15 faces (`AodContent.kt`); Notch pill (message peek, progress ring, alarm, call timer, timer, charging); six off-by-default link switches (`Links.kt`, `LinkSurfaces.kt`); CHANGED receiver; waiting bubble; `health` provider. Data: settings JSON ("halo" prefs), `notified` package names (≤500), `probe.log` (no text, ≤2,000 lines), background photos; Notch snapshots in memory only. Defaults `Settings.enabled=true`, `notify.enabled=true`. Permissions include SYSTEM_ALERT_WINDOW, RECORD_AUDIO, QUERY_ALL_PACKAGES, PACKAGE_USAGE_STATS, notification listener, accessibility (Notch); INTERNET removed in release. No tile/widget/shortcut (grep TileService|AppWidgetProvider|ShortcutManager|localeConfig across the repo: none). No Autostart/HyperOS guidance in Halo's UI. `allowBackup=false`, no export.
**Breaks:** IslandScreen shows "Notch is off" for both "not enabled" and "enabled but killed" (`isRunning()` only). `HaloLinkProvider.accessibility()` reads Settings.Secure only, so a dead-but-enabled service reports 1. `NotchTimer` is in memory only. `AudioTap.start()` runs at max capture rate whenever lights are on; nothing pauses it on screen off (SCREEN_OFF is used only for AOD and RuleInputs); `tick` writes a probe.log line every 5 s.

**Clipboard (0.2.2) today.** Accessibility service grabs the clipboard through a 1×1 focus overlay after a Copy signal (`CaptureService.kt`); SQLite `clips.db` v2; Keep 7/30/90/365 days; codes 10 min; pin; bubble shows the 50 newest text clips (`Bubble.kt` `PANEL_LIMIT`); swipe-delete with Undo; smart actions; `pinned` share to Nexus (off by default); `health`; Add to Inflow on IBANs only (`ibanTodo`, src/inflow.ts). Stores the plain text of every copy except from Strongroom and `EXTRA_IS_SENSITIVE`; 4–8 digit clips store no text (`ClipKind.CODE_TEXT`). Image clips store only the content URI string. No INTERNET in release.
**Gaps:** no search; App.tsx `LIMIT = 200`, so with Keep up to 1 year older clips are stored but unreachable; no pause or never-save list (grep pause|exclude|blocklist: none); no export; no share target; no `PROCESS_TEXT` anywhere in the repo; no tile. `CopySignal.COPY_WORD = \bcop(y|ied)\b` is English-only. Image row tap hits `ClipStore.reuse` (text only) → "This clip has no text to copy back yet."
**Breaks:** killed by HyperOS cleaners and not rebound without Autostart (DESIGN §4); `ClipLinks.health` uses Settings.Secure only, so the Store shows "on" for a dead service.

**Disagreements and stale claims**
1. docs/handoffs/edge-visualizer.md Current state is 0.5.0; app.json is 0.7.1; 0.6.0 (752cac55, Notch merge), 0.7.0, 0.7.1 have no handoff. Stage 5 (call glow, Quick Settings tiles, music overlay, theme export/import) is not built (grep TileService|ThemeFiles|callGlow|musicOverlay|CREATE_DOCUMENT: none).
2. docs/handoffs/notch.md describes the old separate `apps/notch` (0.4.0, build 6) and says SPEAKER/HANGUP actions are -1; `notch-island/core/Calls.kt` now matches action titles by keyword (marked "UNVERIFIED on a device"; Arabic but no Urdu). `packages/store-manifest/src/index.ts:20` still maps `notch: 'com.haroon.notch'` though AGENTS.md says the app is gone.
3. Halo's 1-hour "Never stop" battery check (edge-visualizer.md NEXT STEP 1) has no recorded result.
4. The "Halo morning briefing" shows only "Briefing ready" / "N things are waiting" on the always-on screen; the lines appear only in Halo's in-app preview (`LinksScreen.tsx:55`, `LinkSurfaces.aod(locked=true)`). Matches docs; low daily value.
5. docs/clipboard/DESIGN §2 and §4 promise history search, image bytes (25 MB) and sealed passwords/codes (Phase 3): none built (grep Bitmap|openInputStream|SecretSealer|Keystore|ACTION_SEND|FileProvider: none).
6. apps/clipboard/app.json 0.2.2 (7) predates the smart actions, pin, expiry and links on main; the handoff says those phone checks never ran.

---

## Mac side: Sieve, Autonomous Browsing, PDF editor desktop and engine, Strongroom extension channel

**Read:** AGENTS.md paragraphs; .claude/rules/ui-and-pdf-engine.md. Sieve: docs/handoffs/sieve.md (resume, Phase 2/3 state, owner decisions, Phase 3 questions), spec non-goals and build order, apps/sieve/{README.md, package.json, src/manifest.json, src/lists.ts, src/options-backup.ts, dl/ and yt/ listings}, packages/sieve-core/src/{backup.ts, dl-takeover.ts}, tools/webstore/{README.md, publish.mjs}. Autonomous Browsing: CLAUDE.md, AI_CONTEXT.md §1-7 and §12-13, docs/prd/README.md, PRD 07 and 08 heads, IMPLEMENTATION-ORDER.md, electron-builder.yml, docs/SIGNING.md, src/main/index.ts (parts), claude-client.ts. PDF: packages/pdf-editor-engine/{README.md, core.js (parts), textedit.js (parts), engine.test.ts}, apps/pdf-editor-desktop/{CLAUDE.md, main.js, package.json, test/e2e.mjs}, handoffs pdf-editor-scan/reader. Channel: tools/vault-api/{src/index.ts (head + routes), migrations 0001-0003}, packages/strongroom-core/src/{entry.ts, sync/protocol.ts, chrome-export.ts}, apps/strongroom-extension/{README.md, src/manifest.json}.
**Not read:** ARCHITECTURE.md, HOW-IT-WORKS.md, AI_CONTEXT §8-11, most PRD bodies, Sieve dl and yt internals, vault-api db.ts/signin internals.

**Sieve (0.3.0):** DNR blocking from 5 default lists + off-by-default AI-summaries list (src/lists.ts), YouTube tools, Chrome download take-over with resumable split engine, DevTools panel, picker, My filters. chrome.storage.local only; no links to any app (grep Nexus/Deputy/aihub/autopilot: none). Lists refresh only at build time (`pnpm --filter sieve build -- --refresh`); options.ts:53 shows the date with no stale warning. Backup v1 = settings + youtube (backup.ts), Downloads settings not included. Phases 4 (media detection) and 5 (YouTube downloads) unbuilt; ~116k rules share Chrome's pool.
**Autonomous Browsing:** routines (9 step kinds), goal loop, 4-layer healing, run queue, export/import with secret redaction, site memory, dry run. AI: Anthropic model through Vercel AI Gateway with `AI_GATEWAY_API_KEY` (claude-client.ts:6-7), not Groq/Gemini. No scheduler, notification, tray or login item (grep). PRDs 07, 08, 09, 11, 12, 13 unbuilt. Nav allowlist unset by default (AI_CONTEXT §12 calls it an exfiltration path). `COMMIT_WORDS` and bot-wall markers English-only (extension/page-core.js:34-35). App identity is `com.cd.*` (Channel Dynamics).
**PDF editor desktop + engine:** desktop is a 13-line Electron shell over `desktop.html` (no Library, no open-with, no packaging). Engine (PDF.js 3.11, pdf-lib 1.17, no fontkit) is shared with Nexus. Added text is Helvetica/WinAnsi only (core.js:351; `shortcut:` ~376 says non-Latin text fails to save; Save shows "Save failed: <pdf-lib message>"). White-out is a plain white rectangle (core.js:252-254), text underneath remains. `getDocument` takes no password; loads use `ignoreEncryption` (core.js:20, 75, 352). engine.test.ts has 2 source-grep checks; behaviour is in Mac-only Chrome e2e.
**Strongroom extension (0.4.0) + vault-api:** logins only in the UI (service.ts:197); cards, notes, passes sync but have no UI. No vault password check (phone only: PasswordHealth.kt). vault-api: one Worker + D1, single account; records are opaque ciphertext ≤90,000 chars, ≤100 per push (protocol.ts LIMITS); unknown entry types decode to null and are kept as "unreadable".

**Disagreements and stale claims**
1. AGENTS.md says Sieve is "sold through the Chrome Web Store" and tools/webstore/publish.mjs accepts `sieve`; the Sieve spec non-goals say private unpacked install and the handoff says "never published".
2. docs/handoffs/sieve.md says the integration is "not yet merged"; main has dl/, yt/ and 0.3.0. It references docs/handoffs/sieve-run-2-close.md, which does not exist.
3. Sieve Downloads-settings backup follow-up (README:340) is unbuilt.
4. **AI_CONTEXT §2 says packaged builds read the real environment only, but src/main/index.ts:135 reads `process.resourcesPath/.env` and electron-builder.yml `extraResources` copies `.env` into the installer; docs/SIGNING.md "Open issue" confirms the gateway key ships in every installer.**
5. Autonomous Browsing PRDs 01, 03–06, 10 say "Draft" though built.
6. pdf-editor-reader.md "A1-A4 must land first" is stale (Scan shipped in Nexus 1.4.0).
7. Engine README says "encrypted PDFs may not save correctly"; there is no password path at all.

---

## Nexus (apps/pdf-editor-mobile), knowledge-core, library-core, scan-core, text-ocr

**Read:** AGENTS.md (Nexus); apps/pdf-editor-mobile/{AGENTS.md, CLAUDE.md}; docs/handoffs/nexus.md (all 606 lines), scan-phase-3.md, pdf-editor-scan.md and pdf-editor-reader.md (current state); docs/superpowers/specs/2026-11-18-nexus-design.md; docs/nexus/PRD.md §3-4; docs/pdf-editor/MERGE.md (owner decisions); docs/pdf-editor/reader/PRD.md (top). Code: packages/knowledge-core/src/{knowledge, prompts, chunk, embedding, types, vectors, schema}.ts; packages/library-core/src/{schema, normalize, fts-query, library}.ts; packages/scan-core (schema, scan-store, scan-service grep); packages/text-ocr (README, build.gradle, assets); app/_layout, (tabs)/index, library, item, settings, meeting, editor; src/nexus/{worker, worker-pool, content, capture, hub-ai, receipt-parse, receipt-read, share-intake, ask-sources}; src/library/{open-library, files, sweep, use-library}; src/links/readers.ts; src/cv/pdf.ts; all 5 manifests (app, audio-chunks, nexus-links, place-reminders, pdf-scan); MeetingService.kt; place-reminders (grep); ai-hub-client contract.ts; ai-hub Jobs.kt and Provider.kt (grep).
**Not read:** ShareActivity/ShareRules bodies, PdfScan camera and filters, NexusLinkProvider, sources.ts/minutes.ts internals, pdf-editor-engine, scan and CV screens, ask-runner, place-sheet UI.

**Today (verified).** Tabs Stream (note, voice, photo, PDF, meeting, Ask), Library (folders, tags, FTS, sort), CV; item screen with transcript, Minutes, Related, Due row, Add to Inflow / Do with Deputy, place reminders; share target; receipts; Ask my life. **Data:** `library.db` is plain SQLite (open-library.ts; no SQLCipher), files under `library/<id>/`, `kn_*` tables (segments, chunks with 512-d float blobs, graph, minutes), copies of Inflow messages, Clipboard pins, Deputy runs when switched on. **Links:** out ADD_TODO, PROPOSE_TASK (taps); in Inflow ask_items/ask_ids/debits, Clipboard pinned, Deputy runs (two switches each); serves `health`, `today` (modules/nexus-links/src/provided.ts). **Permissions:** INTERNET, RECORD_AUDIO, FGS microphone, POST_NOTIFICATIONS, ACCESS_FINE + **ACCESS_BACKGROUND_LOCATION**, RECEIVE_BOOT_COMPLETED (place-reminders), AUTOPILOT; `allowBackup=false`.
**Queue:** `Knowledge.runNext`, 3 workers, stop when AppState is not 'active' (worker.ts, worker-pool.ts); no WorkManager or FGS for transcription.
**Known gaps (verified):** Ask loads every chunk row and blob per question (knowledge.ts:546-556); graph uses the first 24,000 chars (`EXTRACT_CHARS`; minutes.ts:48 notes Arabic script ≈5k tokens per 10k chars, so a 24k Urdu doc exceeds Groq's 8k tokens/min); Ask is vectors only, top 8, no FTS, no date/source filter, thread not saved; no iOS share (no Swift in any module); an added or shared PDF gets text only after it is opened in the editor (files.ts `addPdf` makes the row with no text; editor.tsx `indexItem` is the only writer of pages.json); Stream runs 3 queries per card on every queue tick (index.tsx `useCards`). Meeting notification has no Stop action (MeetingService.kt). No Share/Copy on minutes, transcript or Ask answers (grep). No `ACTION_VIEW application/pdf` filter (grep: SEND only). No lock (USE_BIOMETRIC blocked in app.json) though Nexus keeps plaintext copies of Inflow messages behind Inflow's fingerprint.
**Search (library-core):** FTS5 unicode61 remove_diacritics 2, prefix only, folding in normalize.ts (harakat, tatweel, ZWNJ/ZWJ, Arabic yeh→Urdu yeh, Arabic kaf→Urdu kaf, NFKC). Not folded: alef/hamza forms, alef maqsura, teh marbuta/heh forms (ہ ھ ه), Arabic-Indic and Persian digits, the "ال" prefix.
**Scans have no text:** content.ts falls through to `getBody` for kind 'scan' (empty); nothing calls `setBody` for scans; `scan_pages.ocr_text/ocr_words/ocr_conf` are never written; the PDF writer gets `words: []` (scan-service.ts:295). Scans are findable by title and tags only and absent from Ask.
**text-ocr:** English Tesseract only; feeds nothing (Scan text copies to the clipboard; CV import).

**Disagreements and dead code**
1. AGENTS.md text-ocr entry says "the Scan branch's Phase 4 OCR in pdf-scan is separate and unchanged": there is no OCR in modules/pdf-scan; app CLAUDE.md:59 says "scan pages have no OCR yet"; scan-phase-3.md:39 defers it. **Scan Phase 4 was never built.**
2. Nexus design "Still open: Share-sheet ingestion is not built yet": built (ShareActivity in modules/audio-chunks).
3. docs/handoffs/nexus.md has no "Current state" heading though its resume prompt (line 11) points to one; decisions still say "One OpenAI-compatible adapter over fetch" (superseded by hub-only).
4. **Place reminders (background location, boot receiver, proximity alerts; `modules/place-reminders`, `src/places/*`) are missing from the AGENTS.md Nexus paragraph**; the privacy copy does not mention background location.
5. Nexus keeps INTERNET though no `fetch(` exists in src/ or app/ (check WebView/Metro before removing).
6. Dead: Library kind 'article' (library.tsx:37; Reader unbuilt); CONTRADICTS/SIMILAR_TO edges stored, never shown; design phases N3–N5 and PRD FR-1 cloud OCR for low-density PDFs not built.

---

## Cross-cutting: platform features, language, backup, size

**Read/grepped:** every apps/*/android/app/src/main/AndroidManifest.xml and module manifest; every android/gradle.properties, app/build.gradle, app.json; packages/ui/fonts/*.ttf (`fc-scan`); packages/ui/src/components.tsx; ai-hub-client contract.ts; ai-hub Provider.kt; pdf-editor-engine core.js; design-editor-engine app.js; pdf-editor-mobile src/cv/pdf.ts; Inflow Bank.kt, SearchText.kt, DbKey.kt, AiRunner.kt; Nexus MeetingService.kt and place-reminders; Strongroom DataScreens.tsx, data_extraction_rules.xml, autofill XML; docs/toolchain.md; several handoffs. Three generic Android API web searches.
**Not read:** Electron and extension apps beyond grep; iOS; tools/*-bench sources (no README or results).

**Platform features used:** notification actions (TunnelWall firewall Pause/Resume FirewallService.kt:245; Inflow MedicineReminders.kt:88, SuggestionNotifier.kt:59; Deputy Notifier.kt; Design Editor Notifier.kt:25; HomeNet HomeWatchWork.kt:211); Autofill service + NFC HostApduService (Strongroom); partial photo access (Design Editor access-map.ts); proximity alerts (Nexus place-reminders, `LocationManager.addProximityAlert`); Health Connect read (Inflow); WorkManager (HomeNet `NetworkType.CONNECTED`; Store `UNMETERED` UpdateCheckWorker.kt:77; Deputy one-time); AlarmManager inexact (Inflow); JobService (Strongroom SyncJobService.kt); foreground services in Halo, Deputy, Design Editor, Nexus, Store, Strongroom (KeepAliveService.kt), TunnelWall; share targets in Nexus, Design Editor, Deputy (no sharing shortcuts).
**Absent everywhere (grep *.kt, *.xml, *.json, *.gradle, *.ts(x)):** App widgets/Glance, Quick Settings TileService, ShortcutManager/shortcuts.xml, Direct Share, VoiceInteraction/App Actions, Android Bubbles, Credential Manager/passkeys (a deliberate non-goal, docs/strongroom/DESIGN.md:75-77), per-app language, dynamic colour, CompanionDeviceManager, Geofencing client, Wi-Fi Aware, Live Updates/ProgressStyle, RoleManager. Predictive back is explicitly off in all 11 Android apps.
**SDK:** compileSdk 36 / minSdk 24 from the Expo SDK 54 catalog (docs/toolchain.md:24; not pinned in build.gradle); minSdk 33 for Clipboard, Deputy, Halo, Inflow, Strongroom; 35 for Design Editor mobile.
**Backup:** `allowBackup=false` everywhere. Only Strongroom and Inflow have `dataExtractionRules` (exclude all); **the other 9 Android apps have none, and Strongroom's own comment says allowBackup=false does not stop Android 12+ device transfer** (apps/strongroom/android/app/src/main/res/xml/data_extraction_rules.xml:2). User export exists only in Strongroom (unencrypted CSV, DataScreens.tsx:17-22) and Sieve.
**Size:** 7 apps ship four ABIs (ai-hub, Clipboard, Deputy, Halo, HomeNet, TunnelWall, Store); R8 and resource shrinking off everywhere; no baseline profile. Recorded: Strongroom 73.6 MB → 36.6 MB arm64-only (strongroom.md:117,546); Deputy 67.8 MB (deputy.md:1845); Design Editor 99.1 MB (photo-search.md:164); TunnelWall spike 75.4 MB universal. No cold-start or idle-battery number exists for any app; tools/*-bench hold model benches only.
**Language:** no i18n library, no `values-<locale>`, all strings English literals; `supportsRtl="true"` but no RTL code or tests; packages/ui fonts are Latin only (`fc-scan`), Arabic script falls back to the system font. Arabic-script output is lost in: the PDF editor text tool (core.js:376), Nexus CV PDF (`?????`, src/__tests__/cv-pdf.test.ts:72, src/cv/pdf.ts:53). Transcribe contract has no `language` or `prompt` (ai-hub-client contract.ts:92-97; Provider.kt:191-194 sends only model and response_format). No Eastern-Arabic digit handling in any amount parser; `MoneySurprise.kt:5` "shortcut: PKR only". 37 accessibility roles/labels in packages/ui; no TalkBack run recorded.

---

## HomeNet (apps/netlens, packages/core) and TunnelWall (apps/open_tunnel_vpn, packages/open-tunnel-core)

**Read:** AGENTS.md paragraphs, apps/open_tunnel_vpn/AGENTS.md, apps/netlens/CLAUDE.md; handoffs homenet-toolbox, network-toolkit, firewall-spike-results, opentunnel-country-and-connect, round2-fixes and ecosystem (grep); homenet-toolbox and network-toolkit design non-goals; autopilot §13. HomeNet: src/db/device-store-sqlite.ts, scan/useHomeWatch.ts, Diagnostics/Router/Home screens, components/BackgroundChecks.tsx, netlens-core HomeWatchWork.kt, HomeWatchStore.kt, HomeRules.kt, HomeLinkProvider.kt, DiagnosticProbes.kt, manifests, module TS index; core igd.ts, presence.ts, new-devices.ts, home-shares.ts, dns-benchmark.ts, diagnostics.ts, people.ts, device-repository.ts. TunnelWall: App.tsx, src/data/settings-store.ts, node-cache.ts, vpngate-fetcher, firewall/{activity, copy, data-use, firewall-screen}, ui/{settings-sheet, public-ip}, plugin/opentunnel-android-config.js + manifest.test.ts, app manifest, OpenTunnelVpnService.kt, FirewallService, DataUseReader, FirewallStore, FirewallContract/Decision, LogRetention; open-tunnel-core best-relay.ts, vpngate.ts, shield-share.ts.
**Not read:** iOS/Swift, vendor/ics-openvpn, FirewallEngine.kt, Scanner/DeviceControls/Wake bodies, ping-engine, docs/netlens PRD/SPEC in full, Kotlin test bodies.

**HomeNet today:** LAN scan, names, Router tab (UPnP, live meter, open doors, guest QR, Restart with Deputy), Checks (ping/DNS verdict), Home tab, Wake PC, background who's-home (15 min) and new-device sweep (3–24 h). Stores `netlens.db` (networks, devices with first/last seen, person, mac, trusted; guest Wi-Fi in plain text) and native prefs `homenet_home_watch`. **No history:** no scan log, no diagnostics history (DiagnosticsScreen.tsx:72-100 keeps results in React state), no public-IP history. Links: CHANGED to Halo, PROPOSE_TASK (RouterScreen only); shares who_is_home, new_devices, health. Gaps: no UI shows when the background check last ran (`HomeWatchStore.lastSeenAt` exists, `status()` omits it); no Autostart/battery text; alert label is one of three words (`NewDevices.guess`, HomeRules.kt:54); Checks advice says "restart your modem and router" (diagnostics.ts:190-210) but the Deputy restart card is on the Router tab only; Public IP shown with no shared-address (CGNAT) classification (RouterScreen.tsx:484-491); network id is an FNV hash of `gatewayIp/24` (device-repository.ts:112), so two Wi-Fis with the same router address merge in the foreground list; the app has no `test` script.
**TunnelWall today:** VPN Gate (one source, vpngate.ts:12) + WireGuard; ranked auto-connect (6 attempts), failover, kill switch, Trusted Wi-Fi, Shields, per-app firewall (firestack, `:firewall` process; allow / block on mobile / block always; 7-day log; data use via NetworkStatsManager), split tunnel. Stores `vpn_nodes` (replaced on each refresh), settings, `firewall.db`. Not stored: session history, per-relay success (`failedIds` is a `useRef`, App.tsx:87). Links: Shields CHANGED ping; shares shield, health; only Halo reads `shield`. Gaps: VPN notification has no actions (OpenTunnelVpnService.kt:555-580) and while blocking says "Open TunnelWall to connect or stop blocking"; reconnect/failover/Trusted Wi-Fi logic is in JS (App.tsx:301-360); no metered check before the ~1.3 MB list fetch; data use is calendar month only (data-use.ts:19); split tunnel is a free-text package field (settings-sheet.tsx:217). Committed manifest keeps SYSTEM_ALERT_WINDOW, READ/WRITE_EXTERNAL_STORAGE, VIBRATE (android/app/src/main/AndroidManifest.xml:9-15). `opentunnel://` is exported and BROWSABLE (manifest:49-54).

**Disagreements and stale claims**
1. opentunnel-country-and-connect.md "refresh on every app open" vs App.tsx:40,189 (only when the cache is ≥1 h old).
2. homenet-toolbox.md says background checks and P4 are "Not merged"; they are on main. Its Current state still points at pod install.
3. homenet-toolbox-design.md:38 non-goal "no alerts or presence tracking while the app is closed" is superseded.
4. network-toolkit.md Current state (firewall branch unpushed) vs ecosystem.md:53 (on main as #14).
5. round2-fixes "kill switch not enforced app-side" superseded by KillSwitch.kt. The opentunnel handoff says RECEIVE_BOOT_COMPLETED is kept; it is not in the committed manifest and OnBootReceiver is removed (manifest:68).
6. Likely measurement flaw (needs a phone): DnsBenchmark resolves `example.com` three times through `InetAddress.getAllByName` (DiagnosticProbes.kt:55), so attempts 2–3 probably hit the resolver cache and SLOW_DNS_SERVER under-fires.

---

## Store, release pipeline, app-link-contract, packages/ui

**Read:** docs/app-store.md, docs/toolchain.md, .claude/rules/release-pipeline.md, apps/store/CLAUDE.md, packages/app-link-contract/README.md, docs/handoffs/ecosystem.md (open items and state, by grep), round2-fixes.md, security-fixes.md, docs/build-sessions.md (head). Store: App.tsx, src/{health, HealthScreen, status, present, api}.ts, its 4 tests, app.json, manifests, store-installer Kotlin (Installer, InstallWorker, UpdateCheckWorker, Health, Packages, receivers) and index.ts. Release: packages/store-manifest/src/index.ts; tools/release/src/{apps, main, guard, changed, release-android, upload}.ts, rollback.ts (head); .github/workflows/ci.yml; tools/store-api/src/index.ts. Contract and UI: app-link-contract src/{links, health, names, index}.ts, fixtures/sibling-packages.json; packages/ui src/{components, theme, tokens}, web/base.css, tokens.test.ts. All apps' Kotlin providers and readers and manifests.
**Not read:** other contract fixtures, test bodies, worker.test.ts, tools/webstore, full rollback.ts, middle of ecosystem.md; no APK measured.

**Store today.** Lists the manifest, installs and updates (itself included), checks every 6/12/24 h on unmetered networks (UpdateCheckWorker); verifies sha256, package and pinned cert (ApkVerifier); Setup and health screen (health.ts). Gaps: no "Update all"; row never shows size (`sizeBytes`, `minSdk`, `iconUrl` unused in UI); `last_seen_at` validated but never displayed; no metered warning on download; `.part` deleted in `finally` (Installer.kt) and the Worker has no Range support (`serve()`), so a failed 60–85 MB download restarts at 0; UpdateCheckWorker re-posts "Update available" each cycle (no dedupe, no `setOnlyAlertOnce`). On Xiaomi `Installer.commit` forces USER_ACTION_REQUIRED, so every update needs a tap. A packages/ui change releases all 11 apps. Autostart card (`needsAutostart`) only for deputy, clipboard, halo, inflow; HomeNet's background check, TunnelWall Shields, Strongroom and AI hub get none.
**Release:** guard (HEAD on origin/main, clean tree; `--from-branch` bypass), rollback rebuilds the old commit with versionCode = published + 1; manifest holds only the latest release per app; changelog = commit subject; CI auto-releases affected apps. The Worker has no DELETE/list/prune: every release adds ~60 MB to R2 forever.
**packages/ui:** Screen, Header, Group, Row, Button, Field, Segmented, TabBar, Notice, Empty, Sheet, RecordMenu, confirmAction. Tests: tokens (WCAG AA) and CSS freshness only. No toast/undo primitive (Clipboard hand-rolls Undo, App.tsx:165); destructive actions say "This can't be undone". No RTL handling (no `writingDirection`, `I18nManager`, i18n); `Group` uses `marginLeft` (components.tsx:267); fixed `lineHeight` (body 23); Latin-only fonts.

**Contract: declared links (verified in code)**

| Share (authority / path) | Provider | Caller allowed | Owner switch | Reader |
|---|---|---|---|---|
| `<app>.applink` / `health` | HomeNet, TunnelWall, Nexus, Design Editor, Deputy, Strongroom, Inflow (legacy authority), Clipboard, Halo | any same-key sibling | none (always) | Store (all); Halo (TunnelWall's) |
| `health` for AI hub | **no provider** | – | – | Store lists it, shows "Not reported" |
| inflow.autopilot / `suggestions` (+ update) | Inflow | same-key sibling | AI on | Deputy, Halo |
| inflow.autopilot / `items/#` (undeclared legacy) | Inflow | `com.haroon.deputy` only | live reply suggestion | Deputy |
| inflow.autopilot / `briefing` | Inflow | Halo only | `briefingShare` | Halo |
| inflow.autopilot / `ask_items`, `ask_ids` | Inflow | Nexus only | `nexusAsk` | Nexus |
| inflow.autopilot / `debits` | Inflow | Nexus only | `nexusDebits` | Nexus |
| netlens.applink / `who_is_home`, `new_devices` | HomeNet | same-key sibling | sharing + per-feature (HomeRules.kt:174) | Halo; Inflow (`who_is_home`) |
| opentunnel.applink / `shield` | TunnelWall | same-key sibling | Shields on | Halo |
| deputy.applink / `waiting` | Deputy | same-key sibling | "Share what is waiting…" | Halo, Inflow |
| deputy.applink / `runs` | Deputy | Nexus only | "Let Nexus read my run history" | Nexus |
| strongroom.applink / `expiry` | Strongroom | same-key sibling | expiry share | Inflow |
| clipboard.applink / `pinned` | Clipboard | Nexus only | "Let Nexus read my pinned clips" | Nexus |
| pdfeditor.applink / `today` | Nexus | same-key sibling | "Show what is due today…" | Inflow (count) |

Actions and pings: `PROPOSE_TASK` (Deputy; callers Inflow, Nexus, HomeNet, Design Editor); `ADD_TODO` (Inflow; callers Nexus, Clipboard); `RunSuggestionActivity` (Deputy, undeclared, headless; caller Inflow Run); `com.haroon.autopilot.CHANGED` (Halo receiver; senders Inflow, HomeNet, TunnelWall). Not a link: Design Editor → Nexus ShareActivity (SEND_MULTIPLE). Only `today` has no `defineShare`, TS declaration or fixture.

**Disagreements and stale claims**
1. docs/app-store.md §3 says updates install without a prompt on Android 12+; Installer.kt forces a tap on Xiaomi.
2. app-store.md §2 and ci.yml dispatch text list 4 apps; there are 11 (apps.ts). app-store.md and release-pipeline.md say a ui change "releases all four": it is 11.
3. app-store.md developer-verification checklist lists 7 packages; misses strongroom, clipboard, halo, ai-hub.
4. app-link-contract/README.md:16 says only Inflow and Deputy declare AUTOPILOT; ten apps do. README signing finding (b) says Inflow's gradle has no release block; apps/inflow/android/app/build.gradle:109-123 has one.
5. ecosystem.md:142 "RunSuggestion hardening": RunSuggestionActivity.kt still has no callingPackage check or extras validation; README lists it as open.
6. `notch` still in ANDROID_PACKAGES with no app.
7. Store permission list in docs omits FOREGROUND_SERVICE(+DATA_SYNC) and AUTOPILOT.
8. ui token brand names still "NetLens" and "OpenTunnel".
9. Inflow and Clipboard write `last_seen_at` only at service connect, so the heartbeat does not show the service is alive now.

---

## Strongroom (phone), Strongroom extension, strongroom-core, vault-api

**Read:** AGENTS.md (Strongroom); docs/handoffs/strongroom.md (head, 140-330, 585-852), strongroom-sync.md, strongroom-otp.md, strongroom-passes.md, strongroom-extension.md, strongroom-extension-security.md, strongroom-mobile-email-recovery.md, email-login.md, ecosystem.md (grep); docs/strongroom/DESIGN.md (§4, §8, §10, §15.4-15.6, Passes, §16); email-login-decisions spec. Code: apps/strongroom manifests (main, release, syncTest), data_extraction_rules.xml, app.json, package.json, module index.ts, StrongroomVaultModule.kt, core/{Vault, Crypto, VaultFormat, Entry, SmsCodes, Browsers, ExpiryIndex, PasswordGenerator, Saves, ClipClear, FormDetector}, android/{StrongroomAutofillService, KeepAliveService, SyncJobService, SmsFill, SmsReceiver, SensitiveClipboard, ExpiryShare, ExpiryLinkProvider, AppHealth, StructureReader, SyncConfig, ScanActivity head}, src/{SettingsScreen, VaultScreen, health, PasswordCheckScreen, sync-flow, forms}. Extension: manifest, README, service.ts requests, device-vault.ts. tools/vault-api: config, routes, migration 0001, mailer.ts; deploy-vault.yml. Cross-app walls: Inflow BriefingReaders, Deputy DefaultTrust, AI hub CallerPolicy, Clipboard ClipStore, NEVER_SHARE.
**Not read:** SyncSession/SyncMerge/EmailRecovery bodies, MigrationImport, NFC tag code, Datasets/UnlockActivity, vault-api db/auth/signin, strongroom-core TS bodies, plans, test bodies.

**Today (0.3.0).** Login (+TOTP), Card, Note, Pass; Argon2id 64 MiB + HKDF + AES-GCM; recovery key; optional account key. Autofill service (not accessibility): fill, locked match index, card fill with fingerprint, strong-password suggestion on signup, Save/Update, TOTP datasets, SMS code fill (off by default). Trusted browsers Chrome and Firefox only (Browsers.kt). Pass barcode and 60 s NFC Type 4 tag. Settings: auto-lock, fingerprint, keep-alive, SMS, Xiaomi battery row, password change, recovery key, email recovery, sync, Password check, Google CSV and Authenticator import, Export all (plaintext CSV, skips passes: `ExportCounts.passesSkipped`), Delete all, expiry share. Sync via Cloudflare Worker + D1 (ciphertext only), 15-minute JobScheduler download. Walls verified: AI hub CallerPolicy denies it; Deputy DefaultTrust blocks it; Clipboard skips its clips; NEVER_SHARE. **Breaks:** no fills before first unlock after a reboot (no boot receiver); SMS receiver without Autostart unverified. `SmsCodes.KEYWORD` English + Roman Urdu only and `DIGITS` uses `\d`; `filterRows` (forms.ts) matches name and username only, though the empty state says "search for a site or username". StructureReader keeps only `AUTOFILL_TYPE_TEXT` (marked shortcut), so card expiry dropdowns are not filled. `PasswordGenerator` is only used by the signup suggestion; no Generate button in EditScreen. ScanActivity is camera-only, so a 2FA QR shown on the same phone cannot be scanned.
**Extension (0.4.0):** logins and TOTP only; no cards/notes/passes UI, no generator, no health check, no clipboard auto-clear.

**Disagreements and stale claims**
1. docs/handoffs/strongroom.md Current state is 2026-11-01 ("PR #7 open", 0.2.2); says release has no INTERNET, but the release manifest and manifest.test.ts keep it.
2. strongroom-sync.md resume prompt says Task 8 waits; its own log says 0.2.0 shipped and the Worker is live.
3. email-login.md says phone and extension "to do", migration 0003 "NOT applied"; the code is on main. **No doc confirms the Cloudflare mail destination and sender were verified, so email recovery and email sign-in are unproven live.**
4. strongroom-passes.md says "not merged"; it is on main (#48).
5. **"Strongroom pass expiry + Wi-Fi entry", listed as in flight, has no code** (ExpiryIndex.kt: "Passes have no expiry date"; Entry.kt has no Wi-Fi type); ecosystem.md:95,273 calls them owner-decision gaps.
6. DESIGN §4 owner rulings (2026-11-10, lock-free device key holding the full login token in the extension) say "accepted because no real vault"; the real vault is now synced, so by their own wording they are due for review.
7. `DeviceVault.protect/unprotect/'fingerprint'` (extension device-vault.ts) is called only by its test.
8. strongroom-otp.md: a debug "synctest" build with the real account's data and screenshots allowed may still be installed beside the Store app.
9. Vault re-key is "not built" (DESIGN §10); no code.

---

## Link matrix and designed-but-not-built

**Read:** AGENTS.md (all paragraphs); docs/superpowers/specs/2026-11-18-autopilot-design.md (whole); docs/handoffs/autopilot.md (whole); docs/handoffs/ecosystem.md (grep, decisions, S1-S3); packages/app-link-contract/{src/links.ts, names.ts, health.ts, index.ts, fixtures, android/*}; packages/autopilot-contract/src/{index.ts, inflow-shares.ts}; every src/main AndroidManifest.xml (provider, permission, exported, intent-filter, queries); providers and readers: inflow AutopilotProvider.kt; netlens HomeLinkProvider.kt, HomeRules.kt; deputy DeputyLinkProvider.kt, LinkRows.kt, RunSuggestionActivity.kt; nexus-links ProvidedRows.kt, Readers.kt, NexusLinksModule.kt; clipboard ClipLinks.kt; strongroom ExpiryLinkProvider.kt; open_tunnel ShieldLink.kt; design-media AppLinks.kt, Handoffs.kt; halo LinkShares.kt, LinkSurfaces.kt, LinkTiming.kt, WaitingBubble.kt; store Health.kt, src/health.ts. Later/Non-goal sections of ~20 specs; docs/design-editor/PRD §8, deputy/PRD §8, ai-hub/PLAN, pdf-editor/{reader, scan}/PRD §8.
**Not read:** app screens, test bodies, iOS, the 45 plans line by line, vault-api beyond the route list.

Trust call sites checked (every reader calls AppLinkTarget first): Inflow BriefingSource.kt:40, InflowCoreModule.kt:602, SuggestionNotifier.kt:128; Halo Links.kt:120; Nexus LinkReader.kt:24, NexusLinksModule.kt:46; Deputy RunSuggestionActivity.kt:41; Store Health.kt:34; HomeNet HomeWatchWork.kt:147, NetlensCoreModule.kt:396; Clipboard ClipboardCoreModule.kt:124; Design Editor Handoffs.kt:36,71; TunnelWall TunnelLinkStore.kt:68.

### Matrix (row = the app that reads or starts; column = the other app)

Legend: S share read, A screen-first action, B data-free CHANGED ping, K AI hub bound service, F share sheet, L launch only, V vault server (Mac).

| from \ to | AI hub | Clipboard | Deputy | Design Ed. | Halo | HomeNet | Inflow | Nexus | Store | Strongroom | TunnelWall | Mac apps |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **AI hub** | | | | | | | | | | | | |
| **Clipboard** | | | | | | | A (IBAN only) | | | | | |
| **Deputy** | (own key) | | | | | | S suggestions, items/# + state write | | | | | |
| **Design Ed.** | K | | A | | | | | F (photos) | L | | | |
| **Halo** | | | S waiting; L | | | S who_is_home, new_devices | S suggestions, briefing; L | | | | S shield, health | |
| **HomeNet** | | | A (router restart) | | B | | | | | | | |
| **Inflow** | K | | A ×2 (Run, Pay) | | B | S who_is_home | | S today | L | S expiry | | |
| **Nexus** | K | S pinned | S runs; A | | | | S ask_items, debits; A | | L | | | |
| **Store** | (no row) | S health | S health | S health | S health | S health | S health | S health | | S health | S health | |
| **Strongroom** | | | | | | | | | | | | V (extension) |
| **TunnelWall** | | | | | B | | | | | | | |
| **Mac apps** | | | | | | | | | | V (extension) | | |

Owner switches for each share: see the contract table in the Store record above.

### Empty cells worth filling (both sides hold data the other would use)
1. HomeNet ↔ TunnelWall: "home" is defined twice. HomeNet pins gateway + router UDN with no location permission (HomeWatchWork.homeLan:96); TunnelWall's Trusted Wi-Fi needs ACCESS_FINE_LOCATION (WifiIdentity.kt).
2. HomeNet ↔ Nexus: Nexus place reminders use FINE + BACKGROUND location (place-reminders, PlaceAlerts.kt:35) although HomeNet can say "on home Wi-Fi" without location.
3. Inflow ↔ Nexus receipts: Inflow attaches payment screenshots (#110, src/autoReceipts.ts); Nexus matches scans to debits but stores nothing. Neither shows the other's receipt.
4. Deputy → Halo: Deputy never pings Halo; a gate lasts 5 minutes and Halo re-reads every 15 (LinkTiming.STALE_MS).
5. Deputy → Inflow: PROPOSE_TASK `ref` accepted (Proposal.kt:24), never read; a bill started with Pay with Deputy never updates.
6. Inflow → Design Editor: Autopilot "Make a card" (`designeditor://card`) not built; the scheme has no route.
7. Clipboard → Inflow: only IBANs; any other copied text cannot become a to-do.
8. Nexus → Inflow Vitals: Minutes cannot turn "take X twice a day" into a medicine (inbound only, so NEVER_SHARE_DATA holds).
9. Store ↔ all: 11 two-sided switches in 7 apps; no screen shows both ends.
10. Mac apps: strongroom-extension, Autonomous Browsing and Sieve are disjoint from each other and from the phone (except the vault server).
11. AI hub → Store: no health row (dead reader).

### Dead or orphan links
- Dead reader: `ai-hub` in HEALTH_AUTHORITIES (packages/app-link-contract/src/health.ts:27); no provider, no AUTOPILOT in AI hub.
- Dead field: PROPOSE_TASK `ref`.
- `today` (Nexus) has no `defineShare`, TS declaration or fixture.
- Stale comment: inflow core/BriefingReaders.kt:29.

### Designed, not built on main (each grepped)
- Autopilot stage 3: creature, wallpaper, `designeditor://card`, week and month cards (grep creature|wallpaper|WallpaperManager|designeditor://card: none).
- Autopilot residuals: bubble list with Run and Skip (bubble only opens the app, WaitingBubble.kt:61); "Starting: …" screen (design R10); Deputy `ref` write-back; Deputy gate ping to Halo; RunSuggestionActivity caller check.
- Halo stage 5: charging fill, low-battery breathing, call glow, Quick Settings tiles, music overlay, theme export/import (grep TileService|exportTheme|MusicCard: none).
- Heavy edits (eraser, background blur, face fix). Reader (save pages, TTS). Inflow "to check" list for AI-only transactions; budgets and overspend alerts.
- Design Editor PRD later ideas: design → MP4, animated WebP, lossless merge, PDF compress.
- Autopilot §13 later ideas: TunnelWall "an app contacted a tracker" on the edge (no tracker log); "what did I do last Saturday" day pages.

### Disagreements
1. Autopilot design header still says "waiting for the owner's approval"; §8.1 says only Inflow and Deputy declare AUTOPILOT (11 manifests do); §4/§6 say Inflow keeps its own keys (now hub-only).
2. **Autopilot stage 2 is mostly built, not "planned"**: edge waiting pulse (Links.kt WAITING_FLASH), always-on Waiting row (LinkSurfaces.aod), digest (Inflow Digest.kt, DigestAlarmReceiver), bubble (WaitingBubble.kt). Not built: the bubble's Run/Skip list and the "Starting…" screen.
3. **Autonomous Browsing calls an Anthropic model through the Vercel AI Gateway** (src/main/automation/claude-client.ts), outside the "Groq or Gemini via AI hub" rule; AGENTS.md only says the dry run makes no model call.
4. AGENTS.md "Shields (HomeNet, Halo, TunnelWall)": Shields is TunnelWall + Halo; HomeNet's part is `new_devices`.
5. The reader also reported that quick edits are unbuilt; the lead checked and found them built (`apps/design-editor-mobile/modules/design-media/android/src/test/.../{UpscaleMathsTest, CutoutMathsTest, VisionModelsTest}.kt` and their sources). The Design Editor reader is right on this point.

---

## Lead's own checks (2026-11-25)
- `apps/autonomous-browsing/src/main/index.ts:136` reads `process.resourcesPath/.env`; `electron-builder.yml:14-17` copies `.env` into extraResources. Confirmed.
- `android:dataExtractionRules` appears only in apps/inflow and apps/strongroom app manifests. Confirmed.
- `ACCESS_BACKGROUND_LOCATION` in apps/pdf-editor-mobile/modules/place-reminders/android/src/main/AndroidManifest.xml:3; AGENTS.md has no "place reminder" or "background location" text. Confirmed.
- `VerbMatcher.kt:17` `NON_LETTERS = Regex("[^a-z]+")`. Confirmed.
- Brand kit from an image: commit 4fc78b36 on main ("add brand colours from an image (local median-cut palette …)"). Confirmed merged.
- Quick edits (cut-out, upscale) are on main (tests and sources in design-media). Confirmed built.
- `packages/scan-core/src/scan-store.ts:100` reads `ocr_text`; only a test writes it. Confirms scans carry no text.
- No androidx.work in any apps/inflow gradle file. Confirmed.
- `SuggestionStore.closeReplies` is the only close function in Inflow core. Confirmed.
- `packages/store-manifest/src/index.ts:20` still maps `notch`. Confirmed.
