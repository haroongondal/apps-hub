# Wave 2: handoff

This run builds the Wave 2 slices from `docs/ideas/round-3.md` (section 7). It ran unattended on 2026-12-02 in a claude.ai cloud container, because the owner was offline and asked for the next wave.

**Base:** the unpushed `wave-1` branch (0fc531b2), on top of `origin/main` 4a9fadb0. So `wave-2` holds Wave 1 too. Merge or rebase it after Wave 1 reaches main.

## Where things are

- **Branches:** one per area, `w2/<name>` (worktrees in `/home/user/apps-hub-wt/w2-<name>`), merged into `wave-2`.
- **Nothing is pushed, released or installed.** GitHub refuses pushes from this container (checked again on 2026-12-02).

## Scope

| Area | Items |
|---|---|
| Inflow | P11: keeps listening (keep-alive alarm, bill reminders after reboot) |
| Nexus + AI hub | F13: make scans searchable, on a tap, through AI hub. P21: transcription language hint |
| HomeNet + TunnelWall | I7: home bit (`home_now` share and a TunnelWall switch, both off by default). F15: VPN notification actions |
| Store | I8 slice: "What your apps share" (static map from the contract) |
| Deputy | F16 slice: mic language choice |
| Design Editor | F5: offline Urdu, Arabic and Roman Urdu photo search words, plus Eid and Ramadan dates. F11: reels skip blurry, dark and repeat shots |
| PDF engine | F6 slice: Urdu and Arabic text saves (drawn as an image) |
| Sweep (after merges) | P13: device-transfer exclusion rules for the apps that lack them |

**Parked, waiting for the owner:**
- **P8, Strongroom sealed backup file.** Open question 3: Android backup was turned off on purpose.
- **P12, Autonomous Browsing key out of the installer.** Open question 1: does the AI rule apply to that app?
- **Not in this run, as in Wave 1:** tiles, launcher shortcuts and the Inflow CSV export.

## Rulings

- Ruling: Wave 2 builds on `wave-1` instead of main — Wave 1 is not on main yet, and the same files change in both — if Wave 1 changes before it merges, rebase `wave-2`.
- Ruling: every new data flow is on a tap or behind a switch that is off by default — F13 sends page pictures to Gemini through AI hub only after a confirm sheet; I7 adds a HomeNet switch and a TunnelWall switch, both off — cost if wrong: the owner turns them on.
- The same limits as Wave 1 apply:
  - **No Android build.** There is no Android SDK, and Google Maven is blocked. Android-facing files are listed as not compiled here.
  - **Pure Kotlin is checked** with the JVM harness.
  - **TypeScript tests and typecheck run normally.**

## Ledger

One record per area, then the reviews and their fixes. Each record gives the commits, what was built, the tests that ran with their real counts, the files that were **not compiled here**, the rulings and the phone checks. "Harness" means the JVM-only check from Wave 1.

### deputy (e37cc17f) — F16 mic language
Language chip (English / اردو / عربي) under the mic in RunPanel (Segmented); stored as `speechLanguage` in deputy-settings via OwnerStore (outside Settings JSON), English default; `listen` passes EXTRA_LANGUAGE + EXTRA_LANGUAGE_PREFERENCE (en-US, ur-PK, ar); module fns getSpeechLanguage/setSpeechLanguage; core/SpeechLanguage.kt mapping + SpeechResult.map (codes 2/3 with Urdu/Arabic -> "This phone can't listen in Urdu yet. Try English or type the task."; English -> generic; network/audio own messages; cancel/no-match nothing); src/speechLanguage.ts. Text only fills the task box. Tests: TS 28/28 (speechLanguage.test.ts 2 new), typecheck clean; harness SpeechLanguageTest 7/0/0 (16 main, 14 test). Not compiled: DeputyAgentModule.kt, OwnerStore.kt. Rulings: infer unsupported from codes 2/3; no ACTION_GET_LANGUAGE_DETAILS pre-check; stored outside Settings JSON. Phone: Urdu/Arabic text lands in box, nothing runs; unsupported recognizer shows the message (record actual code on HyperOS); choice survives restart; English unchanged; labels render.
### pdfengine (b1af4ba4) — F6 Urdu/Arabic text saves (image slice)
packages/pdf-editor-engine/arabic-text.js (hasArabicScript over 5 ranges; renderTextBox: browser shaping on canvas, rtl, scale 3 (min 2, side ≤ 8192), PNG; saveFailureMessage); core.js routes added boxes with Arabic script to embedPng/drawImage through box() (rotation kept), Latin-only keep drawText; plain save-failure messages instead of the raw pdf-lib error; script loaded in desktop.html, mobile.html and build.mjs. Tests: engine.test.ts 5/5 (3 new). Real Chromium check (Playwright, desktop.html over file://): Urdu + Hello box saved, no errors; pdf-lib finds 1 image XObject; pdf.js text = ["Hello"]; rendered page shows joined RTL Urdu. Mobile editor.html is generated (gitignored); build.mjs runs. No Kotlin. Rulings: whole box is an image if any Arabic char (Latin in mixed boxes not selectable); font stack Noto Naskh Arabic → … → sans-serif; textedit.js (editing existing text) unchanged except plain message; multi-line Arabic right-aligned. Phone: Urdu/Arabic box saves and shows shaped; Latin box still selectable; mixed box saves; no Arabic font → not blank.
### store (ee9bf364, e901c145) — I8 static "What your apps share"
Screen from a row at the top of Setup and health: installed pills; "Shares you turn on" (provider, readers, switch per app); "Actions" (PROPOSE_TASK, ADD_TODO "Asks you first"; CHANGED "No screen, carries no data", senders HomeNet, TunnelWall, Inflow, Deputy); "Health rows" (always on, incl. AI hub); "Why a link may do nothing"; "Not installed: <app>" per row. Line under title: switches live in each app, Store cannot see them. Table src/links-map.ts; LinksScreen.tsx; links-map.test.ts fails when app-link-contract/autopilot-contract declare a share/action the table lacks (checked by renaming a row); home_now row included (HomeNet switch, read by TunnelWall). Lead corrections in e901c145: Deputy as CHANGED sender; Deputy marks an Inflow suggestion started (state only) on Start of a Pay with Deputy draft from Inflow; Inflow suggestions gated by "Use AI". Tests: store 40/40, tsc clean. No Kotlin. Rulings: hand-listed shares outside the two contract packages are not auto-checked; test imports autopilot-contract by relative path (no new dependency); readers from AGENTS.md. Phone: open from Setup and health, Back returns; installed state matches; "Not installed" warnings; large font and dark mode.
### inflow (aed6509d) — P11 keeps listening (RISKY: alarms, background runs of AI batch)
android/KeepAliveAlarm.kt + KeepAliveReceiver (not exported, no intent filter): inexact setAndAllowWhileIdle, 3 h after arming; armed at boot, by StoreHolder.heartbeat (listener connect, app start, front), and re-armed in finally after each fire. On fire (goAsync, ≤25 s): requestRebind when access granted but listener not connected; Gmail sync if gmailLastSyncAt ≥15 min old; AI batch if aiLastRunAt ≥30 min old, both via existing one-shots (GmailSync.schedule(ctx,0), AiRunner.runIfDue; wrappers runSoon/runIfDueSoon) so no double run. core/KeepAlive.kt decide(). Bill reminders: Run saves id:at in meta `billReminders` (removed on fire); re-armed at boot and by heartbeat (covers force-stop), idempotent per id, skips deleted suggestions; shortcut comment removed. BootRearm.onBoot: summary, medicines, bills, keep-alive, each independent. Tests: harness 532/0/0 (50 main, 50 test; baseline 512) incl. KeepAliveTest 9, BillRemindersTest 6, KeepAliveWiringTest 4, BootRearmTest 5; pins updated: DigestWiringTest, BootRearmTest, ManifestTest (checked by hand: permissions and exported set unchanged); TS 164/164; tsc clean. Not compiled: KeepAliveAlarm.kt, BillReminderAlarm.kt, SuggestionNotifier.kt, SuggestionReminderReceiver.kt, DigestAlarm.kt, StoreHolder.kt, GmailSync.kt, AiRunner.kt, manifest. Rulings: reminder time kept in meta; missed reminder < 24 h late fires a minute after boot, older dropped; each heartbeat pushes keep-alive 3 h out; timers not restarted by keep-alive (only one-shots); no notification. Phone: force-stop with Autostart on, 3+ h -> Gmail + AI ran, listener back; Autostart off -> nothing until opened; reboot -> bill reminder fires 08:00 due day; force-stop + open -> reminder fires; no keep-alive notification.
### nexus + ai-hub (a73d4785, ff0bfd9f F13; 296ebcfe P21) — RISKY (new data flow to Gemini; hub contract)
F13: "Make searchable" button on a scan screen; once-per-scan consent sheet ("The page pictures go to Gemini, through AI hub, to read their text." + the text is then handled like a PDF's); each unread page -> ai.readImage(file, SCAN_TEXT_PROMPT), HUB_MAX_IMAGE kept; text saved per page in scan_pages.ocr_text (setPageText), Library body = pages joined, enqueue(); content.segments one per page, cited by page; src/nexus/scan-text.ts; scan text read through pure-TS ScanStore. Card/sheet pages -> whole scan refused, button hidden; kept-out hidden. P21: optional `language` en/ur/ar in client contract (TS, fixture, README, Kotlin HubLimits + requireHub version gate in AiHubClient); hub Request reads language (v3 only), Provider sends `language` form field only when set, Worker passes it; Nexus Language per recording (Auto default, library/<id>/language.txt) + "Transcribe again" (keeps old transcript until new saved; saved pieces reused only for the same language). Tests: Nexus 258/258, scan-core 35/35, knowledge-core 139/139, ai-hub-client TS 14/14, ai-hub TS 9/9, typechecks clean; harness ai-hub 148/0/0 (baseline 146), ai-hub-client 14/0/0 (was 12). Not compiled: Worker.kt, AiHubClient.kt; screens typechecked. Rulings: language requests are v3 (older hub -> "Update AI hub"), others still v1/v2; mixed card scans refused whole; consent counted once any page read; edited page keeps old text; language file per item. Phone: Urdu bill scan -> search + Ask; card-mode/kept-out no button; hub states; Urdu meeting Transcribe again keeps old transcript; old hub -> "Update AI hub".
### design (834ed55b F5 + F11 TS, 3e0704cc app + Kotlin F11)
F5: packages/media-core/src/query-words.ts (298 entries, ~2,100 spellings: Urdu, Arabic, Roman Urdu, filler words); foldWord mirrors normalizeForSearch plus heh/alef-hamza/yeh folds (barree yeh kept apart); loose Roman Urdu spelling only for 4+ letters; Latin unknown words pass through, unknown Urdu/Arabic dropped; hint "Try another word, or English." only when nothing left and no date; parseReelQuery maps words (ReelQuery.hint optional); Photos tab search uses the same mapping. Dates: Roman Urdu/Urdu/Arabic months, aaj, kal (= yesterday), pichle/guzishta, is mahine/saal, weekdays incl. jumma; Eid ul Fitr/Adha/plain Eid/Ramadan windows from islamic-dates.ts (2018-2032 constant from Intl umalqura; test re-checks every entry) ±1 day. English collision scan: 12 changed words; real collisions removed. F11: core/ReelQuality.kt reelFlags reuses cleanupGroups with Clean up defaults (blur < 132.1, dark/blown low spread, copy/look-alike groups keep best); bridge reelQuality(uris) via CleanupTool; pickReelPhotos(found, ranked, quality?) drops weak and keeps one per group, returns skipped (footer note); backs off when fewer than min(candidates, 8) remain; failure/missing index -> as before. Tests: media-core 218/218 (query-words.test.ts 15 new), typecheck clean; design-editor-mobile 154/154, typecheck clean; harness ReelQualityTest 5/0/0 (design-media baseline on wave-1: 294 tests, 89 failures pre-existing in the harness). Not compiled: CleanupTool.kt, DesignMediaModule.kt. Rulings: Eid without year = latest begun; kal = yesterday; hafta left out; weekday alone = latest incl. today; ramadan 2030 picks January; back-off below 8; dismissals and screenshots ignored; dHash grouping only. Phone: 10 Urdu queries vs English; Eid ul Adha 2025 / ramzan reels; reel skips blurry/dark/burst with note; unknown Urdu word hint.
### Review A (security-engineer, opus): inflow aed6509d, nexus a73d4785 + ff0bfd9f, 296ebcfe
0 Important. Clean on privacy: receiver not exported, IMMUTABLE explicit PendingIntent; AI batch is the same runIfDue path with Use AI + R44 filters; Gmail only when configured; no double runs; bill reminders same visibility; not directBootAware. Nexus: tap + consent before first page; kept-out refused before run/per page/before save; card scans refused; 7 MB cap; scan chunks fenced in Ask; keep-out keeps segments and body by design (as transcripts). Language validated en/ur/ar in TS, Kotlin HubLimits and hub Request (CRLF refused); language.txt parsed; requireHub same; failed Transcribe again keeps old transcript.
Minors sent back: Inflow keep-alive ran Gmail/AI with notification access revoked (lead ruling: gate on listenerAllowed); fire held the shared executor up to 25 s; BillReminders cap dropped soonest-due. Nexus: empty successful transcription deleted the old transcript; scan screen count cosmetic.
Fix: nexus aa944a41 — empty re-transcription fails with 'The new transcript came back empty. Nexus kept the one you had.' (old transcript and search text kept; first empty transcript and an emptied note behave as before; pipeline test); scan screen passes the reloaded page count. knowledge-core 140/140, Nexus 258/258, typechecks clean.
Fix: inflow c4770157 — keep-alive runs Gmail/AI only while notification access is allowed (rebind unchanged); fire on its own fireExecutor (WAIT_MS 25 s kept); BillReminders over 50 drops the latest-due. Harness 533/0/0; TS 164/164; tsc clean.
### sweep (lead) — P13 device-transfer exclusion
AI hub, Clipboard, Deputy, Halo, Store, Nexus, Design Editor (phone), HomeNet and TunnelWall now point android:dataExtractionRules at res/xml/data_extraction_rules.xml excluding root, file, database, sharedpref and the device_* (direct-boot) domains in both cloud-backup and device-transfer; Inflow and Strongroom rules gained the device_* domains. Central guard tools/release/src/__tests__/backup-rules.test.ts checks every releasable app (fails with one attribute removed). Tests: tools/release 74/74; Inflow and Strongroom backup-rules 2/2 each; all 11 touched apps' TS tests pass (strongroom 116, open_tunnel_vpn 155, netlens 1, clipboard 41, store 40, deputy 28, halo 142, ai-hub 9, pdf-editor-mobile 258, design-editor-mobile 154, inflow 164). Not compiled: the manifests and XML (aapt). Phone: a Xiaomi phone-to-phone transfer to a second phone carries no app data for these apps (only checkable with two phones).
### hometunnel (134b879e I7 HomeNet, 1550868b I7 TunnelWall, 17c022da F15) — RISKY (new share, new background work, VPN trust)
HomeNet: switch "Tell my other apps when I'm on my home Wi-Fi" (off; served only while "Share with my other Haroon apps" is on); share home_now {on_home, since, checked_at} declared in packages/core/src/home-shares.ts with fixtures; provider reads only a stored check + Android's connected networks (no network fetch); check written on app open, background checks, a new 15-minute worker and a Wi-Fi wake-up (registerNetworkCallback with immutable PendingIntent to a non-exported receiver); on_home=1 only for the matched Wi-Fi network handle, still up, check ≤ 30 min. TunnelWall: switch "Trust my home Wi-Fi as HomeNet sees it" (off, Android 12+); open-tunnel-core home-now.ts homeTrusted; native readHomeNow after AppLinkTarget.trustedProvider, 2 s timeout; <queries> app.netlens; auto-connect and Shields untrusted_now share the decision; any failure = untrusted; auto-connect waits up to ~10 s for HomeNet after a Wi-Fi change; with the switch on, Trusted Wi-Fi can be on without precise location (only HomeNet's home is trusted then). F15: one notification button "Disconnect" / "Stop blocking" (kill switch) -> existing ACTION_STOP (stopTunnel); TunnelNotice.kt mapping; no Connect. Tests: core 384/384, open-tunnel-core 54/54, open_tunnel_vpn 163/163, netlens 1/1, app-link-contract 140/140, typecheck clean; harness netlens-core 36 tests/1 failure (pre-existing DiagnosticProbesTest; HomeNowTest +12), open-tunnel-native 59/0/0 (HomeNowReadTest 6, TunnelNoticeTest 3; baseline 50). Pin changed: background-checks.test.ts counts 4 switches. Not compiled: HomeLinkProvider.kt, HomeWatchWork.kt, HomeWatchStore.kt, NetlensCoreModule.kt, HomeRules.kt, netlens-core manifest, HomeWatchStoreTest.kt, HomeNowLink.kt, OpenTunnelNativeModule.kt, OpenTunnelVpnService.kt, open-tunnel-native manifest, OpenTunnelNativeModule.swift. Rulings: package app.netlens; checked_at column; 30-minute staleness both sides; tied to network handle; Wi-Fi wake-up added; ~10 s wait; Shields untrusted until HomeNet answers; Trusted Wi-Fi without location when the switch is on; one button. Known risk: someone who knows the router UDN and copies the gateway address passes HomeNet's check (same trust model as the existing background checks). Phone: two Wi-Fis with location off; arriving home no auto-connect within ~10 s, café connects; either HomeNet switch off -> "HomeNet isn't answering", untrusted; HomeNet killed + Wi-Fi rejoin still checks (Autostart may block); after reboot re-armed by worker or app open; notification Disconnect / Stop blocking.
### Review B (security-engineer, opus): hometunnel 134b879e, 1550868b, 17c022da
Sound: provider (AppLinkCaller first; empty unless both switches on and home saved; no network I/O; row only on_home/since/checked_at); handle binding; switch off cancels workers, unregisters the wake-up, clears the check; PendingIntent immutable/explicit, receiver not exported; reboot re-arm via WorkManager (no new boot receiver/permission); TunnelWall fails closed, switch off unreachable new paths, mobile/VPN never trusted, kill switch untouched; F15 uses ACTION_STOP only. Manifests: HomeNet + HomeNowNetworkReceiver (not exported), no new permissions; TunnelWall + <queries> app.netlens.
Important 1: Wi-Fi wake-up armed on every HomeNet app open even with the switch off (NetlensCoreModule.kt:65, watchWifi, HomeNowWorker). Sent back.
Important 2: no-location mode can't tell a second Wi-Fi from home (same payload, repeats dropped, networkKey wifi:?:?), so it may never auto-connect. Sent back (opaque per-connection value in payload and key).
Minor 3: notification actions work on the lock screen -> setAuthenticationRequired (API 31+). Sent back.
Minor 4 (suspicion): overlapping Wi-Fi connections -> require checkedAt >= network change time. Sent back.
Fix: hometunnel 49a85940 (HomeNow.wake: Wi-Fi wake-up only with a saved home + sharing + the home_now switch; watchWifi unregisters otherwise; checked_at = start of a home check; JVM test: defaults arm nothing) and dc4025c7 (opaque in-memory `connection` id from the network handle in the payload and Wi-Fi networkKey; emitNetwork no longer drops it; HomeNet read re-runs; notification actions setAuthenticationRequired on Android 12+; homeTrusted requires checkedAt >= networkSinceMs, first network after watch start uses 0). Harness HomeNowTest 13/0/0, open-tunnel-native 60/0/0; TS open-tunnel-core 55/55, open_tunnel_vpn 164/164, core 384/384, netlens 1/1; typecheck clean.
Re-review (same reviewer): all four ADDRESSED, no new breakage; connection id stays in memory (lastNetworkKey, networkSince WeakMap), Shields still two booleans. Accepted: a few-second overlap window right at watch start; before Android 12 the notification buttons still work on the lock screen (no API). Side effects: with location on, auto-connect re-decides on each reconnect (protective); a skipped wake check reads not-home until the next (fails closed).

### Docs
57871079 and fe0ae101 (docs agent) cover:
- the AGENTS.md Wave 2 groups;
- the "What your apps share" section in `docs/app-store.md`;
- the "Wave 2 (NOT RUN)" section in `docs/handoffs/phone-checks.md`;
- one dated bullet in each app handoff.

They were checked against the code. One correction: TunnelWall reads HomeNet at 0, 3, 6 and 10 s after a Wi-Fi change.

## Final harness (JVM-only, `wave-2` after every merge and fix)

| Module | Compiled (main / test) | Tests | Failures | Before Wave 2 |
|---|---|---|---|---|
| inflow-core | 50 / 50 | 533 | 0 | 512 / 0 |
| ai-hub-core | 14 / 13 | 148 | 0 | 146 / 0 |
| deputy-agent | 16 / 14 | 122 | 0 | 115 / 0 |
| ai-hub-client | 2 / 2 | 14 | 0 | 12 / 0 |
| netlens-core | 5 / 4 | 37 | 1 | 24 / 1 |
| open-tunnel-native | 14 / 10 | 60 | 0 | 50 / 0 |
| design-media | 39 / 43 | 299 | 89 | 294 / 89 |
| audio-chunks (Nexus) | 4 / 4 | 30 | 0 | 30 / 0 |

The failures existed before Wave 2 and come from the harness, not the code:
- **netlens-core:** `DiagnosticProbesTest` makes network probes, which this container blocks.
- **design-media:** the same 89 tests fail on `wave-1` (and on main).

## Current state (2026-12-02, done)

- [x] **All 7 areas done**, plus the sweep. Nothing parked inside an area.
  - Parked for the owner: P8 (needs the backup decision) and P12 (needs the Autonomous Browsing AI decision).
  - Not in this run: tiles, launcher shortcuts and the Inflow CSV export.
- [x] **Reviewed by three security reviews and one re-review.**
  - 2 Important findings (HomeNet's wake-up armed with the switch off; TunnelWall unable to tell two Wi-Fi networks apart without location) and 9 Minor ones. All are fixed.
  - Accepted as is: a few-second overlap window when TunnelWall's network watch starts. Before Android 12, the notification buttons still work on the lock screen, because Android has no such setting there.
- [x] **Merged into `wave-2`.** From a clean export (`git archive HEAD`, then `pnpm install --frozen-lockfile --ignore-scripts`):
  - `pnpm -r test`: 3,528 pass and 1 fails. The failure is the `tools/release` schema-registry test, which runs `git ls-files` and so cannot pass without `.git`; in the worktree the release tests pass 74/74.
  - Autonomous Browsing: 514/514.
  - `pnpm typecheck`: clean.
  - The lockfile is unchanged.
- [x] **Sweep P13** (device-transfer rules for every Store app) and **docs.**
- [ ] **For the owner on return** (none of this was done here):
  1. Land Wave 1 first. `wave-2` contains it, so pushing `wave-2` alone also brings Wave 1.
  2. Run every Android gate from AGENTS.md "Verification Commands" on the Mac. Many Android-side files in both waves were never compiled.
  3. Run `pnpm run doctor`.
  4. Push, open the PR, and release in the `phone-checks.md` order. AI hub goes first: Nexus's language hint and the Store's AI hub row need the new hub.
  5. Run the Wave 1 and Wave 2 phone checks.

## Open owner decisions left by this run

- **P8 Strongroom sealed backup file** and the other backup ideas (P4 Inflow CSV, P20 Nexus export, B2): is a passphrase-sealed file you save yourself acceptable, given Android backup was turned off on purpose?
- **P12 Autonomous Browsing:** does "Groq and Gemini via AI hub" apply to it? It ships its gateway key inside the installer.
- **HomeNet trust model:** `home_now` uses the same check as the background checks (the gateway address plus the router's UPnP ID). Someone who knows your router's ID and copies the gateway address on another Wi-Fi would pass it.
- **TunnelWall:** with "Trust my home Wi-Fi as HomeNet sees it" on, Trusted Wi-Fi works without precise location, and then only HomeNet's home counts as trusted.
- **Make searchable** sends scan pages to Gemini on each tap. There is no automatic or background version. Say if you want one, behind a switch that is off by default.

