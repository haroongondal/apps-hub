# Make a reel from my photos: redesign spec

Status: Phases 1 and 2 built in Wave 24, Phases 3 and 4 in Wave 25 (`docs/handoffs/wave-25.md`: P3-2 runs on drum loops made in code, not recorded CC0 loops; P3-4 and the Phase 4 timing are phone checks). Design first written 2026-12-03 against branch `wave-22` (1bb80d45).
App: Design Editor mobile (`com.haroon.designeditor`, `apps/design-editor-mobile`).
Owner's words: "reel making feature is not useful at all as it does not have any fancy animations, selects wrong
images like receipts for video."

## 1. The five changes that matter most

1. **Pick photos by content, not only by date.** The app scores each candidate photo on the phone. It hard-drops
   receipts, documents, screenshots, screen photos, memes, stickers, tiny images, blurry or badly exposed shots and
   near-duplicates. It prefers people, places and events. It reuses the CLIP index the photo search already built,
   so most of the work costs only dot products.
2. **Show the picks and let the owner fix them in one tap.** Swap a pick for the next best photo from the same
   moment, remove it, or say "never pick this kind" (a folder, screenshots, documents, or photos like this one).
3. **Fill the frame and move.** Each photo fills the 9:16 frame with a crop chosen around faces or the main subject,
   or sits over a blurred copy of itself. Today a landscape photo is letterboxed, so about half the frame is black.
   Every photo gets a slow, face-aware Ken Burns move, and photos are joined by varied transitions (crossfade, slide,
   zoom, whip, dip to colour) instead of hard cuts.
4. **Cut on the beat.** Beat detection runs on the phone with no new library. Photo changes land on the song's beats,
   the reel length snaps to whole bars, and the music fades in and out instead of stopping mid-note.
5. **Preview, presets, progress.** The owner sees the reel before it renders, using the preview player that Make a
   video already uses. Three presets (Calm, Upbeat, Cinematic), a length control and a song control. The reel renders
   at 1080x1920 (30 or 60 fps) with progress and a Stop button on the same screen.

## 2. How it works today (verified in code)

### 2.1 Entry and query
- Entry points: Media tab row "Make a reel from my photos" (`app/(tabs)/media.tsx`), and a button on the Photos tab
  (`app/(tabs)/photos.tsx`). The Photos tab button appears only after the search tool is downloaded and the index
  exists.
- Screen: `app/reel.tsx`. One field, "What should the reel show?", then Find photos.
- `parseReelQuery` (`packages/media-core/src/reel.ts`) pulls one date window out of the text. Windows: day ranges,
  ISO days, today, yesterday, this or last weekend, weekdays, this or last week, month or year, past N days, months,
  and Eid and Ramadan from `islamic-dates.ts`. Urdu, Arabic and Roman Urdu words are mapped to English first
  (`date-words.ts`, `query-words.ts`). The rest of the text becomes search words.

### 2.2 Search and candidates
- Words: `DesignMedia.searchPhotos` calls `PhotoSearch.search` (Kotlin), which embeds the words with the CLIP text model
  (`text_model_fp16.onnx`, 127 MB). The text is worded as "a photo of <q>" when it has three words or fewer. It ranks
  every row of `photo-index.bin` by cosine similarity. Each row is a 512-d int8 vector from `vision_model_quantized.onnx`
  (89 MB) over a 256 px thumbnail. It keeps scores of at least max(0.20, best minus 0.05), up to 60 photos
  (`core/PhotoIndex.kt`). The search needs the 216 MB download and a finished scan.
- Dates: `DesignMedia.photosTaken` (`android/Handoffs.kt`) lists MediaStore images, using DATE_TAKEN or else
  DATE_MODIFIED, inside the window. When words were given, it is limited to the ranked photos.

### 2.3 Filtering and picking
- `DesignMedia.reelQuality` (`CleanupTool.reelQuality`, `core/ReelQuality.kt`) returns Clean up's verdict for each photo:
  - blurry: Laplacian variance below 132.1 on the 512 px grey thumbnail;
  - dark or blown out: mean below 0.08 or above 0.95, with spread below 0.08;
  - copies: dHash Hamming distance of 4 or less, same aspect ratio;
  - look-alikes: CLIP cosine of 0.93 or more within 10 minutes.
- **Screenshots are explicitly not judged** ("Screenshots are not judged here"). Photos that are not in the index pass
  unjudged.
- `pickReelPhotos` / `dropWeakShots` (`reel.ts`):
  - removes duplicates and keeps one photo per copy or look-alike group;
  - drops blurry and dark photos, but drops nothing if fewer than 8 would be left;
  - caps the reel at 40 photos (`MAX_STILLS`);
  - with words, takes the top 40 by rank; with only a date, takes 40 photos **spaced evenly in time across everything
    in the window**;
  - always shows the result oldest first.

### 2.4 Screen
- A 4-column grid. Tapping a photo dims it ("leave it out"). There is no swap, no reason shown, no reorder and no
  "never again".
- Seconds per photo: 2, 3 or 5 (`REEL_SECONDS`), the same for every photo.
- Music: "Music from this phone" (file picker) or "Free songs" (Freesound CC0 search with the owner's own Freesound key,
  `src/media/FreeSongs.tsx`, `media-core/src/songs.ts`). There is one song. It starts at 0:00 of the file and is cut
  where the reel ends, with no fade (`project.ts addMusic`, `compose.ts musicFor`).
- No preview. Make the reel adds a `compose` job to the Queue. The screen shows a Progress bar. Stopping a render
  means going to the Queue tab.
- After the render: open the reel, Send it with Deputy (PROPOSE_TASK draft), and Send to Nexus for the chosen photos.

### 2.5 Render (Media3, not FFmpeg, not the WebView canvas)
- `reelProject` turns each photo into a still `Source` of 720x1280 at 30 fps. `planCompose` (`compose.ts`) uses
  `QUALITY_PRESETS.medium`, which gives 720x1280, 30 fps and bpp 0.10 (about 2.8 Mbps).
- `MediaJobService` runs `TransformerRunner.compose`, which uses H.264 and AAC.
- `ComposeBuilder.composition` (`android/ComposeBuilder.kt`) builds one `EditedMediaItemSequence` of image items
  (`setImageDurationMs`, `setFrameRate(fps)`). Each item has only `Presentation.createForWidthAndHeight(720, 1280,
  LAYOUT_SCALE_TO_FIT)`. A landscape 4:3 photo therefore fills about 42% of the frame, with black bars above and below.
- The frame-drop shader is skipped on photos because of GL error 0x506 on the phone (2026-11-25).
- Music is a second, audio-only sequence with `ClampedGain`.
- Result: hard cuts, no motion, no title, no beat, letterboxing, 720p.
- FFmpeg (`ffmpeg-kit-min` 8.1.7, LGPL-3.0, MediaCodec encoders, no x264) is in the app. The owner approved it on
  2026-11-04 **only for volume, reverse and stabilize** (PRD, SPEC section 3).
- The WebView canvas (`packages/design-editor-engine`, fabric.js) is used for designs only.

### 2.6 Why it picks receipts
1. A date-only reel takes 40 photos spaced evenly across *everything* in the window. Receipts, screenshots, WhatsApp
   forwards and memes are in the window, so some land on the even spacing.
2. Nothing judges content. Clean up's verdicts cover only sharpness, exposure and copies. Screenshots are skipped
   on purpose, and a receipt is sharp and well exposed.
3. Without the search tool there is no filtering at all, because `reelQuality` reads the index.
4. Word searches use a low floor (0.20). "Dinner" or "shopping" can rank a restaurant bill above the 0.20 cut.
5. No folder or file signals are used: Screenshots, WhatsApp Documents, Download, PNG of screen size, missing camera
   EXIF.

### 2.7 Why it looks flat
Letterboxed stills, the same length each, hard cuts, no motion, no title or ending, music that ignores the beat and
stops abruptly, 720p at 30 fps.

## 3. Constraints for the redesign

- Everything on the device. No new network flow. Photos, scores and preferences never leave the phone. The only
  network use stays the existing, owner-opened Freesound panel.
- No new third-party dependency (preferred; none is needed below). Anything used must be F-Droid clean: no Play
  Services, no ML Kit, no proprietary SDK.
  - Already in the app: Media3 1.11.1 (Apache-2.0), onnxruntime-android 1.32.0 (MIT), pinned CLIP ViT-B/32 ONNX
    (MIT), optional u2netp (Apache-2.0), text-ocr / Tesseract4Android 4.9.0 (Apache-2.0), ffmpeg-kit-min (LGPL-3.0,
    scope-limited).
  - Android framework APIs: `android.media.FaceDetector`, `android.media.ExifInterface`, `MediaCodec`, `Canvas`.
- FFmpeg may not be used for reels without a new owner yes. This spec does not need it (section 5.1).
- Copy: sentence case, active voice, plain words. No emoji, no ALL-CAPS. Errors say what happened and how to fix it.
  Only `@apps-hub/ui` components and tokens.
- Nothing renders until the owner taps Make the reel. Nothing is deleted: "Remove" only leaves a photo out of the reel.

## 4. Photo selection

### 4.1 Signals (cheapest first)

| Signal | Source | Cost per photo | Needs the search tool? |
|---|---|---|---|
| Folder (`RELATIVE_PATH`, `BUCKET_DISPLAY_NAME`), MIME, width, height | MediaStore query | ~0 | no |
| Screen-sized: dimensions equal the display's (either orientation) or a common phone screen size, PNG | MediaStore + `Display.kt` metrics | ~0 | no |
| Camera original: EXIF `Make`/`Model` present, `DateTimeOriginal` present | `android.media.ExifInterface` on the content URI (no location permission; GPS is not read) | 2–5 ms | no |
| Sharpness, exposure, dHash | stored in `photo-index.bin` (`PhotoScores`) | 0 if indexed, else ~15 ms on a 512 px thumbnail | no (computed live if missing) |
| White-paper ratio: share of pixels with luma > 0.85 and saturation < 0.12 | 256 px thumbnail, pure Kotlin | ~3 ms | no |
| Colourfulness (Hasler–Süsstrunk M from rg and yb opponent channels) | same thumbnail | ~2 ms | no |
| Edge density and text-line rhythm: share of strong Sobel edges, and the periodicity of the row projection profile (text lines repeat) | same thumbnail | ~4 ms | no |
| Flat-colour share: share of pixels in the 8 most common 4-bit colours (UI screens and memes are flat) | same thumbnail | ~2 ms | no |
| CLIP zero-shot kind scores (section 4.2) | the stored vector · cached prompt vectors | ~0.05 ms | yes (index) |
| Faces: count, largest face size, face centre | `android.media.FaceDetector` on a 512 px RGB_565 bitmap, only for the top ~150 after cheap filters | 20–40 ms | no |
| Salient centre (when no face) | spectral-residual saliency on a 64x64 grey thumbnail (own FFT, pure Kotlin), or the u2netp mask if the owner already got it for cut-outs | 2 ms / 80 ms | no |
| Text density (tie-break only) | Tesseract `tessdata_fast` via `text-ocr`, at most 12 ambiguous photos per reel | 0.5–1.5 s | no |

The new pixel signals are cached in `files/reel-signals.bin`. It has the same key as the index (id, modified, size)
and is versioned so a format change means "compute again". The pixel stats run once per photo, so a second reel over
the same days is instant. Nothing is added to `photo-index.bin`, so no forced rescan.

### 4.2 CLIP zero-shot kinds
- Prompt sets live in a pure Kotlin table with a version. Their text vectors are computed once on the phone with the
  text model the search already has, then cached in `files/reel-prompts.bin`. The cache key is the model revision
  plus a hash of the prompt table.
- Negative kinds:
  - document: "a photo of a receipt", "a photo of a bill or invoice", "a scanned document", "a page of printed text",
    "a photo of a form", "a handwritten note", "a whiteboard" (no ID card: it shows a face, so portraits scored as documents);
  - screen: "a screenshot of a phone screen", "a photo of a computer screen", "a photo of a TV screen";
  - graphic: "a meme with text", "a sticker", "a chart or graph", "a QR code", "an advertisement poster".
- Positive kinds:
  - people: "a photo of people smiling", "a group photo of family and friends", "a selfie", "children playing";
  - place: "a landscape", "a city street", "a beach", "mountains", "a sunset";
  - event: "a wedding", "a birthday party", "a festive dinner", "Eid celebration", "a concert".
- Score: softmax over all prompts with CLIP's logit scale (100). `docLike` = sum of the document, screen and graphic
  probabilities. `peopleLike`, `placeLike` and `eventLike` are summed the same way.
- With words in the query, the query vector is also scored. It becomes `relevance`, normalised against the best match.

### 4.3 Hard excludes (never picked, shown as "left out" with a count)
- Folder matches `Screenshots`, `Screen recordings`, `WhatsApp Documents`, `WhatsApp Stickers`, `Download`,
  `Telegram Documents`, any folder named like `receipt|scan|document|invoice`, and the app's own output folders
  (`Pictures/Design Editor`, Nexus scan exports).
- Screen-sized PNG with no camera EXIF.
- Shorter side under 540 px (stickers, thumbnails, forwarded previews).
- `docLike` ≥ 0.60, or (paper ratio ≥ 0.45 and colourfulness < 15 and text rhythm high) when CLIP is missing. A photo
  with a face counts as a document only when text covers it, so photos left out as documents are looked at for faces.
- Clean up says blurry or dark/blown (existing rule, `isBlurry` in `core/Cleanup.kt`).
- CLIP says a screen, but only when the camera did not take the photo: a camera photo is never a screenshot.
- Any rule the owner set with "never pick" (section 4.7).
- The back-off stays. If the hard excludes leave fewer photos than the reel needs, the screen does **not** quietly
  add them back. It says "Only 5 good photos from these days. Add more days or pick photos yourself." and offers
  "Show left out photos".

### 4.4 Score (for what is left)
```
score = 1.0·relevance        (0 when the query has no words)
      + 0.8·people           (faces: min(1, count/3) blended 50/50 with peopleLike)
      + 0.5·max(placeLike, eventLike)
      + 0.5·quality          (sharpness percentile within the candidates, minus clipped-highlight share)
      + 0.3·cameraOriginal   (1 with Make/Model, 0.4 for WhatsApp Images, 0 otherwise)
      + 0.2·colourfulness    (percentile)
      − 1.5·docLike − 1.0·graphicLike     (soft, below the hard cut)
```
The weights are a starting point. They are tuned on the calibration bench (section 4.8) and kept as named constants
with tests.

### 4.5 Moments and trips (no location needed)
- **Moments:** candidates are sorted by time and split wherever the gap is more than max(3 h, 3 × the median gap).
- **Busy days:** days whose photo count is at least 2× the owner's 90-day daily median.
- **Trips:** 2 or more consecutive busy days.
- **Named windows:** Eid and Ramadan, from the existing table.
- Suggested reels: when the screen opens it shows up to 4 chips built from the last 90 days. Examples:
  "Last weekend · 46 photos", "Trip, 3 to 6 Nov · 120 photos", "Eid ul Adha 2026 · 58 photos", "This month's best".
  One tap fills the query and finds the photos. They are computed on the phone from MediaStore times only, so they
  work without the search tool.
- Location (`ACCESS_MEDIA_LOCATION` and EXIF GPS) would make "trip" exact. It is **not** in this design. If it is
  ever wanted, it is an owner decision and goes to "Later ideas".

### 4.6 Picking
1. Count: N = target length ÷ the preset's average shot length, clamped to 6–40 (section 6.2).
2. Coverage: share N across moments in proportion to √(moment size), so one busy hour cannot fill the reel. Every
   moment with a photo scoring above the median gets at least one pick.
3. Within a moment, pick greedily by maximal marginal relevance: next = argmax 0.7·score − 0.3·max cosine to the
   photos already picked (CLIP vectors). Skip a photo within 90 s of a pick whose cosine is ≥ 0.85.
4. Hero and closer: the highest-scoring people photo opens the reel (after the title). A group photo, if any, closes
   it. Everything else runs in time order.
5. Without the search tool (no CLIP): the same steps run with relevance 0, people from FaceDetector only, docLike from
   the pixel heuristics, and diversity from dHash distance plus time. A one-line notice says: "Get the photo search
   tool on the Photos tab for better picks."

### 4.7 The owner's controls
- The picks grid shows the photos in reel order with a small number on each, plus a "Left out" row:
  "7 screenshots, 5 receipts or documents, 9 blurry photos. Show". Each reason is counted under its own name.
- Tapping a pick opens a `Sheet` with:
  - **Swap**: the next 6 best photos from the same moment, one tap to swap;
  - **Remove from this reel**;
  - **Move earlier** and **Move later** (`RecordMenu`, the same pattern as the timeline);
  - **Never pick photos like this**, which opens a second step with the choices that apply:
    - "From the <folder> folder";
    - "Screenshots";
    - "Receipts and documents";
    - "Memes and stickers";
    - "Photos that look like this one". This stores the photo's int8 vector and drops any candidate with cosine ≥ 0.90.
- Tapping a left-out photo shows why ("Looks like a receipt", "Screenshot", "Blurry") and offers **Use it anyway**.
- Storage: `files/reel-prefs.json`, which holds never-folders, never-kinds, at most 200 "like this" vectors and the
  version. Validated on read; a trust boundary like `parseDraft`. "Forget my reel choices" sits at the bottom of the
  screen behind a confirm.
- Nothing is deleted or moved in the gallery. Copy says "leave out", never "delete".

### 4.8 Calibration (thresholds are measured, not guessed)
- `tools/reel-bench` is a Mac-only Python bench, like `tools/gallery-cleanup-bench`. It runs CLIP (the same pinned
  ONNX files) and the pixel heuristics on public labelled sets:
  - COCO val people, places and events;
  - SROIE / CORD receipts;
  - RVL-CDIP documents;
  - a public screenshot set;
  - a public meme set.
- Targets: at least 97% of receipts, documents and screenshots excluded; at most 3% of people, place and event photos
  wrongly excluded. The bench writes the chosen thresholds into the Kotlin constants and their tests.
- The owner's own gallery is never used for tuning outside the phone. On the phone, the acceptance check in
  section 9 is the owner's judgement.

## 5. Motion and render

### 5.1 Engine choice

| Option | What it gives | Cost | Risk | Licence |
|---|---|---|---|---|
| **A. Media3 Transformer, one sequence, pre-baked stills + time-varying effects** (recommended) | Same engine as today and the same `CompositionPlayer` preview. `MatrixTransformation.getMatrix(presentationTimeUs)` for Ken Burns. `OverlayEffect` with `BitmapOverlay` (time-varying `getOverlaySettings` and `getBitmap`) for transitions, title and outro. `RgbMatrix` (time-varying) for dips and looks. `SingleColorLut` for film looks. | M–L | Medium: GL quirks on this phone (0x506 already seen). Image items with per-frame effects must be checked in a spike. | Apache-2.0, already in |
| B. Own frame painter: Kotlin `Canvas` drawing into a `MediaCodec` input surface (`lockHardwareCanvas`), `MediaMuxer`, then a Media3 pass to add the music | Full control (any transition, real motion blur for whip). Deterministic. The same drawing code can paint a low-res preview into a `TextureView`. | L | Medium: encoder quirks, a second preview path. | none new (framework) |
| C. FFmpeg filter graph (`zoompan`, `xfade` with 40+ transitions, `eq`, `lut3d`, `fade`, `overlay`) into `h264_mediacodec` | Many ready transitions | M | High: outside the owner's FFmpeg approval. Software filtering at 1080x1920 is slow on a phone (estimate: minutes for a 30 s reel). `zoompan` jitters unless supersampled. The min build has no libfreetype, so no `drawtext`. No preview. | LGPL-3.0, already in |
| D. WebView canvas (fabric.js) recording frames | Design Editor's own text and templates | L | High: slow frame transfer over the bridge, real-time `MediaRecorder` only (WebM). | none new |

Decision:
- **A**, with frames baked in Kotlin before Media3 sees them (5.2), so the GL side only scales, moves, blends and
  tints.
- The Phase 2 spike must show A's overlay transitions render on the test phone without GL errors. If it fails, Phase 2
  switches to **B** for the picture and keeps Media3 for audio. Selection, planning, beat detection and the screen do
  not change.
- C is not used. D is used only to export a title-card design to a PNG if the owner wants Design Editor templates as
  title cards (Later idea).

### 5.2 Baking each photo (Kotlin, before render)
- Decode once at the output size times 1.25 (headroom for the Ken Burns move). Respect EXIF orientation.
- Fill modes:
  - **Smart crop (default):** a cover crop whose window centres on the face box (or the salient centre). The window
    never cuts a detected face, and faces sit on the upper third.
  - **Blurred fill:** for a photo whose aspect ratio is far from the frame (a landscape photo in 9:16 when a face would
    be lost by the crop). The photo is fitted over a box-blurred, darkened copy of itself.
- The colour look (5.7) can be baked here with a `ColorMatrixColorFilter`, which removes one GL step.
- Output goes to `cacheDir/reel/<job>/<n>.jpg` (quality 92) and is deleted when the job ends or is stopped. Nothing is
  written to the gallery except the finished reel.

### 5.3 Ken Burns, face-aware
- Each shot gets a start rectangle and an end rectangle inside the baked frame. Scale runs from 1.00 to 1.06–1.12
  (Calm, Cinematic) or 1.00 to 1.15 with a fast ease-out "punch" (Upbeat).
- The move goes toward the face cluster or salient centre (push-in). On a wide group photo it pans across the faces
  in a left-to-right reading order.
- Directions alternate between shots, and two shots in a row never move the same way.
- Easing: cubic ease-in-out (Calm, Cinematic), exponential ease-out (Upbeat).
- Constraints, checked in pure code with tests: the rectangle never leaves the image; no face is closer than 4% to a
  frame edge at any time; the speed stays under 6% of the frame width per second (Calm) so it never looks shaky.
- Engine: `MatrixTransformation` per item. Cost S. Risk low (a single matrix per frame).

### 5.4 Transitions

| Transition | How (engine A) | Presets | Cost | Risk |
|---|---|---|---|---|
| Hard cut on beat | sequence boundary | Upbeat | 0 | none |
| Dip to black or white | time-varying `RgbMatrix` on the last and first 6–10 frames of the two shots | Calm, Cinematic | S | low |
| Crossfade | during the last T ms of shot i, a `BitmapOverlay` of shot i+1's first baked frame fades alpha 0→1. Shot i+1 starts on exactly that frame and holds still for T, then its Ken Burns move starts. | Calm, Cinematic | M | medium (overlay on image items; spike) |
| Slide (left, up) | the same overlay, anchored from off-screen to the centre with an ease-out | Upbeat | S once crossfade works | medium |
| Zoom through | the overlay scales 1.3→1.0 with alpha 0→1, and shot i's matrix scales up | Upbeat, Cinematic | S | medium |
| Whip pan | a 160–220 ms slide. The overlay bitmap swaps to a pre-blurred copy (horizontal box blur baked in 5.2) for the middle frames, and a 2-frame brightness lift hides the seam | Upbeat | M | medium–high (looks cheap if mistimed; engine B does it properly) |

- The planner never repeats the same transition twice in a row. It uses at most 3 kinds per reel, so the reel reads
  as styled rather than random.
- In beat mode the transition's midpoint lands on a beat (section 5.5).

### 5.5 Beat detection on the phone (no new library)
- Decode with the existing `MediaExtractor`/`MediaCodec` path in `Waveform.kt`. Down-mix to mono and resample to
  11,025 Hz over the first 180 s.
- Onset strength: STFT (1024 window, 256 hop, Hann). Log-magnitude spectral flux, half-wave rectified, summed over
  bins, then high-pass filtered and normalised. The radix-2 FFT is about 40 lines of Kotlin.
- Tempo: autocorrelation of the onset envelope over lags for 60–180 BPM, weighted by a log-Gaussian prior centred at
  120 BPM. Octave errors are settled by comparing the peaks at 2× and ½×.
- Beats: dynamic-programming beat tracker (onset score plus a log-Gaussian penalty on the gap from the tempo period).
  Bar starts: the phase of 4-beat groups that holds the most onset energy.
- Confidence: autocorrelation peak prominence. Below the threshold (ambient or spoken audio), the reel uses the
  preset's fixed shot lengths and says "This song has no steady beat, so photos change at an even pace."
- Song start: the default is the start of the loudest 30 s window (RMS), snapped back to a bar start. The owner can
  pick "From the start". Fade in 0.4 s, fade out 1.5 s, done with a small `BaseAudioProcessor` in the same pattern as
  `ClampedGain`.
- Cost: decoding a 3-minute MP3 takes about 1 s, analysis well under 1 s. Results are cached by song URI plus size plus
  modified time.
- Pure Kotlin core (`core/Beats.kt`), JVM-tested in the cloud.

### 5.6 Cutting to the beat (pure TS planner)
- Each preset has shot lengths in beats: Calm 4 or 8; Cinematic 4; Upbeat 1 or 2, with a 4 on the hero shot.
  A minimum seconds value keeps every shot ≥ 0.6 s even at 180 BPM.
- The reel length snaps to whole bars nearest to the chosen length. The last shot ends on a bar start, with the
  music's fade-out aligned to it.
- Beat times are quantised to output frames. The error is at most 17 ms at 60 fps and 33 ms at 30 fps, both inside
  what people notice.
- Planner: `planReel(picks, beats | null, preset, length, size)` in `packages/media-core/src/reel-plan.ts`, returning
  a `ReelPlan` (section 7).

### 5.7 Colour looks
- **Natural:** no change.
- **Warm:** colour matrix, +6% red and −4% blue, slight lift.
- **Vivid:** saturation 1.2 and contrast 1.08.
- **Film:** a 17-point `.cube` LUT, own-made teal-orange, shipped as a 30 KB asset and authored in code so there is
  no licence question.
- **Mono:** luminance matrix.
- Applied by baking (5.2) or `RgbMatrix`/`SingleColorLut`. Cost S. Risk low.

### 5.8 Title card and outro
- Title: the first 1.5–2.5 s. The hero photo is blurred and darkened 30% under a title and a date line, for example
  "Beach trip" and "3 to 6 Nov 2026". The title comes from the query words or the moment name, and the owner can edit
  it in a `Field`.
- Text is drawn with Android `Canvas` into a bitmap and shown through `BitmapOverlay`, with fade and rise over
  12 frames.
- Fonts: the OFL fonts already vendored in `packages/design-editor-engine/vendor/fonts`. Atkinson Hyperlegible Next
  for Calm and Upbeat, the phone's own serif for Cinematic, Noto Naskh Arabic when the title has Arabic script (Urdu
  titles work). Decided (owner, 2026-12-03): Cinematic keeps the phone's serif and no font file (Playfair Display or
  another) is added.
- Outro: the last 1.5 s fades to black, with an optional short line (empty by default). No watermark, no
  app name.
- Either can be switched off.

### 5.9 Size, frame rate, quality
- Aspect choices: Reel 9:16 (1080x1920, the default), Post 4:5 (1080x1350), Square 1:1 (1080x1080), Wide 16:9
  (1920x1080).
- Frame rate: 30 (Calm, Cinematic) or 60 ("Smooth", the Upbeat default), chosen by the preset and shown in a
  `Segmented` "Smoothness".
- Bitrate: bpp 0.10, which gives about 6.2 Mbps at 1080x1920 30 fps and 12.4 Mbps at 60 fps.
- "Smaller file for WhatsApp" uses the existing size ladder (`budget.ts walkLadder`) to fit 16 MB, at 720 px if
  needed.
- H.264 stays the default. HEVC is used only where the existing encoder probe says the hardware supports it.
- The reel gets its own plan type, so `QUALITY_PRESETS.medium`'s 30 fps cap no longer applies to reels.

## 6. The screen

### 6.1 Flow (one screen, three steps, all `@apps-hub/ui`)
1. **What:**
   - suggested reel chips (`Pill` buttons);
   - the query `Field`;
   - Find photos.
2. **Photos:**
   - the picks grid in reel order;
   - "Left out: N" `Row` with Show;
   - Shuffle picks, which runs MMR with a new seed;
   - the tap-a-photo `Sheet` (section 4.7).
3. **Style:**
   - Preset `Segmented`: Calm, Upbeat, Cinematic;
   - Length `Segmented`: 15 s, 30 s, 60 s, and "Fit photos", which uses each preset's average shot length;
   - Song `Row`, with "Music from this phone" and Free songs (unchanged), plus "Start at the best part" or "From the
     start";
   - Look `Segmented`;
   - Size `Segmented`;
   - Title `Field` with a switch;
   - a **Preview** `CompositionView` showing the exact plan at preview size, with Play/Pause. It reuses the component
     Make a video already uses.

Then:
- **Make the reel:** queues the job. The screen shows `Progress` with "Making your reel: preparing photos" (the bake
  step reports per photo), then "Making your reel: 45%" from the Transformer, and a **Stop** button that calls the
  existing `DesignMedia.cancel`.
- When done: Play, Share (system share sheet), Send it with Deputy and Send to Nexus (both unchanged), and "Make
  another version", which keeps the photos and changes the preset.

### 6.2 Presets

| | Calm | Upbeat | Cinematic |
|---|---|---|---|
| Average shot | 3.5 s (4–8 beats) | 1.0 s (1–2 beats) | 2.5 s (4 beats) |
| Ken Burns | slow push, 1.00→1.08 | punch zoom, 1.00→1.15, fast ease-out | slow push to faces, 1.00→1.10 |
| Transitions | crossfade, slow zoom through | cut on beat, slide, zoom, whip | crossfade, zoom through |
| Look | Warm | Vivid | Film |
| Frame rate | 30 | 60 | 30 |
| Title font | Atkinson Hyperlegible Next | Atkinson Hyperlegible Next Bold | The phone's own serif (decided 2026-12-03) |

### 6.3 Copy (examples, sentence case)
- "Only 5 good photos from these days. Add more days or pick photos yourself."
- "Left out 7 screenshots, 5 receipts or documents and 9 blurry photos."
- "Looks like a receipt." / "Screenshot." / "Blurry."
- "This song has no steady beat, so photos change at an even pace."
- "The preview couldn't play. The reel can still be made." (with a storyboard of thumbnails as the fallback)
- "Making your reel stopped. Nothing was saved."

## 7. Plan format and module boundaries

- `packages/media-core` (pure TS, node tests):
  - `reel-score.ts`: score, hard excludes, prefs parsing;
  - `reel-moments.ts`: moments, busy days, trips, suggested chips;
  - `reel-pick.ts`: coverage, MMR, ordering;
  - `reel-plan.ts`: the beat grid to shots and transitions, the `ReelPlan`.
  - The existing `parseReelQuery` and `windowText` stay.
- Kotlin pure core (`core/`, JVM tests in the cloud):
  - `ReelSignals.kt`: paper, colourfulness, edges, text rhythm, flat colour, screen-size;
  - `ReelPrompts.kt`: prompt table and the softmax;
  - `Saliency.kt`, `Beats.kt` and `Fft.kt`;
  - `KenBurns.kt`: rectangle maths and constraints;
  - `ReelPlanDecode`: the trust boundary that checks every field, like `decodePlan`.
- Kotlin Android: `ReelCandidates` (MediaStore, EXIF, FaceDetector, signal cache), `ReelBaker`,
  `ReelBuilder` (Composition with effects, shared by the preview and the export), `ReelRunner` (a queue tool `reel`).
- `ReelPlan` (JSON, `version: 1`):
  - `width`, `height`, `fps`, `videoBps`;
  - `shots[]`: `uri`, `durUs`, `fill` (crop rectangle or blurred fill), `from` and `to` rectangles, `ease`;
  - `transitions[]`: `afterShot`, `kind`, `durUs`, `color?`;
  - `look`;
  - `title?` (`text`, `sub`, `font`, `durUs`) and `outro?`;
  - `music?` (`uri`, `inS`, `outS`, `fadeInS`, `fadeOutS`, `volume`);
  - `plannedBytes`.
- Limits, checked in both TS and Kotlin: at most 40 shots, at most 180 s, every rectangle inside 0..1, durations
  ≥ 0.4 s, total ≤ `MAX_TOTAL_S`.
- Old `compose` plans and Make a video are untouched.

## 8. Works with the other apps

- **Gives:**
  - a finished reel, which already goes to Deputy through "Send it with Deputy" (PROPOSE_TASK draft, owner's Start tap,
    unchanged gate);
  - the chosen photos, which already go to Nexus through "Send to Nexus" (Nexus asks before adding).
  - No new signal or share. The `health` row stays as it is.
- **Could use:**
  - Inflow's "Coming up" event titles (for example a wedding on 12 Nov) to name a moment and suggest a reel the day
    after. This needs a new read-only Inflow share and an Inflow switch, so it is not built here.
  - Deputy's `make_video` agent tool (`VideoMaker.kt`) could hand its photos to this reel engine through a
    screen-showing action instead of its own encoder, so there is one video maker.
- **Channel:** no change now. Design Editor already serves `health` behind `com.haroon.permission.AUTOPILOT`. The reel
  adds no share or action, because every useful link above needs another app's switch and the owner's say first.
- **Privacy rules kept:**
  - photos, CLIP scores, faces and preferences stay in Design Editor's private folder and never cross;
  - no AI service is called (CLIP runs on the phone);
  - the queue notification shows only "Making your reel" and a percentage (titles only on the lock screen);
  - nothing starts without the owner's tap;
  - nothing involves OTPs, Strongroom or Inflow items.
- **Questions for the owner (best two):**
  1. Should Inflow's event names suggest a reel ("Ali's wedding, 12 Nov · 84 photos")?
  2. Should Deputy's "make a video from my photos" use this engine?
- Both are added to "Later ideas" in the Autopilot design when this is built.

## 9. Phased build plan (Waves 24 onward)

Verification key: **cloud** = this container (node tests for media-core, `tools/jvmcheck/run.sh` for pure Kotlin,
`gate.sh` compile check, typecheck); **Mac** = Gradle gates in AGENTS.md; **phone** = Store build on the test phone,
under the coord device claim.

### Phase 1: right photos, filled frame, preview (Wave 24a; cost M–L)
- Build:
  - signals and cache;
  - CLIP prompt kinds;
  - FaceDetector;
  - hard excludes, score, moments, coverage and MMR;
  - picks grid with Swap, Remove, Move, Never pick, Left out and Use it anyway;
  - suggested chips;
  - smart-crop baking (no motion yet);
  - preview through `CompositionView`;
  - Stop on the reel screen;
  - output 1080x1920 at 30 fps.
- Acceptance:
  - P1-1 (cloud): `reel-score` tests. A fixture set of 200 synthetic signal rows (receipts, screenshots, memes,
    people, places) gives 0 document, screen or graphic rows in the picks for every query shape (date only, words
    only, both).
  - P1-2 (cloud): coverage puts at least one pick in every moment that holds a photo above the median. No two picks
    within 90 s have cosine ≥ 0.85.
  - P1-3 (cloud, JVM): `ReelSignals` on generated bitmaps behaves as expected:
    - white page with black text rows: paper ≥ 0.6 and rhythm high;
    - colour gradient: paper < 0.1 and colourfulness > 30;
    - flat UI mock: flat ≥ 0.7.
  - P1-4 (cloud): `reel-prefs.json` parsing rejects bad shapes. More than 200 "like this" vectors are trimmed oldest
    first.
  - P1-5 (cloud): the planned output is 1080x1920. A landscape source gets a cover crop that contains the face box
    (rectangle maths test).
  - P1-6 (phone): on the owner's gallery, for "last weekend", "this month", "Eid ul Adha 2026", one trip and "family",
    at most 1 receipt, document, screenshot or meme appears across all five sets of picks. Every left-out count
    matches the "Show" list.
  - P1-7 (phone): the preview plays within 2 s of opening Style. Stop ends a render within 2 s and leaves no file.
  - P1-8 (phone): with the search tool absent, a date-only reel still drops Screenshots-folder and screen-sized
    images.

### Phase 2: motion, transitions spike, titles, looks (Wave 24b; cost L)
- Spike first, half a day: one Media3 composition of 3 image items with a `MatrixTransformation` Ken Burns move and a
  `BitmapOverlay` crossfade, exported and previewed on the phone.
- Pass: no GL error, the export matches the preview, and 1080x1920 at 60 fps renders a 20 s test at ≥ 1× realtime.
  Fail: switch the picture to engine B and record the decision in the handoff.
- Build: `KenBurns.kt`, dips, crossfade, slide, zoom, title and outro, looks, presets without beat (fixed shot
  lengths), aspect and frame-rate choices, music start (loudest window), fades, the WhatsApp size option.
- Acceptance:
  - P2-1 (cloud, JVM): Ken Burns rectangles stay inside the image and keep faces ≥ 4% from the edges in every frame,
    for 500 random photo sizes and face boxes (property test).
  - P2-2 (cloud): `ReelPlan` round-trips TS to JSON to the Kotlin decoder. The decoder refuses every out-of-range
    field (fuzz). No two adjacent transitions are the same kind. Each reel uses at most 3 kinds.
  - P2-3 (cloud): the fade processor ramps linearly and clamps (a unit test on PCM buffers).
  - P2-4 (phone): a 30 s Calm reel and a 30 s Upbeat reel render without error. They play in the gallery and in
    WhatsApp. No black bars in Smart crop. The title is readable in light and dark photos.
  - P2-5 (phone): render time for a 30 s reel at 1080x1920 is ≤ 60 s at 30 fps and ≤ 120 s at 60 fps. The phone does
    not reach thermal "severe".
  - P2-6 (phone): the preview and the export look the same (side-by-side on 3 transitions).

### Phase 3: beat sync (Wave 25; cost M)
- Build: `Fft.kt` and `Beats.kt`, the beat cache, the beat-based planner, phrase-length snap, whip pan, the "no steady
  beat" fallback.
- Acceptance:
  - P3-1 (cloud, JVM): on synthetic click tracks at 70, 100, 128 and 174 BPM (with noise and swing), tempo comes out
    within 2% (octave errors counted as wrong), and ≥ 95% of beats within 30 ms.
  - P3-2 (cloud): on 5 short CC0 loops stored as test fixtures, beats match hand-labelled times within 50 ms for ≥ 90%
    of beats. Fixtures are under 1 MB in total; licence noted.
  - P3-3 (cloud): `planReel` puts every cut or transition midpoint on a beat (± one frame). The last shot ends on a bar
    start. Every shot is ≥ 0.6 s.
  - P3-4 (phone): the owner watches 3 Upbeat reels with different songs and says the cuts feel on the beat. A
    spoken-word file falls back with the notice.

### Phase 4: polish (Wave 25 or 26; cost S–M)
- "Make another version" (same photos, new preset).
- Storyboard fallback when the preview fails.
- Swap suggestions learn from removals within the session.
- Accessibility labels for every tile (photo number, why it was picked).
- The time from Find photos to the picks shown on a 3,000-photo month is ≤ 4 s once the signals are cached, and
  ≤ 25 s the first time, with progress.
- Release notes and an AGENTS.md line for the new behaviour.

## 10. Risks and open questions
- **GL errors on image items with effects** (seen once already). Mitigations: frames baked on the CPU, a spike first,
  engine B as the fallback.
- **CLIP false positives** (a family photo at a restaurant table with a bill in view). Mitigations: the docLike cut is
  calibrated, a people signal raises the bar for exclusion (faces ≥ 1 and docLike < 0.8 → soft penalty only), and
  "Use it anyway" is always one tap away.
- **FaceDetector** is old and frontal-only. It is used only for framing and as a soft people score, never to exclude.
- **Battery and heat:** the bake and render reuse the index runner's pause on heat and low battery, and the
  foreground service already shows progress.
- **Owner questions:**
  - (a) Keep FFmpeg out of reels? Recommended: yes, keep it out.
  - (b) Allow optional photo location for trips? Recommended: not now.
  - (c) Ship 5 or 6 CC0 songs inside the app (about 10 MB) so a reel has good music with no Freesound key?
    Decided (owner, 2026-12-03): no songs are bundled. **Changed by the owner on 2026-12-27:** six CC0 songs are bundled
    (15.3 MB), two for each style, taken in turn; `apps/design-editor-mobile/assets/songs/LICENSES.md` holds author, page,
    licence and hash. A song shorter than the reel starts again. Freesound, a song from the phone and no music all stay.
  - (e) A serif font file for Cinematic titles? Decided (owner, 2026-12-03): no; the phone's own serif stays.
  - (d) Default to 60 fps for Upbeat? Recommended: yes.
