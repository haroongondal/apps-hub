# Wave 4: handoff

Wave 4 builds the remaining ideas from `docs/ideas/round-3.md` that need no new owner decision. It ran unattended on 2026-12-02 in a claude.ai cloud container, because the owner asked for the next phase.

- **Base:** the unpushed `wave-3` branch (d2814485), which already holds Waves 1-3. `origin/main` is still at 4a9fadb0.
- **Branches:** one per area, `w4/<name>`, merged into `wave-4`.
- **Nothing is pushed, released, deployed or installed.**

## Scope

| Area | Items |
|---|---|
| Deputy | B2: export and import of saved and repeating tasks (imported schedules arrive off). P14: the confirmation gate reads Urdu, Arabic and Roman Urdu button labels |
| HomeNet | B2: export and import of device names and tags (never the guest Wi-Fi password or the router ID). F28: a reverse-DNS name for a new device, shown only in the private alert |
| Halo | B2: theme and settings export and import (link switches arrive off). P22: the audio tap pauses while the screen is off. I9: briefing and waiting lines on the Notch card, only while the phone is unlocked |
| TunnelWall | B2: export and import of WireGuard nodes and settings, sealed with a passphrase (PBKDF2 + AES-GCM) |
| PDF engine | F26: a "Black out" tool that removes the text under the box on save, refuses a save when it can't cover a picture, and strips metadata |
| Autonomous Browsing | F31: scheduled read-only routines, only while the app is open, with no model calls and a notice when a run fails or needs you |
| Inflow (+ Nexus, app-link-contract) | F23: a local "Looks like a scam" chip on SMS. I13: an ADD_MEDICINE screen-first action, with "Add medicine to Inflow" on Minutes items in Nexus |
| Clipboard | F29: image clips (bytes kept, a thumbnail, pasting back through a private file provider) |
| packages/ui | P10: Urdu and Arabic shown correctly (mirroring, line height, field alignment). P29: an Undo primitive (not used in any app yet) |
| Sieve, Strongroom extension, tools | P16: Sieve backup v2 and a notice when the filter lists are old. P6: Urdu and Arabic code words in the extension. P9: a phone baseline script (never run here) |

## Rulings

- Ruling: these come from the owner's backup decision (2026-12-02).
  - Every export is started by the owner and saved through the system file picker.
  - Readable exports carry a plain warning; an export holding secrets (TunnelWall's WireGuard keys) is sealed with a passphrase.
  - An import shows what it will change and applies only on a tap.
  - An import never turns a schedule, a link switch or a VPN connection on by itself.
- Ruling: `packages/ui` is changed in this wave. Every app's next release picks it up, and all of them change in these waves anyway.
- Ruling: the same limits as Waves 1-3 apply.
  - There is no Android build: no SDK here, and Google Maven is blocked.
  - Pure Kotlin goes through the JVM harness.
  - TypeScript tests run normally.
  - The release tool's schema registry is updated whenever a database version changes.

## Not in this run

| Item | Why |
|---|---|
| I11: an "untrusted Wi-Fi" line before Pay | It touches Inflow and Deputy, which are both busy this wave |
| I12: a receipt round trip | It needs an Inflow schema change |
| F12: scanning a 2FA QR code from a picture | Owner decision (DESIGN §15.4) |
| Tiles and launcher shortcuts | They need a HyperOS phone check first |
| The Autonomous Browsing AI provider | Owner decision |

## Ledger (as of the handoff)

### ui (a8b275ee P10, 8b137dfe P29)
P10: Group divider marginLeft -> marginStart; src/script.ts (hasArabicScript, lineHeightFor, textOfChildren); Text raises line height for Arabic-script string/number children (≥ round(fontSize × 1.7), never below the token); Field textAlign/writingDirection auto, line height 28 when value has Arabic script; src/gallery.tsx manual check screen (not exported/shipped). P29: src/undo.ts createDeferredDelete (pure), src/undo-bar.tsx UndoBar (c.text background, c.bg text) + useDeferredDelete (flush on unmount; a newer delete commits the first); not adopted in apps. Tests: ui 38/38 (script 3, undo 6 new), typecheck clean, root typecheck clean; no token change. Note: a8b275ee alone references the undo files (cosmetic bisect issue). Rulings: 1.7 ratio unmeasured (ARABIC_LINE_HEIGHT_RATIO); nested Text not raised; Notice/Row/Segmented/Sheet left (symmetric or mirror under RTL). Phone (all apps pick up ui): Urdu system language screens don't mis-mirror or clip; Urdu typed in a Field aligns right; gallery Nastaliq marks not cut.
### clipboard (28f629c9) — F29 image clips (RISKY: new FileProvider)
After pause/never-save checks, image bytes read up to 25 MB + 1; >25 MB, not real PNG/JPEG/WebP (magic bytes), unreadable or undecodable -> no row, no file; accepted -> files/clips/<id> + 160 px PNG thumbnail in files/clip-thumbs/<id>.png (not served); row thumbnail via Row.leading (Clip.thumb); Copy via ClipImageProvider (non-exported FileProvider com.haroon.clipboard.clipimages, grantUriPermissions, serves only files-path clips/); bytes deleted on remove (after Undo), clearAll, prune expiry; prune sweeps orphans; images never in pinned share; own provider URIs never re-captured; no schema change (thumb by file presence; older image rows say "saved before Clipboard kept pictures"). Tests: clipboard 48/48 (manifest pins: provider not exported, grants, only clips/, other provider keeps AUTOPILOT), typecheck clean; harness 69/0/0 (ImageClipTest 8); links.test.ts pin changed to allow grantUriPermissions only on the image provider (exactly one). Not compiled: ClipStore.kt, ClipboardCoreModule.kt, ClipImageProvider.kt, manifest, clip_image_paths.xml (androidx FileProvider assumed via expo-modules-core). Phone: screenshot thumbnail; paste image in chat; >25 MB no row; delete removes files; pause/never-save; no duplicate on copy back; Nexus gets no images.
### deputy (79918211 P14, e4e02c48 B2) — RISKY (confirmation gate; import of tasks)
P14: VerbMatcher splits on \P{L}+, Locale.ROOT lowercase, folds Arabic/Urdu variants (ي/ى→ی, ك→ک, أ/إ/آ→ا, ة/ہ→ه), drops diacritics; Urdu, Arabic and Roman Urdu verbs for send/pay/delete/post/buy/confirm/transfer; multi-word verbs as phrases; English first; "حول" left out. B2: core/TaskExport.kt (deputy-tasks v1, 1 MB cap; saved tasks name/task/apps; repeating name/task/hour/minute/days/enabled; no ids, key or run data); newer/malformed/wrong format/empty refused plainly; bad entries dropped; plan() skips duplicates by trimmed text and forces repeating off; module exportTasks (ACTION_CREATE_DOCUMENT), pickTaskImport (ACTION_OPEN_DOCUMENT), commitTaskImport, cancelTaskImport; Schedules.addImported adds off and drops what ScheduledRun.paymentRefusal refuses; Settings "Back up your tasks" with the warning before Export and "Add <summary>?" after pick. Tests: harness 136/0/0 (17 main, 15 test; VerbMatcherTest +5, TaskExportTest 9); TS 28/28; tsc clean. Not compiled: DeputyAgentModule.kt, OwnerStore.kt, Schedules.kt; TS screens typechecked. Rulings: no apps on repeating tasks; pending picker promise (codes 7302/7303); TaskExport takes plain entries; payment-like repeating tasks skipped silently; confirm before picker. Phone: export JSON has no key/history; import on clean phone, Cancel/Add, repeating off; second import "Nothing new"; corrupt/>1 MB/v2 refused; gate stops on إرسال, ادا کریں, bhejo.


## Current state (2026-12-02, stopped at 85% context, by the owner's handoff rule)

**Merged into `wave-4`:** ui (a8b275ee, 8b137dfe), clipboard (28f629c9), deputy (79918211, e4e02c48) and homenet (73d32fa2 export and import of device names; f2a3f375 a PTR name in the private new-device alert; core 420/420; harness DeviceNameLookupTest 2/0/0; not compiled: NetlensCoreModule.kt, DeviceFile.kt, HomeWatchWork.kt, HomeRules.kt, HomeRulesTest.kt; risk to note: some routers forward PTR queries for private addresses upstream). homenet still needs its security review. Also merged: tunnelwall (692d031b `core/SealedExport.kt`: PBKDF2-HMAC-SHA256 600k, AES-256-GCM, header as AAD, 1 MiB cap; add6e380 SAF native functions; c01cbe5f settings file build/parse/plan/apply and its UI. Tests: open_tunnel_vpn 214/214, open-tunnel-core 66/66, harness 72/0/0 with SealedExportTest 12. Not compiled: OpenTunnelNativeModule.kt and .swift. Finding: TunnelWall has NO saved WireGuard nodes, so the sealed file holds settings only; Wi-Fi names and BSSIDs are never exported; import never turns Trusted Wi-Fi, Shields or the firewall on, and the kill switch changes only on an explicit Yes). It needs its security review. Also merged: halo (be27e49f settings and themes file (core/SettingsFile.kt; link switches never imported on); a06e0955 the audio tap rests while the screen is off or the always-on screen shows (core/TapPower.kt); d66ef84c the Notch card row, built by LinkSurfaces.notchCard, empty while locked, checked at every bind and draw, never private lines). Tests: halo 144/144, halo-engine harness 223/0/0, notch-island 130/0/0. Not compiled: HaloEngineModule.kt, ThemeFiles.kt, Backgrounds.kt, AudioTap.kt, HaloService.kt, RuleInputs.kt, Links.kt, LinkRow.kt, IslandCard.kt, NotchMedia.kt, NotchEvents.kt, NotchAccessibilityService.kt. It needs its security review (Notch row on the lock screen). Also merged: browsing (2cfa1ad2 schedule maths and the read-only gate; 510536f6 unattended runs (repair budget 0, NeedsYouError, abandon on a hold); fa44a688 schedules table; 89ec81c0 Scheduler, IPC, panel, notifications, AI_CONTEXT). vitest 619/619, tsc clean, db.verify passes under Node. Navigate to the routine's own sites passes the gate; a time missed by more than 2 minutes is skipped; holds give up after 10 minutes. Electron not run. It needs its security review. Also merged: inflow (878d61aa the likely-scam chip in core/ScamCheck.kt: ordinary phone numbers only, never short codes or named senders; 5dd905e4 ADD_MEDICINE declared in app-link-contract with 16 fixture cases; 271dc938 Inflow AddMedicineActivity (AppLinkActivityCaller, then the fingerprint, then the screen, saving on Add only); 83c65cdb the Nexus parser and the "Add medicine to Inflow" button) plus the lead's Store links-map row for ADD_MEDICINE. Tests: Inflow harness 584/0/0, nexus-links LinksTest 11/0/0, inflow 169, app-link-contract 158, pdf-editor-mobile 283, store 40 after the row. Not compiled: SqlItemStore.kt, AddMedicineActivity.kt, the manifest. It needs its security review (a new exported activity). Also merged: pdfengine (82b9c1f2 fixes a bug that was already on the base: editing a TJ line lost the rest of the page on Save, reproduced in Chromium; 6f2a6c4a Black out in redact.js: removes glyphs under the box, drops ActualText/Alt/E and overlapping annotations, strips Info, XMP, thumbnails, PieceInfo and unreachable objects, refuses a save when a picture or form-XObject text is under a box, and reads the saved file back). Engine 17/17, mobile 276; checked in Chromium on upright and rotated pages, a raw byte scan finds nothing. It needs its security review.

**Review of clipboard 28f629c9 and deputy 79918211 / e4e02c48: all findings below are FIXED and merged (clipboard 8aa5ce1c, harness 71/0/0, clipboard TS 48, tsc clean; deputy 1dbf14a8, harness 137/0/0, deputy TS 28, tsc clean; not compiled: ClipStore.kt, DeputyAgentModule.kt):**
- **IMPORTANT, clipboard:** `ClipStore.kt:97,106` reads up to 25 MB of image bytes from another app's provider on the main thread. The service calls it through `CaptureService.kt:102-103`, and the app-open path through `ClipboardCoreModule.kt:63`. A hostile app's never-closing pipe freezes Clipboard (ANR) and stops capture.
  - Fix: read on a background executor with a total limit of about 5 s, close the stream on timeout, and keep the policy checks before the read.
- **Minor, clipboard:** `ClipStore.kt:94` has no scheme check. Require `content://`, and refuse Clipboard's own authorities, as Nexus `ShareRules.sourceAllowed` does.
- **Minor, clipboard:** `ClipStore.kt:105-117` checks the type only after reading the whole file. Check the first 16 bytes first, then stream to a temporary file in `files/clips/` (peak memory is about 3x the file size today).
- **Minor, deputy:** `VerbMatcher.kt:40,44`, splitting on `\P{L}+`, no longer matches English verbs written right next to a non-ASCII letter ("Confirmé", "Sendبھیجیں").
  - Fix: also match the old `[^a-z]+` split, and pin both with tests.
- **Minor, deputy:** the import preview shows counts only. Show each name and task text before Add. The `Schedules.kt:70` comment claims payment-like tasks are left out, but that only holds once `PAYMENTS_ALLOWED` is false; fix the comment.
- **Sound:** the provider (not exported, only `clips/`), the policy checks before reads, file deletion, the pinned share (text only), and Deputy's export contents and import guards. Also merged: macext (b7218197 Sieve backup v2 and old-lists notice, sieve-core 423/423, sieve 221/221; f8d0c262 extension Urdu/Arabic code words kept in step with the phone by a test, 168/168; 636782c5 tools/phone-baseline (no package.json, so `node --test tools/phone-baseline/parse.test.ts` 11/11), never run on a device). Sieve build not run (needs network for lists).

**Review batch 2 (browsing, homenet, macext), 2026-12-02: all FIXED and merged (browsing 27be6a15, vitest 622/622; homenet 17d65e75, core 424/424, not compiled: NameProbes.kt; macext 34c0e046, extension 168/168). Owner decision left: the export's network id is now salted per file but still guessable for private gateway addresses; drop it if that matters. AGENTS.md PTR wording is still for the docs pass:**
- **IMPORTANT, browsing:** `scheduler.ts:91` checks the routine at fire time, but `runScheduled` (`ipc.ts:545`) reloads it when the queued run starts and does not check it again. A routine edited (or a system routine reloaded by `system.watch`, `db/system-routines.ts:91`) while queued runs unattended with click/type steps. Fix: call `scheduleBlockers` in `runScheduled` and refuse; add a vitest.
- **Minor, homenet:** `DeviceNameLookup.kt:14` and `new-devices.ts` refuse only a bare address; refuse any four groups of 1-3 digits (`ip-192-168-1-5`), add to `ptr-cases.json`. `NameProbes.kt:35` falls back to the default route (maybe a VPN) when the Wi-Fi bind fails; skip instead. `device-backup.ts:19` network ID is an unsalted FNV-1a of gateway/prefix (reversible); drop or salt it. Docs: AGENTS.md must describe the PTR lookup to the router (and that the router may forward it upstream).
- **Minor, macext:** `otp-words.ts:6` `OTP_NOT` needs البريدي, البطاقة, الأمان.
- **Clean:** 510536f6, fa44a688, 89ec81c0 (apart from the above), 73d32fa2 import rules, b7218197, 636782c5.

**Review batch 1 (tunnelwall, inflow, halo, pdfengine), 2026-12-02. Fixes were sent to the owning agents; if `w4/pdfengine` and `w4/halo` have no new commit after 6f2a6c4a / d66ef84c, do these:**
- **IMPORTANT, pdfengine:** `redact.js:240` removes a dropped annotation only from `/Annots`; `scrub()` keeps it when a kept Popup (`/Parent`) or reply (`/IRT`) points to it. Drop those chains and the dropped ones' `/Popup` before scrub.
- **IMPORTANT, pdfengine:** `formContents` (`redact.js:161`) passes a form of outlined text with `/ActualText`, `/Alt` or `/E` marked content. Refuse it.
- **Suspected, pdfengine:** Type3 fonts and pattern fills under a box are not handled (refuse); the glyph box (-0.25 to 0.9 em) misses a box over only the tops of tall letters (widen).
- **Minor, halo:** `LinkRow.kt:54` checks the lock only on redraw; power-menu Lockdown keeps the screen on with no broadcast, so an open Notch card can show lines over the lock screen up to 60 s. Poll the keyguard every 500 ms while the row is shown.
- **Clean:** 692d031b, add6e380, c01cbe5f, 878d61aa, 5dd905e4, 271dc938, 83c65cdb, be27e49f, a06e0955, 82b9c1f2.

**Every area has finished and is merged into `wave-4`.**

**Exact next steps:**
1. Done: Clipboard and Deputy review fixes merged (merge commits 5829ac7e, 77cb2255).
2. Security reviews (batch 1 and batch 2 were started on 2026-12-02 in the old session; if their findings are not recorded below, run them again) (read-only, opus):
   - **Batch 1:** tunnelwall (sealed export crypto), inflow (ADD_MEDICINE exported action, scam rules), halo (Notch card while unlocked), pdfengine (redaction completeness: re-check in Chromium).
   - **Batch 2:** browsing (scheduler gating), homenet (PTR lookup, export).
   - Fix the findings in each owning worktree, then merge.
3. JVM harness: run `/home/user/jvmcheck/run.sh <module>/android` on every changed module. Expect the known baseline failures: strongroom 53, netlens 1, design-media 89.
4. In the `wave-4` worktree, not an export, so the schema-registry test can see `.git`: `pnpm -r --no-bail test` and `pnpm typecheck`. Then `node --test tools/release/src/__tests__/*.test.ts`. Update `tools/release/src/schemas.ts` if any database version changed.
5. A docs-keeper pass covering AGENTS.md, `phone-checks.md` "Wave 4 (NOT RUN)" and the app handoffs. Then fill in this ledger, commit, and bundle `origin/main..wave-4`.

**If this container is gone:** the bundle `apps-hub-waves.bundle` sent to the owner on 2026-12-02 holds `wave-1` through `wave-4`, `ideas/round-3` and every `w4/*` branch at their tips at the time of the handoff. Areas still running then are missing from it and must be rebuilt from the Scope table above.
