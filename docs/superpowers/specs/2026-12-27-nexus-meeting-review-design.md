# Nexus: one review screen after a meeting (design, not built)

Date: 2026-12-27. Status: for the owner's approval. Addition 6 of the app review. Replaces paid meeting note apps. Size: M.

## What the person sees and does

- **First screen:** after "Stop and save", or on opening a voice note longer than three minutes, one page called "Review", top to bottom:
  1. the summary, which can be edited;
  2. decisions, each playing from the moment it was said;
  3. tasks, each with who, the date and a box that is ticked to begin with. A date nobody can be sure of is a question right there;
  4. one message to send: a few lines with the decisions and who does what.
- **Main action:** "Add tasks to Inflow" for the ticked ones, with one unlock. Beside it: "Share the message".
- While AI hub works the page fills from the top and says which part it is reading. It can be left; a line in Stream brings it back.
- "Done" files it. The recording's normal page keeps everything.

## What it builds on

- Minutes: `composeMinutes` in `packages/knowledge-core/src/minutes.ts` works in parts, keeps finished parts and names a missing stretch.
  `src/nexus/minutes.ts` keeps a run going when the page is left.
- Dates: `actionDue` in `src/nexus/due.ts` and `src/nexus/pick-date.tsx`. All tasks at once: `AddAllButton` in `src/nexus/send-buttons.tsx`.
- Today this is spread over the recording's page (`app/item.tsx`, `MinutesSection`), below the language choice and above the transcript.
- The message: `minutesText` in `src/nexus/share-text.ts` gives the whole minutes as text. The short message would be built on the phone from
  the decisions and tasks, without another AI request.

## Data and what leaves the phone

- New: the edited summary, the ticks and the chosen dates are kept with the minutes (`kn_minutes`), so they survive leaving the page. Today
  a date chosen on the recording's page is forgotten when it closes.
- Nothing new leaves the phone. Making minutes already sends the transcript to Groq or Gemini through AI hub, only on the owner's tap.
- The message goes out only through Android's share sheet. Deputy could type it into a chat, with its own approval; that is a later step.

## What could go wrong

- Minutes made by themselves would send every recording without a tap. So the page starts with "Make the review", as "Make minutes" does now.
- Edits lost when minutes are made again: ask first, and keep the owner's own text.
- A 40 minute meeting takes minutes to read, since AI hub's free keys allow only so much text a minute. Show progress and allow leaving.
- The wrong person on a task: the name can be changed in place.

## How it is tested

- Unit tests: the message from decisions and tasks, ticks and dates kept through a second run, an edited summary that is not overwritten.
- On the phone: the sample meeting (3 decisions, 5 tasks), then the same meeting 45 times over.

## Left out

Who is speaking, live transcript while recording, a calendar link, sending by email, a review for short voice notes.

## Questions for the owner

1. Should the review start by itself after a meeting? That would send each transcript without a tap.
2. In which language should the message be: the meeting's, or always English?
3. Is three minutes the right length for a voice note to get this page?
