# Design Editor: captions, text and speed on video

Date 2026-12-27. Addition 10. **A design only: nothing is built until the owner approves it.** The owner has decided (2026-12-27) that a
video's sound may go to Groq through AI hub to make captions, off by default. "(my call)" marks what is still open.

## What the person sees
In Make a video, under Sound, a new group **Text**: "Add captions", "Add text". A chosen clip also gets **Speed**: 0.5x, 1x, 1.5x, 2x.
1. **Add captions** opens a sheet with two choices: **Make them from the sound** and **Type them**.
2. The first time, "Make them from the sound" is off and says: "The sound of this video goes to Groq, an AI service on the internet, which
   writes down what is said. The picture and your music stay on this phone." Buttons: "Turn on and make captions" and "Type them instead".
   Nothing is sent before that tap. Later the sheet has a switch to turn it off again.
3. The captions show on the preview and as a list: the words, start and end. Tap one to fix the words, move it to the line, or delete it.
4. Style: small, medium or large; bottom, middle or top. **Save video** burns them in. **Add text** is the same with one line of words.

## With and without sending
| | From the sound (off by default) | Typed |
|---|---|---|
| Leaves the phone | The sound of the clips, only between their start and end marks, as one small file | Nothing |
| Never sent | The picture, file names, added music, muted clips, the title, the captions themselves | - |
| Needs | AI hub with a Groq key, internet, the switch on | Nothing |
| Work for the person | Check the words | Type each line and place it with "Start here" and "End here" |

## What is kept, and where
- Captions and texts: in the draft on the phone (`video-project.json`), gone with "Start new project". The switch: the app's own prefs.
- The sound file: made in the app's cache, deleted when the answer comes, fails or is stopped. AI hub keeps counts, not the sound or words.
- What Groq keeps is Groq's policy: check it and put the current wording in the sheet before building.

## What it builds on (read for this page)
- `packages/media-core/src/project.ts`: `Project` gains `texts: { id, text, startS, endS, place, size }[]` and `Clip` gains `speed`. Both
  optional and checked in `parseDraft`, so old drafts open. Splitting, trimming or moving a clip moves the captions made from it.
- `compose.ts`, `types.ts` and `core/Plans.kt`: the plan carries both, checked at the boundary as `reel` is.
- `android/ComposeBuilder.kt`: one composition for preview and export, so both match. Words are a `BitmapOverlay`, as the reel's title is
  (`ReelEffects.titleLayer`). Speed is `EditedMediaItem.Builder.setSpeed`, present in the Media3 1.11.1 this app ships.
- `ai-hub-client` `transcribe({ segments: true, language })`: sentences with times. AI hub sends it to Groq's Whisper only, with no second
  service. It gives no time for each word, so word-by-word captions are left out.
- Sound: a Media3 export with the picture removed, mono 48 kbps. Ten minutes, the longest video, is about 4 MB; the limit is 25 MB.

## What could go wrong
- **Overlays fail on this phone**, as reels did (D1). First proof on the phone: one caption on two clips. If it fails, the save stops and
  says so; it never saves a video without the captions unless the person agrees.
- **Wrong words**, most likely in Urdu, mixed speech or loud music: the list opens before saving, and the language can be chosen.
- **Long sentences**: split at 2 lines of about 32 letters, time shared by length (my call). Urdu runs right to
  left in Noto Naskh, which the editor page bundles but the video part does not yet: the font file has to be added there.
- **No internet, no key, connection lost, too busy**: a plain sentence with what to do, and "Type them instead". Never sent twice by itself.
- **Speed**: captions, music length and the video's total all follow it. The voice keeps its pitch (my call).

## How it is tested
- `node --test`: caption times through split, trim, move and speed; line splitting in English and Urdu; old and damaged drafts; and that
  with the switch off a fake AI hub is never called. JVM: the plan's checks, and which stretches of sound are taken.
- Phone: preview equals export; the sound file holds no music and is gone afterwards; Urdu and English read right over light and dark.

## Size
L: speed (S), typed text (M), captions from the sound (M). Build in that order; each is useful alone, and the first two send nothing.
Left out: word-by-word or animated captions, translation, subtitle files, captions in reels, making captions on the phone (no model yet).

## Questions only the owner can answer
1. Is Groq's current policy on keeping sound acceptable, once it is checked and shown to you?
2. Ask before every video, or once and then a switch? This page assumes once.
3. Which languages first: English and Urdu, or Arabic too?
