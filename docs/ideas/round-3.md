# Ideas round 3: what is worth building next

Date: 2026-11-25. Source: `origin/main` at 8631d144. A read-only research job; nothing was built. The evidence behind every claim is in the reading ledger, [`docs/ideas/round-3-ledger.md`](round-3-ledger.md), with the files each reader opened.

**How the scores work.** Each idea is scored 1 to 5 on **V**alue (how often, how much it saves), **R**euse (how much already exists) and ris**K** (5 is safest). Effort is **E**: S = 1, S–M = 1.5, M = 2, M–L = 3, L = 4. **Score = V × R ÷ E.** The score is for the smallest slice that ships, so a large full version can still score well when its first slice is small. Risk is shown but not in the score, so you can weigh it yourself.

**The owner's taste, as these ideas assume it.**
1. Privacy first, zero telemetry; every new data flow is opt-in, off by default and fails closed; nothing personal on the lock screen.
2. Plain words on screens; private Store only; one signing key; the owner decides every release.
3. Android first, on a Redmi Note 14 Pro 4G running HyperOS, which kills background work.
4. AI only through Groq and Gemini via AI hub; Strongroom never reaches AI.
5. Deputy's confirmation gate in front of anything that sends, pays, deletes or posts; nothing starts without the owner's tap.

The memory index and `~/.claude/CLAUDE.md` were not available in this environment, so these five lines come from the brief, CLAUDE.md, AGENTS.md and the last 150 commits.

---

## Update 2026-12-02 (re-read of origin/main 4a9fadb0)

Twenty commits landed after this report's base. What they change:
- **Answered: open question 4.** Strongroom pass expiry and Wi-Fi passes are now built (#122).
- **Answered: open question 2.** Offline Arabic and Urdu OCR is merged (#123), but it feeds only Scan text and nothing writes `scan_pages.ocr_text`, so F13 (scans searchable) is still needed.
- **Mostly done: P27.** Nexus now reads the text of shared PDFs with a hidden reader (#132). What's left: the set of PDFs already tried lives in memory, so a timeout repeats on every launch (Wave 1 N2).
- **New in Nexus: "what do you know about me"** (#128, #130). One profile question can send about 52,000 characters with no cap, and it re-embeds 7 probe sentences every time; the phone run timed out at that step. This adds Wave 1 item N1.
- **Built:** AI hub apiVersion 3 (#115) and Deputy hub-first (#116). The Strongroom extension now asks for a fingerprint before every fill (#129, #131), so finding 3.1.4's dead fingerprint code is now used.
- **Phone checks:** the first results are in `docs/handoffs/phone-checks.md`. Installs go only through the Store, so no debug build reaches the phone.
- **Unchanged:** every other Wave 1 item is still needed; see `docs/ideas/wave-1-prompt.md`.

## 1. Summary: the top 10

All ten passed the skeptic review (section 9), most after fixes.

| # | Idea | Apps | Effort | Score (V·R/E, risk) | Why now |
|---|---|---|---|---|---|
| 1 | **P1** Medicine reminders come back after a reboot even if the listener does not | Inflow | S | 20 (4·5/1, risk 5) | Today only the notification listener re-arms them (`InflowListener.kt:28`); on HyperOS a reboot without Autostart means silent missed doses. A one-line call in the boot receiver that already exists. |
| 2 | **I1** A bill asks "Looks paid?" when a matching payment arrives, and Deputy marks it started | Inflow, Deputy | S | 20 (4·5/1, risk 3) | Paid bills keep showing in the briefing and digest until the due date + 3 days; Deputy throws away the `ref` Inflow already sends. |
| 3 | **F1** Share or copy minutes, transcripts and Ask answers as text | Nexus | S | 20 (4·5/1, risk 5) | Every share in Nexus today is a PDF; minutes text cannot even be selected. |
| 4 | **F2** "Update all" in the Store | Store | S | 16 (4·4/1, risk 4) | A `packages/ui` change releases all 11 apps, and on Xiaomi each needs its own tap. |
| 5 | **I2** Dated to-dos in Inflow's own digest; a count in Halo | Inflow, Halo | S | 15 (3·5/1, risk 5) | Dated to-dos (AI, notes, warranty "Remind me") never notify. |
| 6 | **I3** "Add to Inflow" on any text clip | Clipboard, Inflow | S | 15 (3·5/1, risk 5) | Only IBANs get it today; no new outflow (to-dos never reach AI or a share). |
| 7 | **I4** AI hub serves its health row | AI hub, Store | S | 15 (3·5/1, risk 4) | The contract and the Store already list it; the Store always shows "Not reported". |
| 8 | **P2** Say "enabled but stopped" on the Notch screen and in Deputy | Halo, Deputy | S | 15 (3·5/1, risk 5) | Notch shows one notice for "off" and "killed"; Deputy reads Settings only. Clipboard already does this right. |
| 9 | **P3** Ship arm64 only in the last 7 apps | 7 apps | S | 15 (3·5/1, risk 4) | Strongroom halved (73.6 → 36.6 MB); updates are paid for in mobile data. |
| 10 | **P6** Fold Urdu and Arabic digits before the OTP check (and in Strongroom's code fill) | Inflow, Strongroom | S | 12 (3·4/1, risk 4) | The OTP check is the only guard before AI and the Nexus shares, and it reads ASCII digits only. Low real-world odds, cheap fix, closes a privacy rule gap. |

Close behind: P4 Inflow money export (15, not skeptic-checked), P5 Inflow Ask finds names and words (15, not checked), P8 Strongroom sealed backup file (13.3), P7 HomeNet "last check ran" (12).

---

## 2. App state

"Built" here means in code on main. Many features are **not phone-checked** (section 3.2).

| App | What it does today (verified in code) | Links in / out | Biggest gap |
|---|---|---|---|
| **AI hub** | Groq and Gemini keys (several per service, sealed), model per job, per-app on/off, AIDL service behind `AI_HUB`, Recent requests (200, with failures). Still apiVersion 2. | Serves Inflow, Nexus, Design Editor (bound service). No provider. | No health row (dead Store reader); key hand-over is invisible (the refused set lives one call); embed and transcribe count 0 tokens. |
| **Autonomous Browsing** (Mac) | Routines, goal loop, 4-layer healing, run queue, resume, dry run, export with redaction. | None to the phone. | Calls an Anthropic model via Vercel AI Gateway, and the gateway key ships inside every installer (`.env` in `extraResources`). No scheduler. |
| **Clipboard** | Accessibility capture, history (7 days to 1 year), pin, codes hidden, bubble with 50 newest, swipe-delete with Undo, smart actions. | Out: `pinned` to Nexus (switch), `health`; Add to Inflow (IBAN only). | No search: the screen shows 200 rows, so clips older than that are stored but unreachable. Image clips are half-built. |
| **Deputy** | Accessibility agent, 19 tools, per-step gate with authenticated Approve, repeating tasks, share target, route memory. Own Groq/Gemini key. | In: PROPOSE_TASK, RunSuggestion. Out: `waiting`, `runs` (Nexus), `health`; reads Inflow. | Gate matching is English-only (`VerbMatcher`); `ref` ignored; no tile or shortcut; survival proven for 57 minutes only. |
| **Design Editor (Mac)** | Fabric canvas, pages, 4 templates, brand kit (incl. colours from an image), PNG/JPG/SVG/PDF, FFmpeg media tools. | None. | Brand kit lives in WebView storage, not in the design file; Latin fonts only. |
| **Design Editor (phone)** | Same canvas, photo search (CLIP), Clean up, quick edits (cut-out, upscale, palette, enhance), reels, Make a video 1–3, Design with AI via hub, share intake. | Out: PROPOSE_TASK, photos to Nexus; `health`. | English-only photo search; no Share after Save; designs list capped at 50 with no previews. |
| **Halo (+ Notch)** | Edge lights from audio, notification flash, always-on screen (15 faces), Notch pill, six link switches, CHANGED receiver, waiting bubble. | Reads Inflow, Deputy, HomeNet, TunnelWall shares; `health`. | Briefing lines never shown on the always-on screen (by design); Notch can't tell "off" from "killed"; stage 5 (tiles, theme export) unbuilt; no battery number. |
| **HomeNet** | LAN scan, names, Router tab, Checks, Home tab, Wake PC, background who's-home and new-device alerts. | Out: `who_is_home`, `new_devices`, `health`, CHANGED, PROPOSE_TASK (router). | No history of anything (scans, checks, public IP); can't show when the background check last ran. |
| **Inflow** | Notification/SMS/Gmail archive (SQLCipher), ledger (Alfalah, UBL parsed; others via AI), Autopilot suggestions, Ask AI, reports, digest, briefing, Vitals, receipts by OCR. | Out: 7 shares; CHANGED; PROPOSE_TASK, RunSuggestion. In: ADD_TODO. Reads 4 shares. | Background jobs die with the process (no alarm or WorkManager); no export or backup (a reinstall already wiped the archive once). |
| **Nexus** | Library (FTS, folders, tags), notes, voice, meetings, Minutes, Ask my life, receipts, CVs, place reminders, share target. Hub-only AI. | In: Inflow, Clipboard, Deputy shares. Out: `today`, `health`; ADD_TODO, PROPOSE_TASK. | Scans have no text (never searchable or askable); added PDFs have no text until opened; no way to share minutes as text. |
| **PDF editor (Mac)** | 13-line Electron shell over the shared engine. | None. | Urdu/Arabic text makes Save fail; White-out leaves the text underneath. |
| **Sieve** (Mac) | MV3 blocker, YouTube tools, download take-over, DevTools panel. | None. | Lists refresh only at build time with no "old lists" notice; backup leaves out Downloads settings. |
| **Store** | Install, update, verify cert and hash, update check, Setup and health screen. | Reads every `health` row. | One tap per app per update; no size or mobile-data warning; failed downloads restart from zero. |
| **Strongroom** | Vault (logins+TOTP, cards, notes, passes), Autofill service, SMS code fill, NFC pass, sync, Password check, CSV export, expiry share. | Out: `expiry`, `health`. Walls hold (AI hub, Deputy, Clipboard all refuse it). | The only file out is plaintext CSV (without passes); no fills before first unlock after a reboot. |
| **Strongroom extension** (Mac) | Logins and TOTP fill/save, sync, email sign-in. | Vault server. | No cards/notes/passes, generator or password check; lock-free login token ruling due for review. |
| **TunnelWall** | VPN Gate + WireGuard, auto-connect, kill switch, Trusted Wi-Fi, Shields, per-app firewall, split tunnel. | Out: `shield`, `health`, CHANGED. | VPN notification has no actions while the kill switch blocks; all reconnect logic needs the JS process alive. |

### Link matrix

Row = the app that reads or starts; column = the other app. S share read, A screen-first action, B data-free CHANGED ping, K AI hub service, F share sheet, L launch only, V vault server. Blank = no link.

| from \ to | AI hub | Clipboard | Deputy | Design | Halo | HomeNet | Inflow | Nexus | Store | Strongroom | TunnelWall | Mac |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **AI hub** | | | | | | | | | | | | |
| **Clipboard** | | | | | | | A (IBAN) | | | | | |
| **Deputy** | | | | | | | S + state | | | | | |
| **Design** | K | | A | | | | | F | L | | | |
| **Halo** | | | S; L | | | S ×2 | S ×2; L | | | | S ×2 | |
| **HomeNet** | | | A | | B | | | | | | | |
| **Inflow** | K | | A ×2 | | B | S | | S | L | S | | |
| **Nexus** | K | S | S; A | | | | S ×3; A | | L | | | |
| **Store** | – | S | S | S | S | S | S | S | | S | S | |
| **Strongroom** | | | | | | | | | | | | V |
| **TunnelWall** | | | | | B | | | | | | | |
| **Mac** | | | | | | | | | | V | | |

Each share's owner switch is in the ledger's contract table. Empty cells with value, and the idea that fills each:

| Empty cell | Fills it |
|---|---|
| Deputy → Inflow: the bill's `ref` is never read | I1 |
| Deputy → Halo: no ping when a gate waits | I6 |
| Clipboard → Inflow: only IBANs | I3 |
| AI hub → Store: no health row | I4 |
| HomeNet → TunnelWall: "home" is defined twice, once with location | I7 |
| Store ↔ all: 11 two-sided switches in 7 apps, no single view | I8 |
| Design Editor → Nexus: receipts and papers sit in the gallery | I5 |
| Nexus → Inflow: document expiry, receipt link, medicine from Minutes | I10, I12, I13 |
| Inflow → Design Editor: `designeditor://card` | Autopilot stage 3, already planned |
| Mac apps ↔ phone | No channel without the Bridge (decided against), see section 6 |

---

## 3. Findings (cheap to fix, worth doing before anything new)

### 3.1 Security and privacy (owner attention)

1. **Autonomous Browsing ships its AI key inside every installer and uses an Anthropic model.** `apps/autonomous-browsing/src/main/index.ts:136` reads `process.resourcesPath/.env`, and `electron-builder.yml:14-17` copies `.env` into the app; `docs/SIGNING.md` lists it as an open issue. The model is `anthropic/claude-sonnet-5` via Vercel AI Gateway (`src/main/automation/claude-client.ts`), outside "Groq and Gemini via AI hub". AI_CONTEXT §2 claims packaged builds read the real environment only, which is false. The app's identity is `com.cd.*`, so the rule may not apply: this is open question 1.
2. **Nexus holds background location, and the docs don't say so.** `modules/place-reminders` declares `ACCESS_BACKGROUND_LOCATION` and a boot receiver (proximity alerts, #65). Neither the AGENTS.md Nexus paragraph nor the in-app privacy copy mentions it.
3. **Deputy's `RunSuggestionActivity` still has no caller check or extras validation.** It is the one grandfathered headless action; `ecosystem.md:142` and the contract README both list the hardening as open.
4. **Strongroom extension:** the 2026-11-10 rulings that keep the full login token lock-free say "accepted because no real vault"; the real vault is now synced, so by their own wording they are due for review (`docs/strongroom/DESIGN.md` §4). The fingerprint path (`DeviceVault.protect/unprotect`) is dead code.
5. **A debug "synctest" Strongroom build** holding the real account's data, with screenshots allowed, may still be installed beside the Store app (`docs/handoffs/strongroom-otp.md`). Uninstall it if so.
6. **Email recovery and email sign-in are unproven live:** no doc confirms the Cloudflare mail destination and sender were verified.
7. **Nine Android apps have no `dataExtractionRules`** (only Inflow and Strongroom do). Low practical risk for sideloaded apps (see P13), but Nexus keeps plaintext copies of Inflow messages.
8. Nexus keeps the `INTERNET` permission, but there is no `fetch(` anywhere in its `src/` or `app/` folders (AI goes through the hub). Check WebView and Metro before removing it.

### 3.2 "Built" is not "phone-checked"

These appear as built in AGENTS.md, but their own handoffs say the phone checks never ran:
- Autopilot stage 1: 13 checks (`docs/handoffs/autopilot.md`).
- Inflow: P2 (line 366) and E2 (line 418).
- Deputy: repeating tasks, the share target and PROPOSE_TASK.
- Clipboard: smart actions, pin, expiry and links. The published 0.2.2 predates them.
- Halo: the 1-hour "Never stop" battery run.
- Make a video: stage 3.
- HyperOS: the kill-switch blackhole and Always-on after reboot in TunnelWall.
- Halo Notch: call buttons ("UNVERIFIED on a device").

### 3.3 The brief's own lists are partly wrong

- **"Brand kit from an image" is not in flight. It is merged** (4fc78b36, `paletteOf` in `packages/design-editor-engine/image-maths.js`).
- **"Strongroom pass expiry + Wi-Fi entry" has no code at all.** `ExpiryIndex.kt` says "Passes have no expiry date"; `Entry.kt` has no Wi-Fi type; `ecosystem.md:95,273` calls both owner-decision gaps. If a prompt for them exists, nothing has landed.
- **Autopilot stage 2 is mostly built.** Built: the edge waiting pulse (`Links.kt`), the always-on Waiting row (`LinkSurfaces.aod`), the daily digest (Inflow `Digest.kt`, `DigestAlarm.kt`) and the bubble (`WaitingBubble.kt`). Not built: the bubble's Run/Skip list and the "Starting…" screen.
- **Quick edits and gallery clean-up are built** in Design Editor mobile (cut-out, upscale, palette, auto-enhance; `core/Cleanup.kt`, `core/VisionModels.kt`). AGENTS.md doesn't mention them.
- **Scan Phase 4 OCR was never built.** AGENTS.md's text-ocr entry implies it exists ("the Scan branch's Phase 4 OCR in pdf-scan is separate and unchanged"). `scan_pages.ocr_text` is never written outside a test.

### 3.4 Stale docs (each points the next session the wrong way)

| Doc | Says | Code says |
|---|---|---|
| `docs/handoffs/edge-visualizer.md` | Halo 0.5.0, next: phone-check 0.5.0 | 0.7.1; 0.6.0–0.7.1 have no handoff |
| `docs/handoffs/notch.md` | separate `apps/notch`, call actions -1 | merged into Halo; keyword matching in `Calls.kt` |
| `docs/handoffs/autopilot.md` | stage 1 unpushed, Halo has no hooks | merged (#52), receiver/provider/bubble present |
| `docs/handoffs/inflow.md` Current state | not pushed; text-ocr not in main | both on main (#110) |
| `docs/handoffs/strongroom.md` Current state | 2026-11-01, 0.2.2, release has no INTERNET | 0.3.0; release keeps INTERNET |
| `docs/handoffs/strongroom-passes.md`, `email-login.md`, `strongroom-sync.md` | not merged / to do | on main |
| `docs/handoffs/homenet-toolbox.md`, `network-toolkit.md` | background checks and firewall not merged | on main |
| `docs/handoffs/sieve.md` | integration not merged; points at `sieve-run-2-close.md` | on main; that file doesn't exist |
| `docs/handoffs/design-editor-media.md`, `photo-search.md` resume prompts | PR #24 open; e8d57be unmerged | merged |
| `docs/handoffs/ai-hub.md`, `packages/ai-hub-client/README.md` | "no app uses it yet"; own-key fallback | three apps use it; hub-only |
| `docs/handoffs/nexus.md` | "One OpenAI-compatible adapter over fetch"; no Current state heading | hub-only |
| `docs/app-store.md` | updates install without a prompt on 12+; four apps; 7-package checklist | Xiaomi forces a tap; 11 apps; checklist misses 4 |
| `packages/app-link-contract/README.md:16` | only Inflow and Deputy declare AUTOPILOT | ten apps do |
| AGENTS.md (Sieve) | "sold through the Chrome Web Store" | spec and handoff: private, never published |
| `apps/deputy/CLAUDE.md` | don't register deputy in `tools/release/src/apps.ts` | `apps.ts:34` registers it |
| AGENTS.md (AI hub) | apps keep their own key as a fallback | Inflow, Nexus, Design Editor are hub-only |
| Autopilot design | waiting for approval; only Inflow and Deputy declare AUTOPILOT | built; 11 apps declare it |
| `opentunnel-country-and-connect.md` | refresh on every open; boot receiver kept | refresh when the cache is ≥1 h old; no boot receiver |
| `pdf-editor-engine/README.md` | encrypted PDFs may not save | there is no password path at all |
| Strongroom `VaultScreen` empty state | "search for a site or username" | `filterRows` matches name and username only |

### 3.5 Dead code and half-built pieces

- `ai-hub` in `HEALTH_AUTHORITIES` with no provider (I4).
- PROPOSE_TASK `ref` is validated but never used (I1).
- Nexus `today` has no `defineShare`, TS declaration or fixture.
- `notch` is still in `ANDROID_PACKAGES` (`packages/store-manifest/src/index.ts:20`).
- Inflow `BriefingReaders.kt:29` says "Nexus has not built this share yet". It has.
- `designeditor://` is registered, but nothing handles it.
- Nexus Library kind 'article' (Reader is unbuilt); CONTRADICTS and SIMILAR_TO edges are stored but never shown.
- Clipboard image rows tap through to "This clip has no text to copy back yet"; DESIGN §2/§4 promise search, image bytes and sealed codes, none of them built.
- AI hub: AIDL `status()` is never called; embed and transcribe record 0 tokens.
- Halo stage 5 and Heavy edits: designed, not built.
- HomeNet's DNS check probably measures the resolver cache on attempts 2–3 (`DiagnosticProbes.kt:55`; phone check needed).

**Suggested hygiene pass (one session, docs plus tiny code):**
- Fix the table in 3.4.
- Add `defineShare` for `today`.
- Remove `notch` from `ANDROID_PACKAGES`.
- Fix `BriefingReaders.kt:29`.
- Document place reminders.
- Harden `RunSuggestionActivity`.
- Add a test that every `ANDROID_PACKAGES` id appears in the app-store.md checklist.

---

## 4. Ideas by category

Every record uses the same fields. "Exists" names what to reuse. "Not a duplicate" names the check run against section 3 of the brief and the code.

### 4.1 Integrations

#### I1. A bill asks "Looks paid?" when the payment arrives; Deputy marks it started
- **Pitch:** stop showing a bill you already paid, and let Inflow know what Deputy did with it.
- **Job:** every bill; a few times a month. The briefing and digest nag about paid bills until the due date plus 3 days.
- **Touches:** Inflow (`core/MoneySuggestions.kt`, `core/SuggestionRules.kt`, `SqlSuggestionStore`), Deputy (`core/Proposal.kt`, `RunSuggestionActivity.kt` pattern).
- **Exists:** `MoneySuggestions.onNew` is the hook; `AutopilotProvider.update` already accepts "started"; Deputy already writes it for replies; `ProposeTaskExtras.forBill` sends `ref`.
- **New:** slice: when money out matches a waiting bill (amount, 7-day window), the suggestion shows "Looks paid? Done / Not yet". Full: payee match; Deputy writes "started" for the `ref` on the owner's Start tap.
- **Effort:** S (slice), M (full). Unknown: the bill amount is "the largest number in the text" (marked shortcut), so matches can be wrong.
- **Risks:** never close silently (skeptic fix), because a wrongly closed bill hides an unpaid one. No new data flow; the write-back uses the existing state path.
- **Prove:** SuggestionStore-style unit tests with near-miss amounts; phone: pay a bill and watch the prompt.
- **Depends:** nothing. **Not a duplicate:** only `closeReplies` exists; grep for paid/settle found nothing.
- **Kill:** the matcher is wrong on more than 1 in 5 real bills.
- **Score:** V4 R5 E1 → **20**, risk 3.

#### I2. Dated to-dos in Inflow's digest, a count in Halo
- **Pitch:** a to-do with a date shows in the morning summary, and Halo says "2 to-dos due today".
- **Job:** daily.
- **Touches:** Inflow (`core/Digest.kt`, `android/BriefingSource.kt`, `core/Briefing.kt`).
- **Exists:** `todos.due_at`; Home's "Coming up" already lists dated to-dos (`SqlItemStore.kt:415-422`); `Digest.evening`; the briefing's code-built line style.
- **New:** slice: a due and overdue line in Inflow's private digest, plus a count-only briefing line for Halo. Full: one alarm for the next due to-do, re-armed by `DigestBootReceiver`, with a Done action.
- **Effort:** S. Unknown: Doze lateness.
- **Risks:** the briefing must stay code-built with no free text (skeptic fix), so Halo gets a count, never a title. The lock screen shows a count, as the digest already does.
- **Prove:** tests next to `DigestTest`; phone: a to-do due in 2 minutes, then reboot.
- **Correction:** the Clipboard IBAN and Minutes to-dos carry no due date. Dated to-dos come from the AI, the owner, Nexus notes and the warranty "Remind me".
- **Not a duplicate:** `Digest` and `due()` read suggestions only. **Kill:** the owner rarely dates to-dos.
- **Score:** V3 R5 E1 → **15**, risk 5.

#### I3. "Add to Inflow" on any text clip
- **Pitch:** copy an address, a number or a name, and one tap makes it a to-do.
- **Job:** weekly.
- **Touches:** Clipboard only (`src/smart.ts`, `src/inflow.ts`).
- **Exists:** `addToInflow`, `InflowTodo.SPEC` (title ≤200, note ≤500), `AppLinkTarget.trustedActivity`; Inflow's ADD_TODO screen asks first.
- **New:** a row menu entry for every text clip, with title = the first 200 characters and note "From Clipboard"; no `dueAt`.
- **Effort:** S. **Risks:** none new. Inflow to-dos never reach AI or any share (the only to-do queries are in `SqlItemStore`). Keep the exclusions (passwords, codes, sensitive clips).
- **Prove:** extend `inflow.test.ts` and `ClipLinksTest`; phone: add a clip, then cancel it in Inflow.
- **Not a duplicate:** only IBANs today (`ibanTodo`). **Kill:** clutter in the row menu.
- **Score:** V3 R5 E1 → **15**, risk 5.

#### I4. AI hub serves its health row
- **Pitch:** the Store's Setup and health screen stops saying "Not reported" for the hub.
- **Touches:** AI hub module manifest (AUTOPILOT permission, provider), copies of `AppLinkGuard`/`AppLinkCaller` (`copies.test.ts`), Store.
- **Exists:** `appHealthShare`, `HEALTH_AUTHORITIES` entry, Store listing.
- **New:** slice: the standard row (`ai_source` none, heartbeat when the hub opens or serves). Full, only if the owner agrees: a counts-only status (keys present per service, held-until).
- **Effort:** S. **Risks:** a new exported provider on the hub; same guard as every other app; no key text.
- **Prove:** a provider JVM test; Store `health.test.ts`.
- **Not a duplicate:** the Store health screen is built, but cannot see the hub. **Kill:** none.
- **Score:** V3 R5 E1 → **15**, risk 4.

#### I5. "Receipts" and "Papers" chips in Design Editor's photo search, sent to Nexus
- **Pitch:** one tap lists likely receipts, documents and whiteboard shots from the gallery; send up to 10 to Nexus.
- **Job:** weekly.
- **Touches:** Design Editor mobile Photos tab; Nexus unchanged.
- **Exists:** `searchPhotos` (CLIP), `Handoffs.sendToNexus` (`NEXUS_MAX_PHOTOS` 10); Nexus asks before adding.
- **New:** slice: chips with fixed prompts. Full: a count per chip.
- **Effort:** S. Unknown: CLIP zero-shot precision for "receipt" on this phone's photos.
- **Risks:** ID cards may be listed, but only on screen; sending needs a tap.
- **Prove:** precision at 10 on 20 known receipts.
- **Not a duplicate:** the Photos tab has no preset queries. **Kill:** precision below 60%.
- **Score:** V3 R4 E1 → **12**, risk 4.

#### I6. Deputy pings Halo when a confirmation gate opens or closes
- **Pitch:** Halo's edge and always-on screen show "waiting for your OK" within seconds, not up to 15 minutes later.
- **Touches:** Deputy (`Gate.kt`, manifest `<queries>`).
- **Exists:** Deputy's `waiting` share already carries the live `waiting_for_ok` row; Deputy already has `AppLinkTarget.trustedReceiver` and the Halo constant.
- **New:** a data-free CHANGED broadcast on gate open and close.
- **Effort:** S. **Risks:** none (data-free, trusted receiver only).
- **Prove:** a ChangedPing-style test.
- **Caveats (skeptic):** the gate already posts its own notification with buttons; the gain is only the edge and always-on screen; both default-off switches must be on; Halo re-reads at most once a minute.
- **Not a duplicate:** Deputy sends no broadcast today. **Kill:** the owner does not use Deputy's waiting share.
- **Score:** V2 R5 E1 → **10**, risk 5.

#### I7. "Home bit": HomeNet tells TunnelWall you are on your home Wi-Fi
- **Pitch:** Trusted Wi-Fi and Shields work at home without the location permission.
- **Job:** every network change.
- **Touches:** HomeNet (a new share `home_now` {on_home, since}, with its own switch, off), TunnelWall (a reader before its Wi-Fi-name check), app-link-contract.
- **Exists:** `HomeWatchWork.homeLan` (gateway plus router UDN, no location), `HomeLinkProvider`, `shield-share.ts` pattern.
- **New:** slice: TunnelWall treats `on_home=1` as trusted. Later: Nexus "arrive home" reminders without background location.
- **Effort:** M. Unknown: query latency (a UPnP fetch inside a provider query) and HyperOS starting HomeNet's provider on demand.
- **Risks:** a one-bit network identity crosses apps; fail closed on any error or timeout.
- **Prove:** JVM table test (matching UDN, another router at the same address, timeout); phone: two Wi-Fis.
- **Not a duplicate:** Shields uses Wi-Fi name and access point. **Kill:** the query takes over 1.5 s.
- **Score:** V3 R4 E2 → **6**, risk 3.

#### I8. "Who can read what" in the Store
- **Pitch:** one screen showing every link and both of its switches ("Nexus reads Inflow messages: on in Nexus, off in Inflow").
- **Job:** monthly, and whenever a link "does nothing".
- **Touches:** each provider's health row (a `switches` column, names only), app-link-contract, Store.
- **Exists:** the contract list (ledger), Store health plumbing.
- **New:** slice: a static map from the contract plus "installed". Full: live switch state from the health rows.
- **Effort:** M. **Risks:** a contract change on a shared row; an old app must not be rejected by `parseHealthRow`. A per-read log would break "a query never writes", so that is an owner decision.
- **Prove:** fixture tests.
- **Not a duplicate:** AI hub logs AI calls only. **Kill:** the owner never opens it.
- **Score:** V3 R4 E2 → **6**, risk 3.

#### I9. Briefing and waiting lines on the Notch card, unlocked only
- **Pitch:** the briefing becomes readable at a glance; today it is only "Briefing ready" outside Halo's own preview.
- **Touches:** Halo (`LinkSurfaces`, notch-island card).
- **Exists:** `LinkSurfaces.aod(…, locked=false)` and its hostile-line tests.
- **New:** a card row with up to 3 lines, drawn only while `isKeyguardLocked` is false and re-checked on screen-off.
- **Effort:** M. Unknown: whether the overlay shows over the lock screen on HyperOS.
- **Risks:** a new text surface; it needs the same locked-gate tests.
- **Prove:** extend `LinkSurfacesTest`; phone on the lock and home screens.
- **Kill:** the pill shows over the lock screen and cannot be gated.
- **Score:** V3 R4 E2 → **6**, risk 3.

#### I10. Document expiry reminders
- **Pitch:** after scanning a CNIC, licence or vehicle paper, confirm its expiry date; Inflow adds a to-do 14 days before.
- **Touches:** Nexus (`src/nexus/receipt-reminder.ts`, `app/scan/receipt.tsx`), Inflow ADD_TODO.
- **Exists:** the warranty "Remind me" flow.
- **New:** a "Document" mode with the date typed or read.
- **Evidence (owner's SMS sample, 2026-11-25):** two senders (Easypaisa, Meezan) sent ID-expiry notices over three months, ending in "account blocked" and "can't send or withdraw" (the Easypaisa block is now resolved). A reminder before the ID expired would have avoided it. This raises the value of I10 and B6; it could also start in Inflow, which already receives these texts.
- **Effort:** M. **Depends:** F13 or the in-flight Urdu OCR to read dates.
- **Risks:** document content stays in Nexus; only a title and date cross (as today).
- **Kill:** fewer than 3 such documents.
- **Score:** V3 R4 E2 → **6**, risk 4.

#### I11. "This Wi-Fi isn't trusted" before Pay with Deputy
- **Pitch:** Inflow's Pay button and Deputy's gate show a line when TunnelWall says the network is untrusted. It informs; it never blocks.
- **Touches:** Inflow, Deputy (readers of `shield`), manifests.
- **Exists:** the `shield` share, `AppLinkTarget.trustedProvider`.
- **Effort:** S–M. **Risks:** a new reader in two apps; only while Shields is on.
- **Kill:** the owner never pays on public Wi-Fi.
- **Score:** V2 R4 E1.5 → **5.3**, risk 4.

#### I12. Receipt round trip
- **Pitch:** after Nexus's confirmed "Match to Inflow", the Inflow transaction shows "Receipt in Nexus" and opens it.
- **Touches:** Nexus, Inflow (a new screen-first `LINK_RECEIPT` action, schema bump).
- **Exists:** ADD_TODO pattern, `autoReceipts.ts`.
- **Effort:** M. **Risks:** merging with Inflow's own screenshot receipts.
- **Kill:** Inflow's screenshot receipts are enough.
- **Score:** V2 R3 E2 → **3**, risk 3.

#### I13. Doctor visit to medicine
- **Pitch:** a Minutes action item "Add medicine to Inflow" opens a prefilled screen in Inflow.
- **Touches:** Nexus Minutes, Inflow (a new screen-first `ADD_MEDICINE` action).
- **Effort:** M. **Risks:** inbound only, so NEVER_SHARE_DATA holds; Urdu dose phrases ("din mein 2 baar") need tests.
- **Kill:** fewer than one visit a month recorded.
- **Score:** V2 R3 E2 → **3**, risk 3.

### 4.2 Features

#### F1. Share or copy minutes, transcripts and Ask answers
- **Pitch:** send the decisions to a colleague right after the meeting.
- **Job:** after every meeting; weekly.
- **Touches:** Nexus `app/item.tsx`, `app/(tabs)/index.tsx`.
- **Exists:** RN core `Share.share` (no new dependency).
- **New:** slice: "Share minutes", "Copy transcript", "Copy answer" as plain text (so Urdu and RTL work, unlike the base-14 PDF writer). Full: make minutes text selectable.
- **Effort:** S. **Risks:** leaves the phone only on a tap.
- **Prove:** a text-builder unit test; phone: share to WhatsApp.
- **Not a duplicate:** every share in the app is a PDF (`library.tsx:138`, `editor.tsx:198`, `cv/store.ts:57`, `scan/export.ts:17`). **Kill:** none.
- **Score:** V4 R5 E1 → **20**, risk 5.

#### F2. "Update all" in the Store
- **Pitch:** one tap queues every pending update; you confirm each as it comes.
- **Job:** every release wave (a ui change = 11 updates).
- **Touches:** Store (`App.tsx`, `InstallWorker`).
- **Exists:** unique work per package, `InstallResultReceiver`, `appStatus`.
- **New:** slice: a button that installs one at a time in the foreground, in this order: AI hub, then the others, **the Store last** (skeptic fix: installing the Store kills the queue). Full: "Set up this phone" on first run, using a short signed link from `pnpm release`.
- **Effort:** S. Unknown: Play Protect prompts between installs.
- **Risks:** installs must stay in the foreground; no new data flow.
- **Prove:** a queue-order test; phone: update 3 apps, count taps.
- **Not a duplicate:** none exists (`App.tsx:363-369`). **Kill:** HyperOS blocks consecutive sessions.
- **Score:** V4 R4 E1 → **16**, risk 4.

#### F3. Open PDFs with Nexus
- **Pitch:** tap a PDF in Files or WhatsApp and choose Nexus.
- **Job:** most days.
- **Touches:** Nexus `ShareActivity` manifest (`ACTION_VIEW application/pdf`).
- **Exists:** `ShareRules.sourceAllowed`, the "Add to Nexus?" screen.
- **Effort:** S. **Risks:** a wider exported surface, covered by the same source checks.
- **Prove:** a `ShareRulesTest` case; phone: open from Files.
- **Not a duplicate:** only SEND exists. **Kill:** none.
- **Score:** V3 R4 E1 → **12**, risk 4.

#### F4. One-tap capture in Nexus, and Stop on the meeting notification
- **Pitch:** long-press the icon for Voice note, Meeting or New note; stop a meeting from the notification.
- **Touches:** Nexus (static shortcuts to existing deep links; `MeetingService` action).
- **Exists:** `MeetingRecorder.stop`, the "Save the meeting?" offer.
- **Effort:** S. **Risks:** shortcuts open a screen and still need a tap to record. Stop must lead to the existing Save offer.
- **Prove:** JVM test; phone.
- **Not a duplicate:** grep found no ShortcutManager and no notification action in Nexus. **Kill:** HyperOS launcher ignores shortcuts.
- **Score:** V3 R4 E1 → **12**, risk 5.

#### F5. Find photos in Urdu, Arabic and Roman Urdu
- **Pitch:** "samundar", "گاڑی" or "Eid" finds photos.
- **Touches:** Design Editor mobile (`PhotoSearch`), `packages/media-core/src/reel.ts` date rules.
- **Exists:** the CLIP English tokenizer and English-only date words.
- **New:** slice: a bundled offline word list (~300 nouns and places) mapped to English, plus Eid and Ramadan windows (±1 day). Full: an optional "translate with AI hub" for the typed query only, off by default.
- **Effort:** S. **Risks:** the hub step is a new flow (typed words only).
- **Prove:** node tests; 10 Urdu queries on the phone.
- **Kill:** mapped queries rank 20 points worse than English.
- **Score:** V3 R4 E1 → **12**, risk 4.

#### F6. Urdu and Arabic text that saves in the PDF editor (Mac and Nexus)
- **Pitch:** adding Urdu text today makes Save fail with a raw pdf-lib error (`core.js:376`).
- **Touches:** `packages/pdf-editor-engine` (core.js, textedit.js), both apps.
- **New:** slice: draw Arabic-script text boxes through the browser's own shaper to a canvas and embed them as an image (not selectable, but Save never fails). Full: fontkit plus an OFL Naskh font for selectable text.
- **Effort:** S (slice), M–L (full). Unknown: pdf-lib + fontkit joining and RTL order.
- **Prove:** a Chromium e2e that saves "اردو"; phone share.
- **Kill:** none for the slice.
- **Score:** V3 R4 E1 → **12**, risk 4.

#### F7. Clipboard search that reaches past 200 clips
- **Pitch:** find an old copied address by a few letters, in any script.
- **Touches:** Clipboard (`ClipStore`, `App.tsx`), `packages/library-core/src/normalize.ts`.
- **Exists:** the folding for Arabic and Urdu letters.
- **New:** slice: a search field and a native `search(q, limit, offset)`. Full: a pinned-only toggle in the bubble.
- **Effort:** S–M. **Risks:** none (local).
- **Prove:** node tests with 500 clips; phone.
- **Not a duplicate:** grep found no search in Clipboard app code. **Kill:** the owner never goes past the first screen.
- **Score:** V4 R4 E1.5 → **10.7**, risk 5.

#### F8. Pin selected text from any app's selection menu
- **Pitch:** select text, then More → "Pin to Clipboard".
- **Touches:** Clipboard (one exported activity with `ACTION_PROCESS_TEXT`).
- **New:** a one-tap "Save / Pin" sheet. Never save on launch alone (skeptic fix: any app can start it with planted text).
- **Effort:** S. **Risks:** the confirm sheet answers the planted-text risk.
- **Prove:** JVM test; phone in Chrome and WhatsApp.
- **Not a duplicate:** grep found no PROCESS_TEXT anywhere in the repo. **Kill:** HyperOS hides the entry.
- **Score:** V2 R5 E1 → **10**, risk 4.

#### F9. Halo Quick Settings tiles (edge lights, always-on screen)
- **Touches:** halo-engine (two TileService classes calling `SettingsStore.write`).
- **Exists:** the design (stage 5 §18).
- **Effort:** S. Unknown: whether HyperOS Control Center shows third-party tiles; check on the phone once, before any tile work.
- **Score:** V2 R5 E1 → **10**, risk 5.

#### F10. Password generator in Strongroom's Add/Edit (and later the extension)
- **Exists:** `PasswordGenerator` (used only by the signup suggestion).
- **Effort:** S (phone), M (extension). **Risks:** none.
- **Kill:** the owner always uses the signup suggestion.
- **Score:** V2 R5 E1 → **10**, risk 5.

#### F11. Reels skip blurry, dark and repeat shots
- **Exists:** `photo-index.bin` already stores blur, brightness and dHash per photo; `pickReelPhotos` ignores them.
- **Touches:** Design Editor mobile `core/Cleanup.kt`, `packages/media-core/src/reel.ts`.
- **Effort:** S. **Risks:** none.
- **Prove:** node tests; compare a 40-photo reel.
- **Score:** V2 R5 E1 → **10**, risk 5.

#### F12. Scan a 2FA QR from a picture in Strongroom
- **Pitch:** set up 2FA on the same phone, where the camera cannot see its own screen.
- **Touches:** `ScanActivity` (photo picker, no permission) plus the zxing already shipped.
- **Risks:** the screenshot stays in the gallery; owner decision, because DESIGN §15.4 rules out pasting.
- **Effort:** S. **Kill:** the owner rejects screenshots that hold secrets.
- **Score:** V2 R5 E1 → **10**, risk 3.

#### F13. Make scans and text-less PDFs searchable and askable
- **Pitch:** scanned bills, letters and receipts show up in search and Ask.
- **Job:** weekly.
- **Touches:** Nexus `src/nexus/content.ts`, scan screen, `packages/scan-core` (`scan_pages.ocr_text`).
- **Exists:** `ai.readImage` (Gemini through AI hub reads Urdu and Arabic), the receipt-read pattern, page locators, Keep out checks.
- **New:** slice: a "Make searchable" button per scan, one vision call per page, then indexing. Full: an off-by-default switch for new scans and text-less PDFs.
- **Effort:** M. Unknown: whether the in-flight Urdu OCR will write `ocr_text` (open question 2).
- **Risks:** scans include ID cards, so the action is per-scan and on a tap, skips card mode, and the consent line names Gemini.
- **Prove:** a content test with a fake port; phone: scan an Urdu bill, search a word.
- **Not a duplicate:** nothing fills scan text (`scan-store.ts:100`). **Kill:** offline OCR lands and fills bodies.
- **Score:** V4 R4 E2 → **8**, risk 3.

#### F14. Pause Clipboard, and apps it never saves from
- **Touches:** Clipboard (`ClipStore.capture` early return; later a tile).
- **New:** slice: "Pause saving for 10 minutes" plus a never-save list from installed apps.
- **Effort:** S–M. **Risks:** a paused state must show clearly.
- **Score:** V3 R4 E1.5 → **8**, risk 4.

#### F15. TunnelWall: actions on the VPN notification, then a tile
- **Pitch:** "Stop blocking" and "Disconnect" right in the notification that today says "Open TunnelWall to connect or stop blocking".
- **Touches:** `OpenTunnelVpnService` (its stop action), `FirewallContract` actions for Pause/Resume.
- **New:** no Connect action: relay ranking lives in TS, and `opentunnel://` is browsable from the web.
- **Effort:** S–M. **Risks:** none new.
- **Score:** V3 R4 E1.5 → **8**, risk 4.

#### F16. Tell Deputy fast: a tile, saved-task shortcuts and a mic language chip
- **Exists:** the shared-draft flow and `listen` (RecognizerIntent).
- **New:** slice: `EXTRA_LANGUAGE` (English, اردو, عربي). Full: a tile and pinned saved tasks as shortcuts that open the draft. Nothing starts without the Start tap.
- **Effort:** S–M. Unknown: the quality of the system recognizer for ur-PK.
- **Score:** V3 R4 E1.5 → **8**, risk 5.

#### F17. AI hub key health
- **Pitch:** each key shows OK, "limited until 14:20", or "refused", with a Test button.
- **Touches:** hub `core/Provider.kt`, `KeyRing`, Keys screen.
- **Exists:** `queue.heldUntil`, AIDL `status()`.
- **Effort:** S–M. **Risks:** none (counts and times only).
- **Score:** V3 R4 E1.5 → **8**, risk 5.

#### F18. Recurring bills and subscriptions from the ledger
- **Pitch:** "K-Electric, usually around the 12th, about Rs 8,000", seen before the SMS arrives.
- **Touches:** Inflow (`SqlLedgerStore.outHistory`, BILL suggestion).
- **Effort:** M. Unknown: how clean payee names are.
- **Kill:** fewer than 3 payees repeat.
- **Score:** V3 R4 E2 → **6**, risk 4.

#### F19. TunnelWall mobile-data budget by your billing day
- **Exists:** per-app mobile bytes (`DataUseReader`), "block on mobile".
- **New:** a cycle start day, a cap, used/left, an in-app alert at 80% and 100%.
- **Effort:** M. **Kill:** Android's own data warning is enough.
- **Score:** V3 R4 E2 → **6**, risk 4.

#### F20. Better Ask in Nexus
- **Pitch:** exact words, invoice numbers and Urdu names are found; answers come in the question's language.
- **Touches:** `packages/knowledge-core` (the `ask()` method in `knowledge.ts`, which loads every chunk per question).
- **New:** merge FTS hits with vector hits, add source and date filters, read embeddings in pages.
- **Effort:** M. **Prove:** ask tests with Urdu and number fixtures; a timing test at 20k chunks.
- **Score:** V3 R4 E2 → **6**, risk 4.

#### F21. Password check in the Strongroom extension
- **New:** a pure TS port of `PasswordHealth.kt` with shared vectors.
- **Effort:** S–M.
- **Score:** V2 R4 E1.5 → **5.3**, risk 5.

#### F22. Design Editor: Share after Save, and open a shared design file
- **Touches:** the editor's save path (`DesignMedia.share` exists for queue outputs), the manifest filter.
- **Effort:** S–M.
- **Score:** V2 R4 E1.5 → **5.3**, risk 4.

#### F23. Likely-scam warning on SMS (local rules)
- **Pitch:** a chip on texts that pretend to be a bank, carry a link, or threaten a block (English and Roman Urdu).
- **Touches:** Inflow (OtpDetector-style rules, `ItemRow`).
- **Effort:** M. **Kill:** the false-positive rate on the owner's inbox. The sample shows the trap: JazzCash's own offers carry a link, money and urgency from the real sender, so rules must key on a sender that impersonates a known one, not on "link + money".
- **Score:** V3 R3 E2 → **4.5**, risk 4.

#### F24. HomeNet connection log and "Copy for my provider"
- **Pitch:** keep each Checks run and show "usual vs now", plus a plain-text summary for the ISP.
- **Touches:** `packages/core/src/diagnostics.ts`, DiagnosticsScreen, a new table.
- **Effort:** M.
- **Score:** V3 R3 E2 → **4.5**, risk 4.

#### F25. TunnelWall relay memory
- **Pitch:** remember which relays worked; keep the last good ones when the list fetch fails; skip the refresh on mobile data.
- **Exists:** `failedIds` is only a `useRef`.
- **Effort:** M.
- **Score:** V3 R3 E2 → **4.5**, risk 4.

#### F26. Real redaction in the PDF editor
- **Pitch:** "White-out" leaves the text underneath; make "Black out for real" remove it.
- **Touches:** engine textedit.js (it already finds glyph runs).
- **Effort:** M.
- **Score:** V3 R3 E2 → **4.5**, risk 4.

#### F27. Optional fingerprint lock for Nexus
- **Pitch:** Nexus keeps plaintext copies of Inflow messages that Inflow itself hides behind a fingerprint.
- **New:** an opt-in lock (a new dependency, which needs owner approval) with Inflow's 2-minute grace.
- **Effort:** M.
- **Score:** V3 R3 E2 → **4.5**, risk 4.

Lower-scoring features (records kept short):
- **F28. Name the new device in HomeNet's alert** (a PTR lookup to the router): V2 R3 E2 → 3.
- **F29. Finish Clipboard image clips** (bytes, thumbnail, paste back): V2 R3 E2 → 3.
- **F30. Urdu and Arabic on the Design Editor canvas, with Eid and Jumma templates** (fonts and Fabric RTL; spike first): V3 R2 E4 → 1.5.
- **F31. Autonomous Browsing scheduled read-only routines** (PRD 07/08; wait for open question 1): V2 R3 E4 → 1.5.

### 4.3 Improvements

Ranked separately in section 5. Full records:

#### P1. Medicine reminders come back after a reboot even if the listener does not
- **Pitch:** add `MedicineReminders.rearm` to the boot receiver that already re-arms the summary.
- **Evidence:** `InflowListener.kt:28` re-arms medicines only in `onListenerConnected` ("the system starts the listener at boot"); `DigestAlarm.kt:70` `DigestBootReceiver` re-arms the summary only. On HyperOS a listener that isn't rebound after a reboot means no medicine reminders, silently.
- **Touches:** Inflow `android/DigestAlarm.kt` (or a shared boot receiver).
- **Effort:** S. Unknown: HyperOS may also withhold BOOT_COMPLETED without Autostart. Both paths are then blocked, but two independent paths beat one.
- **Risks:** a duplicate re-arm must be idempotent (`rearm` already replaces).
- **Prove:** a JVM test that boot re-arms medicines; phone: reboot with the listener off.
- **Owner check:** AGENTS.md says "the older reminders are not re-armed" (meaning bill reminders); confirm medicines should be.
- **Score:** V4 R5 E1 → **20**, risk 5.

#### P2. Say "enabled but stopped" on the Notch screen and in Deputy
- **Pitch:** Clipboard already shows "Capture is off" and "Capture isn't running" separately; do the same for Notch (`IslandScreen.tsx`) and Deputy (`getServiceState` reads Settings only).
- **Effort:** S. **Risks:** none.
- **Skeptic fixes:**
  - Drop the "Deputy was stopped" notification: a process HyperOS kills gets no `onUnbind`.
  - Leave the Store's reading of health rows alone, because a provider query cold-starts the process and would read "not connected".
- **Score:** V3 R5 E1 → **15**, risk 5.

#### P3. Ship arm64 only in the last 7 apps
- **Evidence:** `reactNativeArchitectures` lists four ABIs in AI hub, Clipboard, Deputy, Halo, HomeNet, TunnelWall and Store; the release tool doesn't strip them (`tools/release/src/android.ts:74-78`); Strongroom's emulators are arm64 too.
- **New:** change `gradle.properties`, plus a guard test (a fresh prebuild resets the file). Trial R8 per app later; TunnelWall last.
- **Effort:** S.
- **Prove:** manifest `sizeBytes` before and after.
- **Score:** V3 R5 E1 → **15**, risk 4.

#### P4. Inflow money export (CSV, saved where you pick)
- **Exists:** `DoctorPdf`'s `ACTION_CREATE_DOCUMENT` path; `SqlLedgerStore.between()`.
- **Why:** the only copy of the ledger is Keystore-bound; a Store reinstall already wiped it once (`inflow.md:45`).
- **Risks:** a clear warning on the file.
- **Effort:** S. Not skeptic-checked.
- **Score:** V3 R5 E1 → **15**, risk 4.

#### P5. Inflow Ask finds names and words
- **Evidence:** `AskPlan` has only from/to/apps/money (`core/Ask.kt`); `askItems` filters on date and package and takes the newest that fit.
- **New:** let the plan carry search words and a sender (`SearchText.likeTerms`).
- **Effort:** S. **Risks:** less data is sent when the filter is tight. Not skeptic-checked.
- **Score:** V3 R5 E1 → **15**, risk 4.

#### P6. Fold Urdu and Arabic digits before the OTP check, and in Strongroom code fill
- **Evidence:** `Amounts.NUMBER`, `OtpDetector.DIGIT_TOKEN` (Inflow) and `SmsCodes.DIGITS` (Strongroom) use `\d`, which is ASCII-only in the JVM. `isOtp` is the only guard before AI and the Nexus shares (`Ingest.kt:38,81,131`).
- **New:** map U+0660–0669 and U+06F0–06F9 to ASCII first.
- **Later:** library-core search folds (alef/hamza, heh forms, digits), which needs an FTS rebuild (M).
- **Risks:** Pakistani bank SMS almost always use ASCII digits, so the real-world odds are low; the fix is cheap and closes a gap in a privacy rule.
- **Effort:** S. **Prove:** `OtpDetectorTest`, `SmsCodesTest`.
- **Seen in the owner's sample:** Easypaisa's "your PIN has been reset … call 1326" matches `OtpDetector.isOtp` ("pin" plus a 4-digit run, no amount), so it is purged like an OTP after 10 minutes. That fails safe for privacy, but loses a security alert the owner may want to keep. Add a test case and decide: keep "PIN reset" and "device registered" notices as account alerts.
- **Score:** V3 R4 E1 → **12**, risk 4.

#### P7. HomeNet "Last check ran …", and the Store's Autostart card for HomeNet
- **New:** a separate last-check time written only by the workers (skeptic fix: the heartbeat also updates on app open, so it can't serve). When the check is older than 3× its interval, show Autostart steps.
- **Store side:** make `needsAutostart` its own list, including HomeNet, and TunnelWall if Shields suffers. Not Strongroom, which has no background job.
- **Effort:** S.
- **Score:** V3 R4 E1 → **12**, risk 5.

#### P8. Strongroom sealed backup file
- **Pitch:** "Save a backup file" writes the header and the already-sealed records to a place you pick; Setup gets "Restore from file".
- **Exists:** `RecordStore.header()/all()/putAll`; records are ciphertext already.
- **Risks:** with sync off, the file allows an offline master-password guess (Argon2id, 12+ characters); say so. Restore into a synced account needs a rule (DIFFERENT_VAULT).
- **Prove:** a JVM round trip; restore on the synctest build, never the real app.
- **Effort:** S–M.
- **Score:** V4 R5 E1.5 → **13.3**, risk 3.

#### P9. A phone baseline script
- **Pitch:** `am start -W`, `dumpsys batterystats` and `gfxinfo` for every app, in the style of `tools/*-bench`.
- **Why:** no cold-start or overnight battery number exists for any app.
- **Effort:** S. **Risks:** none in the apps.
- **Score:** V3 R4 E1 → **12**, risk 5.

#### P10. Shared UI shows Urdu and Arabic correctly
- **Pitch:** a test screen of mixed lines in Row, Notice and Field; `marginLeft` → `marginStart` (`components.tsx:267`); check fixed line heights against Nastaliq.
- **Effort:** S. **Risks:** a ui change releases all 11 apps, so batch it with other ui work.
- **Score:** V3 R4 E1 → **12**, risk 4.

#### P11. Inflow keeps listening
- **Pitch:** an AlarmManager job (Inflow has no WorkManager) that calls `requestRebind` and runs a missed Gmail or AI batch. Bill reminders get re-armed after a reboot too.
- **Evidence:** Gmail, AI and reports run on in-process executors started only in `onListenerConnected`. An in-app "lost its connection" notice already exists (`src/health.ts:24-30`).
- **Effort:** S–M. Unknown: whether HyperOS rebinds a killed listener on request (phone test).
- **Score:** V4 R4 E1.5 → **10.7**, risk 4.

#### P12. Autonomous Browsing: take the key out of the installer, and deny navigation by default
- **New:** store the key with Electron `safeStorage` (Keychain) and stop copying `.env`; derive allowed hosts from each routine's own URLs.
- **Effort:** S–M. **Depends:** open question 1.
- **Score:** V4 R4 E1.5 → **10.7**, risk 4.

#### P13. Device-transfer exclusion for the other 9 apps
- **Exists:** Inflow's and Strongroom's rules and guard tests (`apps/inflow/tools/__tests__/backup-rules.test.mjs`).
- **New:** add them to Nexus, Clipboard, Deputy, Halo, HomeNet and Design Editor first. Also add the `device_*` domains the current rules leave out.
- **Risks:** low practical value: Google's transfer reinstalls only Play apps; Xiaomi's tool needs one phone check.
- **Effort:** S.
- **Score:** V2 R5 E1 → **10**, risk 5.

#### P14. Deputy's gate reads Urdu and Arabic button labels
- **Evidence:** `VerbMatcher` tokenises with `[^a-z]+`, so every non-Latin word disappears.
- **Already safe:** view ids, Enter, links, unlabelled taps, system screens and the model's own flag still ask.
- **New:** tokenise with `\P{L}`; add a short Urdu and Arabic verb list.
- **Effort:** S. Worth it only if the owner's apps use Urdu labels.
- **Score:** V2 R5 E1 → **10**, risk 5.

#### P15. TunnelWall tidy
- **New:** block SYSTEM_ALERT_WINDOW, READ/WRITE_EXTERNAL_STORAGE and VIBRATE (as HomeNet does); replace the free-text split-tunnel package field with an app picker from `getAppRules`.
- **Effort:** S.
- **Score:** V2 R5 E1 → **10**, risk 5.

#### P16. Sieve backup v2 and an "old lists" notice
- **New:** back up the Downloads settings too, and say when `meta.listsAt` is old.
- **Effort:** S.
- **Score:** V2 R5 E1 → **10**, risk 5.

Further improvements, ranked in section 5 with short records:

| ID | Improvement | Touches | Effort | Score |
|---|---|---|---|---|
| P17 | Inflow search finds renamed contacts, AI summaries and transactions (search column rebuilt on rename; txn query) | Inflow `SqlItemStore` | S–M | V3 R4 → 8 |
| P18 | Store downloads: show size, warn on mobile data, resume with Range, alert once | Store, `tools/store-api` | S–M | V3 R4 → 8 |
| P19 | Strongroom "Can I get back in?" check (sync age, dry-run open of the server copy, prove the recovery key) | Strongroom | M | V4 R4 → 8 |
| P20 | Nexus: export notes, minutes and transcripts as Markdown to a folder you pick | Nexus | S–M | V3 R4 → 8 |
| P21 | Transcription language hint (en/ur/ar/auto) in the hub contract, used by Minutes; ride the in-flight hub v3 | AI hub, ai-hub-client, Nexus | M | V4 R4 → 8 |
| P22 | Halo: measure, then stop the audio tap while the screen is off | Halo | S | V2 R4 → 8 |
| P23 | HomeNet DNS check measures fresh lookups (verify the cache flaw first) | HomeNet | S | V2 R4 → 8 |
| P24 | Store: prune old APKs in R2 (`--prune --keep 3`, never the current one) | `tools/store-api`, `tools/release` | S | V2 R4 → 8 |
| P26 | Inflow reports take their totals from SQL; the model writes only the sentences; works with AI off | Inflow | M | V3 R4 → 6 |
| P27 | Nexus indexes a PDF when it is added, not when opened | Nexus | M | V3 R3 → 4.5 |
| P28 | AI hub usage by day and job (embed and transcribe counted) | AI hub | M | V2 R4 → 4 |
| P29 | An Undo primitive in `@apps-hub/ui` | ui, apps | M | V2 R3 → 3 |

### 4.4 Big bets

Each combines three or more apps and opens with a smaller first slice.

#### B1. Bill day (Inflow, Deputy, Halo, Nexus, Clipboard)
- **The day:**
  - 08:00: Halo's always-on screen says "2 things are waiting". Unlocked, Inflow's digest reads "K-Electric due Friday, usually about Rs 8,000" (F18).
  - The owner taps Pay with Deputy (fixed sentence, no amount); Deputy's gate asks before paying.
  - Deputy tells Inflow it started (I1).
  - The bank SMS arrives. Inflow reads it (Alfalah and UBL are parsed today), and asks "Looks paid?"; one tap closes the bill (I1).
  - The payment screenshot is attached (built, #110). The paper bill scanned in Nexus links to the transaction (I12).
- **First slice:** I1 (Inflow only, S).
- **Score (slice):** 20.

#### B2. A new phone in one evening (Store, Strongroom, Inflow, Nexus, Deputy, HomeNet, Halo, TunnelWall; a new `packages/backup-core`)
- **The day:**
  - The owner sets up a new phone. Store → "Set up this phone" installs everything in order (F2).
  - Strongroom restores from its sealed file (P8).
  - A single passphrase-sealed "settings" file brings back Deputy's saved and repeating tasks, HomeNet's names and tags, Halo's themes and TunnelWall's WireGuard nodes. Inflow's money and Nexus's notes come from their own exports (P4, P20).
  - The Store's health screen walks through Autostart, notification access and autofill.
- **First slice:** P8 + F2 + P4.
- **Full version:** `backup-core` (Argon2id + AES-GCM from strongroom-core), one format version, per-app export and import through the system file picker, never automatic. Size L.
- **Unknown:** the owner's answer to open question 3.

#### B3. An Urdu-first day (Inflow, Deputy, Nexus, Clipboard, Design Editor, PDF engine, library-core, AI hub)
- **The day:**
  - A bank text in Urdu digits is read and its OTP is hidden (P6).
  - A meeting in mixed Urdu and English is transcribed with the right language (P21), and the minutes go to WhatsApp as text (F1).
  - Searching Nexus for "کتاب" finds "الكتاب" (P6 later part).
  - The owner fills an Urdu form in the PDF editor and it saves (F6).
  - "samundar" finds the beach photos (F5).
  - Deputy asks before tapping "بھیجیں" (P14).
- **First slice:** P6 (S).

#### B4. Is everything running? (Store, Inflow, Clipboard, Deputy, Halo, HomeNet, AI hub)
- **The day:** the owner opens the Store's Setup and health screen after a HyperOS update and sees:
  - "Inflow last captured 2 days ago: open it once" (an alive heartbeat column, written by capture work at most every 15 minutes).
  - "HomeNet's check last ran yesterday: allow Autostart" (P7).
  - "AI hub: Groq key limited until 14:20" (I4, F17).
  - "Notch is enabled but stopped" (P2).
- **First slice:** P2 + I4.
- **Full version:** an optional `last_active_at` in `appHealthShare` that older apps may omit. This is a contract change; roll back with care.

#### B5. Home day (HomeNet, TunnelWall, Halo, Nexus)
- **The day:**
  - Leaving home, TunnelWall's Shields connects on the café Wi-Fi (built).
  - Arriving home, HomeNet says "on home Wi-Fi", TunnelWall stops the red pulse and needs no location permission for it (I7), and a Nexus reminder "when I get home" fires without background location.
- **First slice:** I7 (M).

#### B6. Papers day (Nexus, Inflow, Halo, Strongroom)
- **The day:**
  - The owner scans the car's registration and their CNIC. Nexus reads them on a tap (F13) and offers "Remind me before it expires" (I10).
  - Inflow's "Coming up" and Halo's count show it alongside Strongroom's card expiry (built) a month out.
  - Months later, asking Nexus "when does my licence expire" answers from the scan.
- **First slice:** F13 for one scan, on a tap.

---

## 5. Improvements, ranked on their own

| Rank | ID | Improvement | Kind | Score | Risk |
|---|---|---|---|---|---|
| 1 | P1 | Medicine reminders after a reboot | reliability | 20 | 5 |
| 2 | P2 | "Enabled but stopped" for Notch and Deputy | reliability | 15 | 5 |
| 3 | P3 | arm64-only APKs | size | 15 | 4 |
| 4 | P4 | Inflow money export | backup | 15 | 4 |
| 5 | P5 | Inflow Ask finds names and words | language/search | 15 | 4 |
| 6 | P8 | Strongroom sealed backup file | backup | 13.3 | 3 |
| 7 | P6 | Urdu/Arabic digits before the OTP check | privacy/language | 12 | 4 |
| 8 | P7 | HomeNet last check + Autostart card | reliability/setup | 12 | 5 |
| 9 | P9 | Phone baseline script | speed/battery | 12 | 5 |
| 10 | P10 | Shared UI shows Urdu/Arabic right | language | 12 | 4 |
| 11 | P11 | Inflow keeps listening | reliability | 10.7 | 4 |
| 12 | P12 | Autonomous Browsing key out of installer | security | 10.7 | 4 |
| 13 | P13 | Device-transfer exclusion | privacy | 10 | 5 |
| 14 | P14 | Deputy gate reads Urdu/Arabic labels | safety/language | 10 | 5 |
| 15 | P15 | TunnelWall permissions and app picker | setup | 10 | 5 |
| 16 | P16 | Sieve backup v2 and old-lists notice | backup | 10 | 5 |
| 17–24 | P17–P24 | see the table in 4.3 | | 8 | 3–5 |
| 26–29 | P26–P29 | see the table in 4.3 | | 3–6 | 4 |

---

## 6. Do not build

| Idea | Why not |
|---|---|
| Strongroom ↔ AI, or "fix a weak password with Deputy" | Strongroom never reaches AI or Deputy (`CallerPolicy`, `DefaultTrust`, `NEVER_SHARE`). |
| HIBP-style breach check | Sends hash prefixes to a third party; Password check promises nothing leaves. |
| Wi-Fi password from Strongroom to HomeNet's guest QR | The password leaves the vault. |
| Vault server as a phone–Mac channel for Nexus, Deputy or Inflow; Sieve page to Nexus; phone triggering Mac routines | Only Strongroom holds the vault key; the other apps lack INTERNET; this is the Bridge, which was decided against. |
| `chrome.storage.sync` for Sieve | Goes through Google. |
| AI hub on the Mac | The hub is an Android bound service. |
| On-device filter refresh in Sieve | Chrome's dynamic rule cap is far below the ~116k static rules. |
| Notification rules that auto-run Deputy (PRD FR-9) | Breaks "nothing starts without the owner's tap"; duplicates Inflow's Run. |
| Repeating Deputy tasks that catch up on unlock | Reverses the stated design ("never runs a backlog"); an owner decision, not a build. |
| A Deputy run starting ADD_TODO or other actions | `AppLinkActivityCaller` needs an Activity; by design a run can never start one. |
| Deputy as the default assistant (VoiceInteractionService) | Overbuilt next to a tile. |
| AI hub key export or backup | "There is no API that returns a key, and none may be added." |
| AI hub offline queue | Callers already show plain errors and keep their queues. |
| Bank balances on a widget or the lock screen | A personal number on the lock screen. |
| Cloud or Google auto-backup | Breaks privacy; Inflow's key is non-exportable anyway. |
| P25: deterministic parsers for wallets (JazzCash, Easypaisa, Meezan, HBL) | The owner confirmed on 2026-11-25 that the only money outside Alfalah and UBL was two Easypaisa credits in about nine months; the AI path already reads those when AI is on. Not worth a parser. Keep the JazzCash offers only as must-not-parse test texts if Bank.kt is ever widened. |
| Parsing wallet pushes into Inflow's ledger | Contradicts owner decision R17 (2026-11-19); raise only as a question. |
| Local LLM for Inflow reports | AI goes through AI hub to Groq or Gemini only. |
| Halo reading notification text for keyword flashes | Halo's anti-goal is no text in logs or storage. |
| Halo music overlay, call glow | Notch already shows now playing and the call timer. |
| Halo or Clipboard home-screen widget, or an Inflow/Nexus widget | Duplicates Halo's briefing and puts personal data on the home screen. |
| Typing in the Clipboard bubble | The bubble must not take focus (DESIGN §2). |
| Clipboard keeping codes in memory to paste | Plaintext codes; needs the designed sealing or an owner yes. |
| Tile that connects the VPN directly | Relay ranking lives in TS, and `opentunnel://` is browsable from the web. |
| Private DNS set by TunnelWall | Needs WRITE_SECURE_SETTINGS. |
| Reading ARP for stable MACs | HomeNet hard rule 1. |
| Speed test against a third-party server | A new network flow with no owner need. |
| Photo index as a share for other apps | No consumer: Nexus embeds with Gemini, which is not CLIP-compatible. |
| Background photo indexing (WorkManager) | Small gain; HyperOS kills it. |
| People grouping, video search | Face models; needs READ_MEDIA_VIDEO and a frame model. |
| libvidstab | GPL. |
| Auto-delete in Clean up or after Make smaller | Every deletion is the owner's tap plus the system dialog. |
| Starting the meeting recorder from a tile | A microphone foreground service can't start from the background; a tile must open an activity. |
| Headless WorkManager queue for Nexus | HyperOS kills it; P27 and a short transcribing service are the bounded versions. |
| Call recording | Android blocks it. |
| Fetching shared links or Reader archiving in Nexus | A new network flow outside AI hub; Reader is unbuilt by owner choice. |
| Deputy or other apps calling Nexus Ask | Breaks the privacy and tap rules. |
| Health data out of Inflow to Nexus or Deputy | Breaks `NEVER_SHARE_DATA`. |
| Live Updates / ProgressStyle, App Actions, Bubbles, Companion device, Wi-Fi Aware | No daily job; some depend on Google's assistant. |
| Per-app language and full UI translation | The owner reads English UI; the work is in content (B3), not chrome. |
| Predictive back | Off on purpose in all 11 apps; Android 16 still honours the opt-out. |
| Raising Strongroom's KDF cost | The account key already adds 160 bits; 0.6 s measured; an open owner decision. |
| Sieve Phases 4–5, Reader, Heavy edits, Autopilot stage 3 | Already designed; they need owner go-aheads, not new ideas. |
| Model Host, Bridge app, Vault box, Household | Decided against. |
| Zakat or tax calculator | No evidence the owner needs one. |

---

## 7. Sequencing

**Wave 0: hygiene (one session).** Section 3: the stale-docs table, `defineShare` for `today`, `notch` out of `ANDROID_PACKAGES`, the `BriefingReaders` comment, place reminders documented, `RunSuggestionActivity` caller check. Also one phone check of HyperOS Control Center tiles and launcher shortcuts, so later waves know whether F4, F9, F15 and F16 are possible. Depends on nothing.

**Wave 1: small slices, in parallel by app folder** (each line is one agent; no two touch the same folder):

| Folder | Ideas |
|---|---|
| `apps/inflow` | P1, I1 (slice), I2, P5, P4, P6 (Inflow part) |
| `apps/pdf-editor-mobile` (Nexus) | F1, F3, F4 (if Wave 0 says shortcuts work) |
| `apps/clipboard` | I3, F8, F7 |
| `apps/store` | F2, P7 (Store part) |
| `apps/ai-hub` | I4 |
| `apps/halo` | P2 (Notch part), F9 (if tiles work) |
| `apps/deputy` | P2 (Deputy part), I6, I1 (Deputy part, after the Inflow slice merges) |
| `apps/netlens` | P7 (HomeNet part) |
| `apps/strongroom` | P6 (Strongroom part), F10 |
| all `android/gradle.properties` | P3 as one sweep after the folder agents merge (it touches every app) |

**Wave 2: needs a contract change, a format change or an owner answer.**
- P8 Strongroom backup (open question 3).
- F13 scans readable (open question 2).
- P21 transcription hint (rides the hub v3 work).
- P11 Inflow keeps listening.
- I7 home bit.
- I8 switchboard.
- F15 and F16 (tiles).
- F5 and F6 (language).
- P13 device transfer.
- P12 (open question 1).

Parallel by folder again. The contract changes (I7, I8, B4's heartbeat) go through `packages/app-link-contract` one at a time.

**Wave 3: big bets.**
- B2 `backup-core`.
- B6 papers day.
- F20 Ask.
- F18 recurring bills.
- F30 canvas Urdu (after a Fabric RTL spike).
- F31 (after open question 1).

---

## 8. Open questions for the owner (each one changes a recommendation)

1. **Autonomous Browsing's AI:** does "Groq and Gemini via AI hub" apply to it? It calls an Anthropic model through Vercel's gateway and ships the key in the installer. If yes, it needs a provider change before anything else there. If no, do P12 only.
2. **The in-flight Arabic/Urdu OCR:** will it write `scan_pages.ocr_text` and the Library body for scans? If yes, F13 shrinks to the cloud path for hard pages; if no, F13 is the way scans become searchable.
3. **Backups:** Android backup was turned off on purpose. Is a passphrase-sealed file you save yourself (system file picker, never automatic) acceptable? It decides P4, P8, P20 and B2.
4. **Strongroom pass expiry and Wi-Fi entry:** the brief lists them as in flight, but there is no code. Still wanted?
5. **Wallet texts:** answered 2026-11-25. The only money outside Alfalah and UBL was two Easypaisa credits, so P25 moved to "Do not build"; I10 gained evidence.

---

## 9. How this was checked, and what was not

- **Reading:** 11 read-only agents, one per app group, plus one for the link matrix and one for platform features. Each read the code, not just the docs; their records and file lists are in the ledger. I checked the highest-impact claims myself (ledger, "Lead's own checks") and settled one disagreement between readers: quick edits are built.
- **Skeptic pass:** a fresh agent tried to break the top 15. Result: 5 stood, 10 were fixed, none dropped. What it changed:
  - **I1:** never close a bill silently; ask "Looks paid?".
  - **I2:** the Clipboard IBAN and Minutes to-dos have no due date; Halo gets a count, not text.
  - **P2:** Clipboard already does it; a killed process gets no `onUnbind`; the Store side is dropped.
  - **F2:** the Store must install last.
  - **P13:** low practical risk for sideloaded apps.
  - **P7:** needs its own timestamp; Strongroom is out.
  - **F8:** needs a confirm sheet.
  - **P11:** use AlarmManager; `lastCaptureAt` does reach the app.
  - **P14 and P6:** narrowed.
  - **New:** it proposed P1 (medicine reminders after a reboot), which I confirmed in code and ranked first.
- **Paths:** every path and symbol cited in this report was checked against origin/main by script (see the commit message).
- **Not read or not checked:**
  - iOS code.
  - Most Kotlin and TS test bodies (names only).
  - Deputy's SPEC body and RESEARCH.md.
  - Autonomous Browsing's ARCHITECTURE.md and most PRDs.
  - Sieve's download and YouTube internals.
  - vault-api internals.
  - Design Editor Mac `main.js` and media runners.
  - The full 1,800-line Inflow design.
  - Nothing was run on a phone or built. APK sizes come from handoffs, not measurement.
  - HyperOS behaviour (tiles, shortcuts, PROCESS_TEXT, BOOT_COMPLETED without Autostart, rebind on request) is unverified, and each idea that depends on it says so.
  - The owner's memory files were not available here.
