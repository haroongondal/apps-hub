# Product requirements: Design Editor media tools and the mobile Design Editor

Written 2026-10-31. Inputs: `docs/design-editor/RESEARCH.md` (facts, sources, verified vs
assumed) and the owner's decisions of 2026-10-30 (handoff `docs/handoffs/design-editor-media.md`).
Architecture, contracts and phases are in `docs/design-editor/SPEC.md`.

## 1. Product vision

Design Editor becomes the owner's one offline place for visual work on both devices. Next to the
canvas it gets **Media tools**: compress a video to fit a size limit, clip without re-encoding,
pull out audio tracks, make a GIF and convert formats, many files at a time, with no watermark,
upload, account or subscription.

- **Mac:** the existing Electron Design Editor (`apps/design-editor`) gains a Media tools window.
  FFmpeg does the work in the main process.
- **Android:** a new mobile Design Editor (`apps/design-editor-mobile`, `com.haroon.designeditor`)
  installed only through the private Store. It runs the same canvas as the Mac in a WebView and
  the media tools as native jobs on the phone's hardware encoders.
- **iOS:** later and optional, once there is a paid Apple developer account.

It replaces paid tools that gate exactly these jobs (RESEARCH §14): CapCut ($9.99–19.99/month),
Canva Pro ($15–18/month; free Canva asks for an upgrade even to export a video at 480p), and
subscription compressor apps. Premiere Rush, once a candidate, is discontinued.

## 2. Problem statement

**Who:** the owner, on a Redmi Note 14 Pro 4G (Android 16, HyperOS, 8 GB RAM) and an Apple
Silicon Mac. They share clips on Discord and by email and make social graphics.

**Problem:**

- Sharing a phone video often fails on size: Discord's free limit is 20 MB, Gmail and Outlook.com
  25 MB including encoding overhead (RESEARCH §6.1). A one-minute 1080p phone clip is about
  100–130 MB.
- Tools that fix this want a subscription, add a watermark, upload the file or cap the export.
  The FOSS Android compressor closest to the need (Compressor) misses the target on MediaTek
  phones and doesn't retry (RESEARCH §6.4).
- Clipping, audio extraction and GIF making each need a different app, most with ads.
- The Design Editor exists only on the Mac.

**Why it hurts:** each share turns into trial and error with file sizes, or a paid tool.

**Evidence:** RESEARCH §4–§6 show every job can run offline on both devices with FOSS code and
hardware encoders; §6.6 works the numbers for a one-minute clip into 20 MB (720p30 H.264 at
2.24 Mbit/s, or 1080p30 HEVC).

## 3. Jobs

| Job | Example | Where |
| --- | --- | --- |
| Fit a size limit | "Get this 1-minute clip under 20 MB for Discord" | Mac, phone |
| Shrink by quality | "Make this 4K clip a reasonable 1080p file" | Mac, phone |
| Clip without quality loss | "Keep 0:13 to 0:43" | Mac, phone |
| Pull out audio | "Save both audio tracks of this film as separate files" | Mac, phone |
| Make a GIF | "Turn these 6 seconds into a GIF under 10 MB" | Mac, phone |
| Convert | "MKV to MP4", "this to M4A", "this to MP3" (MP3 on Mac only) | Mac, phone |
| Batch | "Do the same to these 12 clips and let me lock the phone" | Mac, phone |
| Design on the phone | "Fix the text on yesterday's poster and export a PNG" | Phone (new), Mac (today) |

## 4. Decisions already made

| Decision | Choice | Source |
| --- | --- | --- |
| Host | Design Editor on Mac and Android, not a standalone app | Owner, 2026-10-30 |
| Platforms | Mac (Electron, existing) and Android (new Store app) first; iOS last and optional | Owner, 2026-10-30 |
| Android app | `apps/design-editor-mobile`, `com.haroon.designeditor`, release id `design-editor`, brand `design` | Coordinator, 2026-10-30 |
| Canvas on Android | The Mac editor page moves into `packages/design-editor-engine` and runs in a WebView, as PDF Editor does | Coordinator; RESEARCH §12 |
| Media UI on Android | React Native screens beside the canvas WebView, never inside it | Coordinator; RESEARCH §12 (40 MB bridge stall) |
| Shared logic | `packages/media-core`, pure TypeScript, used by both shells | Coordinator; RESEARCH §2.4 |
| Android media engine | Media3 Transformer + `MediaExtractor`/`MediaMuxer` + a Kotlin GIF encoder; no FFmpeg in v1 | RESEARCH §4.4 |
| Mac media engine | Pinned static FFmpeg + FFprobe (arm64) run from the main process; x264 two-pass for target size, VideoToolbox otherwise | RESEARCH §5 |
| Target size | Encode, measure, retry (at most 3 tries); never deliver above the target | RESEARCH §6.5 |
| Background on Android | Kotlin `mediaProcessing` foreground service owning a sequential queue | RESEARCH §9.1 |
| Distribution | Android through the private Store only, never `adb install`; Mac built locally | AGENTS.md, memory |
| Name | No new app name; the feature is "Media tools" ("SnapCompress" collides) | RESEARCH §15 |
| Design with AI | The one online feature: a prompt sent to Groq's API (`openai/gpt-oss-120b`) or Gemini's (`gemini-3.5-flash-lite`), both OpenAI-compatible chat with one tool, builds an editable page from the editor's own objects. Only the prompt and the page size are sent; the page never sees a key. On the Mac the owner saves several keys, Groq and Gemini mixed (a key's prefix, `gsk_` or `AIza`, picks its service); a key the service refuses or that is at its limit hands over to the next one. On the phone the request goes through AI hub only (no key in the app, no key screen); the hub sends it to Groq or Gemini, whichever AI hub uses for chat; if AI hub is missing, too old, not allowed or has no key, the app says so and a button opens the Store or AI hub Keys an older build saved on the phone are deleted only after AI hub has returned a real reply to a Design with AI request there (never on the hub merely answering, never on a hub error) (owner decision, 2026-11-24). Everything else stays offline. Images are not generated. Provider changed from Anthropic to Groq by the owner, 2026-11-19; Gemini and several keys added 2026-11-19 | Owner, 2026-11-18; `docs/superpowers/specs/2026-11-18-design-editor-ai-layout-design.md` |

## 5. Requirements

### Functional requirements (FR)

- **FR-1: Open Media tools.**
  - Mac: a "Media Tools…" item in the File menu (⇧⌘M) and a rail button open the Media tools
    window. The canvas window stays as it is.
  - Android: a Media tab beside the Designs tab.
- **FR-2: Pick inputs.** Several videos or audio files at once. Mac: the system Open dialog.
  Android: the system document picker (video and audio), with no copy of the file. Each input
  shows its name, size, duration, resolution, frame rate, video codec and audio tracks
  (codec, channels, language).
- **FR-3: Compress to a size.**
  - Presets: Discord (20 MB), Discord Nitro Basic (50 MB), Email (18 MB, see Q3), WhatsApp
    (16 MB, the owner's choice on 2026-10-31; see Q4) and a custom size. Presets use decimal
    megabytes.
  - Before encoding, the plan shows the resolution, frame rate, codec and expected size. If the
    target is impossible, the tool says so before encoding and names the longest duration that
    would fit.
  - At most three encodes per file. A file above the target is never delivered; after the third
    try the job fails with "Couldn't fit under N MB".
  - Codec: H.264 by default; HEVC as an option ("smaller, may not play everywhere"), remembered.
- **FR-4: Compress by quality.** Three presets (High: source resolution; Medium: up to 1080p
  30 fps; Small: up to 720p 30 fps). The Mac uses VideoToolbox's quality setting; the phone
  sets a bitrate from the resolution, since Media3 offers no quality mode.
- **FR-5: Clip.**
  - Lossless (default): the start snaps to the keyframe at or before the chosen time, shown
    before export ("Starts at 0:12.4, the nearest keyframe before 0:13.0"). Every video and
    audio track is kept. No re-encode.
  - Exact: re-encodes, so the cut lands on the chosen frame.
  - One segment per job in v1.
- **FR-6: Extract audio.** List the audio tracks; extract the selected ones (default all), one
  file per track. The track is copied when its codec has a container on that platform
  (RESEARCH §8.2); otherwise it is converted to AAC and the result says so.
- **FR-7: Make a GIF.** Start and end, width (default 480 px), frame rate (default 12 fps) and an
  optional "fit under N MB". Warn above 15 s; refuse above 60 s.
- **FR-8: Convert.**
  - Mac: video to MP4 (H.264 or HEVC), MOV, MKV or WebM; audio to M4A, MP3, Opus, FLAC or WAV;
    change container without re-encoding when the codecs allow it.
  - Android: video to MP4 (H.264 or HEVC); audio to M4A; change container to MP4 without
    re-encoding when the codecs allow it.
  - Mac, added 2026-11-03 (B2.1): "Without sound" on a video convert drops every audio track,
    with no re-encode when the video codec fits.
- **Still frame (Mac, added 2026-11-03, B2.1):** one PNG or JPEG at a chosen time, written as
  `<name> (frame).png`. A still image is not an animated image, so PRD §8 does not cover it.
- **Volume, reverse and stabilize (Mac, added 2026-11-03 by the owner's yes, B2.2):**
  - Volume: normalize the sound to -23 LUFS (two-pass loudnorm) or change it by -20 to +20 dB. The picture is copied when it fits MP4, else re-encoded to H.264.
  - Reverse: the picture and, by default, the sound run backwards. Clips up to 10 s, at 1920×1080 or below.
  - Stabilize: FFmpeg's `deshake` at three levels (Minimum cut, Recommended, Most stable). Edges are mirrored, so the frame keeps its size.
- **Shrink an image (Mac and Android, added 2026-11-18):** lossless, so every pixel stays identical.
  PNG is unfiltered, re-filtered per row and deflated at level 9, and drops text, EXIF and timestamp
  chunks (colour, transparency and print-size chunks stay). JPEG keeps its picture data byte for byte
  and drops GPS, camera, thumbnail and XMP data; rotation and the colour profile stay. Written as
  `<name> (lossless).png|jpg`. Mac needs no FFmpeg. A file that cannot shrink fails with "already as
  small as it can get". Animated PNG is refused, and a JPEG with a gain map or second picture after its
  end marker is left alone. WebP, HEIC, GIF and TIFF are not covered, and JPEG Huffman re-optimisation
  is not done. Android: a Kotlin port (`ImageOptimizer`) runs as an `ImageRunner` in the media queue,
  reads the original read-only and saves to `Pictures/Design Editor`; the Media tab lists it as
  "Shrink an image". Images over about 96 MB decoded are refused.
- **FR-9: Batch queue.**
  - The same settings apply to every selected file; each file is one job.
  - Jobs run one at a time, with progress per job and for the batch.
  - Cancel one job or all. Failed jobs show the reason and "Try again".
  - Android: the batch continues with the app in the background or swiped away, the phone locked,
    with a progress notification ("Compressing 2 of 5, 43%") carrying a Cancel action, and a
    summary notification at the end.
  - Mac: the batch continues with the Media tools window closed; quitting asks first.
  - Android, owner's requirement 2026-11-04: the Queue screen shows at most five jobs (the running
    one first, then the waiting ones, then the newest finished or failed). When there are more, a
    "See all" row opens a separate screen with every job. "Clear queue" empties the list: it asks
    first when a job is running or waiting, and then stops them; it never deletes an output file.
- **FR-10: Results.**
  - The original is never changed. Outputs go to `Movies`, `Music` or `Pictures` under
    "Design Editor" on Android, and to a folder the user picks on the Mac.
  - Names: `<name> (compressed).mp4`, `<name> (clip).mp4`, `<name> (audio 2 fra).m4a`,
    `<name>.gif`, `<name> (converted).mkv`; a number is added if the name exists.
  - Location metadata is not copied to outputs (Q10).
  - Each result offers Share and Open on Android; Show in Finder and Open on the Mac.
- **FR-11: Mobile Design Editor.**
  - The same editor as the Mac: templates, elements, text, uploads, brand kit, magic resize,
    background remover, image adjustments, layers, undo and redo, downloads (PNG, transparent
    PNG, JPG, SVG, PDF at 1×, 2×, 3×), open and save design files, autosave.
  - Usable by touch: tap to select, drag to move, handles at least 44 px, pinch to zoom,
    two fingers to pan, a bottom toolbar instead of the Mac menus.
  - Design files (`.json`) open on either device.
- **FR-13: Plain words (owner's requirement 2026-11-04).** A person who has never heard of a codec
  can use every screen. A release build shows no engineering information: no phase, spike or lab
  names, no job ids, no codec, bitrate, encoder or keyframe words, no byte counts of a plan against
  its result, no attempt counters, no storage paths or API names. Sizes are in MB, times are
  m:ss, tool names say what they do ("Make smaller", "Trim", "Get the sound", "Make a GIF",
  "Change format"). Failures say what happened and what to do. The debug Media lab stays in debug
  builds only. The same rule covers the editor page's own copy on the phone (it was written for the
  Mac: no "click", "right-click", "double-click" or "this Mac").
- **FR-14: Timeline strip (owner's request 2026-11-05).** Wherever a person picks a part of a video
  (Trim, Make a GIF, Save a picture) the media is shown as a horizontal strip: a filmstrip with the
  sound's waveform under it and a time ruler. The strip scrolls under a fixed playhead (drag to move
  along the video), the start and end are handles at the ends of the kept part (drag to move them,
  or "Start here" and "End here" at the playhead), and zoom is a pinch or "Zoom in" and "Zoom out".
  A still of the picture under the playhead shows above the strip. The typed times stay for exact
  values. The full multi-track "Make a video" screen (video, sound, music, text) is built on the
  same strip in later stages: `docs/superpowers/specs/2026-11-05-timeline-editor-design.md`.
- **FR-15: Make a video, stage 2 (video track only; owner reviewed the plan 2026-11-06).** A "Make a
  video" row on the Media tab opens one screen: a preview that plays the result, Play or Pause, a strip
  with one block per clip (tap to choose a clip), and buttons: Add clips, Cut here, Start here and End
  here (the clip under the line), Earlier and Later (the chosen clip), Delete clip and Save video. Save
  queues one MP4 ("My video.mp4" in Movies) at the medium quality; the first clip sets the picture shape
  and others fit inside it with black bars. Up to 20 clips and 10 minutes. The project is kept on the
  phone and comes back when the screen opens; a clip whose file cannot be opened any more is removed
  with a note. Not in this stage: sound tracks and music (stage 3), text (stage 4), drag handles on
  clips, drag to reorder, undo, transitions, speed. Plan: `docs/superpowers/plans/2026-11-06-make-a-video-stage-2.md`.
- **FR-16: Make a video, stage 3 (sound; built 2026-11-06, not yet checked on a phone).** Each clip's own
  sound has a volume: Mute, Quiet (half), Normal or Loud (one and a half times), set in a "Sound" group
  for the chosen clip; a clip with no sound says so. Music comes from sound files on the phone (never
  from the network): Add music starts a piece at the line, cut to the room left before the next piece or
  the video's end; pieces sit in one row under the clips, never overlap, at most 5. With a piece chosen,
  Start here and End here trim it, Move here moves its start to the line (it may then run past the end),
  Delete music removes it, and the Sound group sets its volume. The saved video stops at the video's end,
  so music never makes it longer; music left after the end by a shorter video is named in a note with a
  button to remove it. Loud stops at full scale rather than distorting. A music file that cannot be opened any more is removed with the clips' note. Not in this
  stage: fades, lowering the music under speech, voice-over, a built-in sound library, dragging music.
  Plan: `docs/superpowers/plans/2026-11-06-make-a-video-stage-3-sound.md`.
- **FR-12: Setup on Android.** Ask for notification permission before the first batch. If the
  Phase 1 spike shows HyperOS kills swiped batches, show a one-time note with a button to the
  app's battery settings.

### Non-functional requirements (NFR)

Numbers marked "assumed" in RESEARCH become firm once Phases 1 and 2 measure them.

- **NFR-1 (Speed, phone):** for a 60 s 1080p30 clip, a compress attempt takes 45 s or less, a
  lossless clip 5 s or less, audio extraction 3 s or less; a 10 s GIF at 480 px and 12 fps takes
  20 s or less.
- **NFR-2 (Speed, Mac):** for the same clip, target-size compression (two passes) takes 60 s or
  less; a VideoToolbox re-encode 10 s or less.
- **NFR-3 (Accuracy):** every delivered target-size output is at or under the target; at least
  90% of the test clips (§7) fit within three tries; the median output uses at least 85% of the
  target.
- **NFR-4 (Privacy):** no network use by media jobs, no telemetry, no crash reporting, no
  third-party SDK. Files stay on the device.
- **NFR-5 (Resilience):** partial files are never published; a job running when the process dies
  is marked "Interrupted" and never restarts by itself; the app cleans its own leftovers on the
  next start.
- **NFR-6 (Compatibility):** Android 15+ (minSdk 35; the phone runs 16). The owner's Apple Silicon
  Mac. Inputs the phone's decoders handle: H.264, HEVC, VP9 video; anything else fails with a
  clear message.
- **NFR-7 (Size):** the Android APK (arm64 only, Q8) stays under 90 MB (PDF Editor is 83.4 MB
  universal; Media3 adds an assumed 3–5 MB).
- **NFR-8 (Licences):** FOSS only. A GPL FFmpeg binary is never committed or given to anyone
  else; it stays gitignored on the owner's Mac.
- **NFR-9 (UI):** `@apps-hub/ui` only, brand `design`; sentence case; errors say what happened
  and how to fix it; touch targets 48 dp.

### Data-safety rules (NEVER VIOLATE; each has a test)

1. **Originals are read-only.** No job opens an input for writing, and an output path is never an
   input path.
2. **Write only where allowed.** Mac: only into folders and paths the user picked in a dialog.
   Android: only the app's cache and its own `MediaStore` items. Plus the app's own private
   state (Android `filesDir/`, Mac `userData/`), such as the queue, encoder stats and autosave.
3. **Nothing above the target is delivered.**
4. **No partial file is published.** Work goes to a temporary file that is renamed or published
   only after the job succeeds.
5. **Media bytes never cross a bridge.** Only paths, URIs and small JSON go between native code,
   React Native and the WebView.
6. **Media jobs never touch the network.**

## 6. Acceptance criteria (AC)

Test clips are listed in SPEC §16.3 (the owner's own phone recordings plus a few downloaded
samples).

- **AC-1 (phone, target size):** Given a 60 s 1080p30 phone clip of 100–130 MB, when the owner
  compresses it for Discord, then the output is at most 20,000,000 bytes and at least
  15,000,000 bytes, plays in the phone's gallery, and the job takes 90 s or less including any
  retry.
- **AC-2 (impossible target):** Given a 30-minute clip and a 20 MB target, when the owner opens
  the plan, then it says the file can't fit and names about 21 minutes as the longest that would
  (RESEARCH §6.6 C), and nothing is encoded or written.
- **AC-3 (phone, lossless clip):** Given a 60 s clip with two audio tracks, when the owner clips
  0:13–0:43 losslessly, then the output starts at the keyframe the screen showed, lasts the shown
  range within 0.1 s plus one keyframe interval, keeps the video codec and both audio tracks, no
  encoder runs, and it finishes in 5 s or less.
- **AC-4 (audio):** Given a file with two AAC audio tracks, when the owner extracts audio, then
  two `.m4a` files appear whose durations match the source within 0.1 s, made without an encoder.
- **AC-5 (GIF):** Given a 10 s clip, when the owner makes a GIF at 480 px and 12 fps, then the GIF
  has 120 ± 2 frames, is 480 px wide, plays in the gallery and in Chrome, and takes 20 s or less
  on the phone; with "fit under 10 MB" it is at most 10,000,000 bytes.
- **AC-6 (background batch):** Given five clips queued for Discord, when the owner starts the
  batch, swipes the app away and locks the phone, then after 10 minutes the batch has finished or
  is still progressing; the notification showed "n of 5" with Cancel; Cancel stops the current job
  within 2 s and leaves no partial file.
- **AC-7 (interrupted):** Given a running job, when the app is force-stopped, then on the next
  start the job shows "Interrupted", no partial file is in `MediaStore` or the cache, and nothing
  restarts by itself.
- **AC-8 (time limit):** Given the `mediaProcessing` limit shortened to 60 s with
  `adb shell device_config put activity_manager media_processing_fgs_timeout_duration 60000`,
  when a batch runs past it, then the service stops within 3 s of `onTimeout`, the job shows
  "Paused: Android's time limit", and the owner can resume it from the app.
- **AC-9 (originals):** Given any job type on either platform, when it completes or fails, then
  the input's SHA-256 is unchanged.
- **AC-10 (Mac, target size):** Given the same 60 s clip on the Mac, when compressed to 20 MB, then
  the output is between 18,000,000 and 20,000,000 bytes and the job takes 60 s or less.
- **AC-11 (Mac, granted paths):** Given the renderer asks main to read an input it wasn't given or
  to write outside the chosen folder, then main refuses and writes nothing (e2e test).
- **AC-12 (Mac, quit):** Given a batch running, when the owner quits, then the app asks; on
  confirming, FFmpeg stops and no partial file remains.
- **AC-13 (mobile canvas):** Given the mobile Design Editor, when the owner opens the event invite
  template, retypes a heading, drags an element, pinch-zooms and downloads PNG at 2×, then a PNG
  of twice the page size is saved under `Pictures/Design Editor`.
- **AC-14 (design files):** Given a design saved on the Mac, when opened on the phone (and the
  reverse), then it has the same objects, text and page size.

- **AC-15 (queue of five):** Given twelve jobs in the list, when the owner opens the Queue screen,
  then exactly five rows show with the running job first, a "See all 12" row opens the full list on
  its own screen, and "Clear queue" empties the list (after a confirm while a job runs or waits)
  with every output file still in `Movies/Design Editor`.
- **AC-16 (plain words):** Given a release build, when the owner walks every screen and the editor
  page, then none shows a word from the banned list in FR-13, and the Media lab row is absent. A
  test over the screens' string literals enforces the list.

## 7. Success metrics

No telemetry: the owner reads these from the result list, the debug "Media lab" screen and the
test log in the handoff.

| Kind | Metric | Target |
| --- | --- | --- |
| Primary | Target-size jobs that fit within three tries, over the test clips | 90% or more |
| Secondary | Target-size jobs that fit on the first try | Phone: tracked; Mac: 80% or more |
| Secondary | Median seconds per job type | NFR-1, NFR-2 |
| Guardrail | Outputs delivered above the target | **0** |
| Guardrail | Originals changed | **0** |
| Guardrail | Partial files left after a failure, cancel or kill | **0** |

## 8. Out of scope for v1

- **A video timeline inside the design canvas** and **exporting designs as MP4 or animated
  images.** Later ideas, below.
- **FFmpeg on Android**, MP3, WebM and animated WebP output on the phone, AV1 output anywhere. (Exception, the owner's yes on 2026-11-04: the LGPL `ffmpeg-kit-min` 8.1.7 AAR, used only for volume, reverse and stabilize on the phone, with hardware encoders and no x264; SPEC §3.)
- Multi-segment cuts, merging, subtitles, filters, crop, speed changes. (Exception: volume, reverse and stabilize, the owner's yes on 2026-11-03; see FR-8.)
- Uploading, cloud sync, accounts.
- Play Store release; Windows or Linux builds of Design Editor.
- **iOS** until the owner has a paid Apple developer account (SPEC Phase 6, optional).

### Requested by the owner on 2026-11-04, not scheduled yet (needs a plan before any build)

These lift parts of the list above; the owner's message is the yes. They are the next session (B4.2), after Phase 4.

- **Add music and mix several sounds on one video** (a background track, more than one sound, a level per sound). Music comes from files on the phone.
- **Join clips** (PRD later idea 4), **cut a clip into pieces**, **change a video's orientation** (rotate, flip, fit to a vertical or horizontal frame).
- **Video templates in the CapCut style.** A template needs a timeline (clip slots, text, music), so it is its own designed phase. CapCut's own templates are not copied; ours are original.
- **Spotify: not possible.** Spotify's developer policy bars syncing its content with video and mixing it with other audio, its SDKs only control playback inside Spotify, and it needs a network, an account and a closed SDK (PRD NFR-4, NFR-8, AGENTS.md).

### Later ideas

1. Put a clip on a design and export the design as MP4 (needs a timeline and an encoder path from
   the canvas).
2. Animated WebP output (Mac first; libwebp on Android).
3. "Share to Design Editor" from the gallery's share sheet on Android. (Built 2026-11-23, ecosystem E3: JPEG, PNG and video, copied into the app first, an "Add to Design Editor" screen before anything is queued; see `docs/handoffs/design-editor-media.md`.)
4. Merge clips with the same codecs losslessly (LosslessCut does this).
5. A "compress PDF to fit" in PDF Editor reusing `media-core`'s presets and fit check.
6. Add music on the Mac, like the phone's Freesound panel. (A half-merged Mac version was removed on 2026-12-02; `planMusic` and the music FFmpeg arguments stay in `media-core`, tested and called by nothing.)

## 9. Risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| MediaTek encoder quirks (CBR stalls, overshoot, HEVC 1080p failures on some chips) | Failed or oversized outputs | VBR first, CBR fallback; retry rule; per-encoder correction; Phase 1 measures on the phone (RESEARCH §6.4) |
| HyperOS kills a swiped batch | Batch stops in the background | Phase 1 spike; FR-12 note; interrupted jobs are marked, not lost |
| Android's 6-hour `mediaProcessing` limit | Long batches pause | `onTimeout` handling; resume from the app (AC-8) |
| `FrameExtractor` too slow for GIFs | GIF misses NFR-1 | Phase 4 measures; fallback `MediaMetadataRetriever.getScaledFrameAtTime` |
| WebView canvas sluggish on the Mali-G57 | Poor editing on the phone | Phase 3 checks drag and zoom on the phone before the media screens |
| Third-party FFmpeg binary on the Mac | Supply-chain trust | Pinned version and SHA-256; build-from-source fallback (Q2) |
| GPL FFmpeg given away by accident | Licence obligations | Binary gitignored; About notice; NFR-8 |
| Storage: original + temp + output | Job fails on a full phone | Check free space before each job (need about 2× the planned output) |
| Developer verification (Store-wide) | Unregistered package refused | Add `com.haroon.designeditor` to the checklist in `docs/app-store.md` |

## 10. Open questions for the owner

Answered on 2026-10-31 (session S0). The answers are under "Decisions made" in
`docs/handoffs/design-editor-media.md`.

1. **Q1, default codec.** H.264 (plays everywhere) or HEVC (sharper at the same size, may not play
   in some browsers)? Recommendation: H.264, with HEVC one tap away and remembered.
2. **Q2, FFmpeg on the Mac.** Download Martin Riedl's pinned 9.0.2 static binaries (GPL, includes
   x264, signed and notarised) or build from source (LGPL without x264, or GPL with it)?
   Recommendation: the pinned download; it is GPL, which is fine while it stays on your Mac.
3. **Q3, email preset.** 18 MB (allows for base64 overhead; pending the Gmail check in Phase 4) or
   25 MB? Recommendation: 18 MB.
4. **Q4, WhatsApp preset.** Sources disagree (16, 64 or 100 MB for media; 2 GB as a document).
   Recommendation: leave it out until you check one send; "Custom" covers it.
5. **Q5, minimum Android.** 15 (one foreground service type, simpler) or 13–14 too?
   Recommendation: 15; your phone runs 16.
6. **Q6, mobile canvas scope.** Full parity with the Mac (recommended, since the engine is shared)
   or a smaller first set?
7. **Q7, clip preview on the phone.** A thumbnail strip plus "Preview in player" (no new
   dependency, recommended) or an in-app player (`expo-video`, a new dependency)?
8. **Q8, APK ABIs.** Universal (four ABIs, like the other apps, about 85 MB) or arm64 only
   (smaller)? The Store pipeline doesn't depend on ABIs: each app sets
   `reactNativeArchitectures` in its own `android/gradle.properties`. Recommendation: arm64
   only, the same answer as the PDF Editor (`docs/pdf-editor/scan/PRD.md` Q3). The phone and the
   Mac's emulator are both arm64.
9. **Q9, icon.** The mobile app needs a launcher icon in the `design` brand (purple, hue 268), as
   an SVG for `tools/icons/render-icon.mjs`. Reuse the Mac app's mark?
10. **Q10, metadata.** Drop location metadata from outputs by default? Recommendation: yes.
