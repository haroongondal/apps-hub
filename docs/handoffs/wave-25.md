# Wave 25: handoff (UI/UX series, part 2: the beat and the daily apps)

The owner's brief for the series (2026-12-03): "improve UI/UX of existing apps, improve what exists today and make
current functionality meaningful". The owner was offline for this wave, so every open choice took the recommended
option and is recorded under Decisions.

Branch `wave-25` was cut from `wave-24` at 1b2dc370. Plan: `docs/handoffs/ux-audit.md` section 4 ("Wave 25: the beat
and the daily apps"); the reel spec is `docs/design-editor/reel-redesign.md` (Phases 3 and 4).

## Start here (a fresh session)
Same as Wave 23 (`docs/handoffs/wave-23.md`, "Start here"). A new worktree needs `pnpm install --offline
--frozen-lockfile` (the electron-builder postinstall may fail in the cloud; the links are made before it, so tests and
`tsc` still run).

## Rules (unchanged)
Usage check (`get_session`) before each part, merge and the gates; each part in `/home/user/apps-hub-wt/w25-<part>` on
`w25/<part>`, merged `--no-ff`; commits by Haroon Mukhtar only, no trailers; no push, PR, release, deploy, phone,
Electron run or Chrome e2e; no new dependency; `@apps-hub/ui` only; AGENTS.md privacy rules stay true.

## Parts and merges
| Part | Branch | Merge on `wave-25` |
| --- | --- | --- |
| Wave 24 review fixes | `w25/w24-review-fixes` | cda6a666 |
| 25a reel beat sync and polish | `w25/reel-beat` | 837ee462 |
| 25b Inflow I1, I2, I3, I4, I6 | `w25/inflow` | f89e91f7 |
| 25c HomeNet H1, H2, H3, Clipboard C1, C2 | `w25/homenet-clipboard` | 082cb98f |
| Phone checks | on `wave-25` | 4f3ab6a1 |

## Wave 24 review fixes (each with a test that fails without it)
- **W24-1 (must fix)** `reel-pick.ts`: a photo the owner forced in no longer lets a repeat of it back in; a Clean up
  group with a forced photo keeps no other copy (`forcedGroups`). Test in `reel-select.test.ts`.
- **W24-2 (must fix)** `app/reel.tsx`: Forget, Show left out and Use it anyway were only inside the picks group, so a
  search whose photos were all left out had no way back. `src/reel/sections.ts` (`reelSections`) decides each part; the
  group shows with zero picks, and the "No photos" notice says Forget may help. Test `reel-sections.test.ts`.
- **W24-3** the safe retry laid the title over the photos. The title card is now a picture baked on the CPU
  (`TitleCard.kt`: hero crop at quarter size, box blur, darkened by `Reel.TITLE_DARKEN` 0.6, kept in
  `cacheDir/reel-title`, at most 4); in the safe retry the words are drawn into it, and `Reel.overlays` is empty for
  every shot. `needsOverlays` counts the title. Tests in `ReelReviewTest.kt`.
- **W24-4** `ReelCandidates.kt`: the picker took the newest 500 photos; `PhotoTimes.forReel` now spreads 500 evenly over
  the window or the search's matches.
- **W24-5** the suggested chips came from a sample of photo times; `photoDayCounts` (TS contract, adapter, Kotlin
  `PhotoTimes.dayCounts`) counts every photo per local day; iOS returns none.
- **W24-6** `defaultTitle` showed a raw ISO date; it uses `windowText`.
- **W24-7** `DOC_FOLDER` matched words inside other words; it now needs word edges.
- **W24-8** `ReelEffects` held every transition's bitmap; a `OneSlot` holds only the next photo, decoded from
  `Reel.LEAD_S` (0.5 s) before its transition and dropped after, plus the title words.
- **W24-9** the fallback sharpness was measured at 256 px; `Gallery.scores` measures at 512 px like the index (cache
  file renamed `reel-signals-2.txt`, the old one deleted).
- **Nits**: `mergeLatest` no longer lets a stale snapshot win (`ReelCache.merge`); the unused TS `safe` plan option is
  gone (Kotlin's `Reel.safe` is covered by `ReelReviewTest`). Not fixed: `ClipSchemaTest` still skips without a JDBC
  driver (`assumeTrue`); on the Mac the Gradle run has the driver, so it runs there.

## 25a: reel beat sync (spec Phase 3) and polish (Phase 4)
- **Beat finder** (`core/Fft.kt`, `core/Beats.kt`, no library): Media3 decodes at most 180 s, `MonoDown` mixes to
  11,025 Hz mono; a 1024/256 STFT gives a log spectral-flux onset curve; tempo by autocorrelation with a log-Gaussian
  prior at 120 BPM; a dynamic-programming beat tracker; the downbeat by bass and onset energy; the loudest 30 s start;
  a confidence 0..1. `BeatCache.kt` keeps 40 songs in `files/reel-beats.txt`, keyed by a hash of the song's address,
  size and date (times and tempo only). `SongBeats.kt` and `reelBeats(uri)` in the module and TS contract.
- **Planner** (`reel-plan.ts`, Kotlin `Reel.kt` in step through `reel-golden.json`): with a grid of confidence ≥ 0.35,
  cuts land on beats, a fixed-length reel ends on the bar nearest its length or a phrase (16 beats) within 2 s; Upbeat
  adds a whip pan (`whip`, 0.2 s, only on the beat): the next photo slides in, motion-blurred, with a 0.25 light lift at
  its middle. `beatGridFrom` checks the native answer; `beatLine` gives the screen's words.
- **Screen** (`app/reel.tsx`): finds the beat when a song is chosen (Android), shows the line, offers Music starts (Best
  part, From the start) when a grid is found.
- **Phase 4** (`reel-polish.ts`): Make another version (same photos, next style, kept as `keep` until a pick edit),
  a storyboard when the preview cannot play, Swap puts near-copies of photos removed this session last
  (`swapChoices(..., removed)`), and each tile's screen-reader label says why it was picked (`whyPicked`, `tileLabel`).
- **Frames**: `tools/reel-frames.ts` draws the blurred title card and the whip streak; the PNGs were regenerated into
  the scratchpad (`reel-frames/w25`) and looked at: the title shot opens blurred and dark with the words, the whip
  frames streak sideways, and the end fades out.
- Docs: AGENTS.md (Design Editor), the 2.0.0 release note, the spec's status line.

## 25b: Inflow
- **I1** Ask AI: with AI off, the notice has "Turn on AI", which opens Settings scrolled to Use AI; four example
  questions; this session's questions and answers are kept in `App.tsx` memory and cleared when Inflow locks
  (`src/ask.ts`). Nothing new is stored or sent.
- **I2** each suggestion's subtitle names who, which app and when ("Reply to Sara, WhatsApp, 09:42", "Bill from
  K-Electric, due Fri"), from the source item's name, app and time only (`sourceOf` drops the text), plus a "Run will: …"
  line. Shown only in the unlocked app.
- **I3** a failed Run, Skip, Pay with Deputy or Done shows `ActionNotice` with Try again, which repeats the call;
  "close and reopen" is the second sentence only.
- **I4** Home: All apps is the last row of Inbox (or Recent chats when Inbox is empty); Health is the last row of
  Coming up, with "Next medicine 21:00", "Medicine due now (09:00)" or today's steps (`healthRowLine`, times and counts
  only, never a medicine name).
- **I6** empty lists: To-dos "Add a to-do", Suggestions "Choose what Inflow suggests" (Autopilot settings, from
  Settings and from Home's See all), a party with no transactions "Back to Money" (`src/empty.ts`).
- Tests: `src/__tests__/ask.test.ts`, `src/__tests__/ux.test.ts`. No Kotlin changed, so no JVM run was needed for
  inflow-core beyond the gate.

## 25c: HomeNet and Clipboard
- **H1** `listNameFor` (core): a device with no name of any kind shows "Probably an iPhone or iPad", "Probably a
  computer" or "Unknown device", never its bare address; the address stays in the subtitle; a "Name it" button opens the
  device sheet.
- **H2** Checks: when no internet server answered, Android shows "Restart the router", which opens the Router tab
  scrolled to "Restart the router with Deputy"; iOS shows nothing.
- **H3** Home: with nobody tagged, "Tag a phone" opens Devices on a new Phones filter (`isLikelyPhone`: port 62078, a
  phone word in a name, or a "<person>'s" name, the suggestions' rule). A tab tap clears it.
- **C1** Clipboard opens on the status notices, Search and the clips; Keep clips for, Pause saving, Never save and the
  Nexus switch are in a Settings sheet.
- **C2** a search with no match offers "Clear search".
- Tests: `packages/core/src/__tests__/device-labels.test.ts`, `apps/netlens/src/screens/__tests__/links.test.ts`,
  `apps/clipboard/src/__tests__/layout.test.ts`.

## Decisions (owner offline; recommended options taken)
1. **P3-2 without recorded loops**: no CC0 loops are in the repository, and downloading them was out of scope; the five
   P3-2 loops are drum patterns made in code (straight and swung, 84 to 160 BPM, noisy, late first bars) with known
   beats. Real songs are phone check P3-4. Adding 5 short CC0 loops (under 1 MB, licence noted) stays open.
2. **The TS `safe` plan option was dropped**: it was unused, and the golden cases now cover the Kotlin safe retry.
3. **Title blur is baked, not a GL pass**: a CPU blur into a cached picture (`TitleCard.kt`) works with Media3 as it is
   and is what makes the safe retry overlay-free. If the bake fails the reel keeps the sharp hero darkened by the colour
   matrix; in the safe retry that means no title words at all (the reel is still made).
4. **Whip only on the beat**: Upbeat without a steady beat keeps cut, slide and zoom.
5. **Phrase snap**: a fixed-length reel ends on the bar nearest the asked length, or on a 16-beat phrase within
   min(one bar, 2 s); shots shrink only when the first three photos would not fit.
6. **500 photos spread evenly** over the window (`PhotoTimes.LIMIT`), not the newest 500.
7. **ClipSchemaTest nit not fixed**: it skips without JDBC in the cloud, runs on the Mac.
8. **Inflow Health row in Coming up** (I4) shows only a time or a count; I5's separate "Next medicine" row in Coming up
   stays for Wave 27.
9. **HomeNet Phones filter** is a fourth segment on Devices (All, New, Untrusted, Phones), so the owner can also reach
   it without the Home button.
10. **Clipboard**: Keep clips for moved into the sheet with the rest of the settings; the header still says how long
    clips are kept.

## Gates on `wave-25` (actual output)
- `pnpm test` (pnpm -r, every workspace package): rc 0; 35 packages each `# fail 0`; 4,724 TS tests passed, 0 failed.
- `pnpm typecheck`: rc 0.
- Release tool tests (`node --test tools/release/src/__tests__/*.test.ts`): 129 passed, 0 failed.
- autonomous-browsing vitest: 35 files, 663 tests passed.
- `/home/user/jvmcheck/gate.sh --all` and `run.sh` per module: see "JVM gates" below.
- `git diff wave-24 wave-25 -- pnpm-lock.yaml`: empty.
- `git log --format='%an <%ae>' wave-24..wave-25`: all Haroon Mukhtar <51625372+haroongondal@users.noreply.github.com>;
  no Co-Authored-By or "Generated with" lines.

### JVM gates
- `gate.sh --all`: 28 modules, all errors=0.
- `run.sh` (tests, failures, errors): inflow-core 1127/0/0, strongroom-vault 761/0/0, deputy-agent 561/0/0,
  design-media 390/0/0 (touched: Beats, BeatCache, Fft, Reel, Blur, ReelCache, PhotoTimes), halo-engine 301/0/0,
  ai-hub-core 217/0/0, open-tunnel-native 180/0/0, notch-island 144/0/0, clipboard-core 153/0/0, netlens-core 128/0/0,
  nexus-links 85/0/0, pdf-scan 61/0/0, store-installer 61/0/0, audio-chunks 44/0/0, ai-hub-client 16/0/0,
  place-reminders 6/0/0, text-ocr 0/0/0.

## Phone checks
`docs/handoffs/phone-checks.md`, "Wave 25 (NOT RUN)": 21 checks (P3-4, beat timing, title card bake time, whip look,
safe retry, overlay memory, day-count chips, Phase 4, and one per Inflow, HomeNet and Clipboard finding).

## Left for Wave 26 and later
- Wave 26 as planned in `ux-audit.md`: Deputy P1 to P5; Halo A1 to A3 (A1 needs the app-link security review) and AI
  hub AI1 to AI3; Store ST1, ST2.
- All Wave 24 and Wave 25 phone checks (none were run), first of all P3-4 (do the cuts feel on the beat) and the title
  card bake time on a real phone.
- Real CC0 loops for P3-2 (decision 1), and the owner's open reel questions: 5 or 6 bundled CC0 songs (spec 10c),
  Playfair for Cinematic titles.
- Phase 4 timing (≤ 4 s cached, ≤ 25 s first time with progress) is measured only on the phone; if the first run is
  slow, add a progress line to Find photos.
- `ClipSchemaTest` without JDBC (decision 7).
