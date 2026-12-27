# Nexus: quick notes (design, not built)

Date: 2026-12-27. Status: for the owner's approval. Addition 4 of the app review. Replaces Google Keep. Size: M.

## What the person sees and does

- **First screen:** tapping "New note" (home-screen widget, long press on the icon, or + in Nexus) opens an empty page with the keyboard up.
  The first line is the title. There is no Save button: leaving saves it, and an empty page is thrown away.
- **Main action:** type. A bar above the keyboard has three buttons: Checklist (starts a line with a box), Due (today, tomorrow, in a week,
  Pick a date) and Pin.
- Boxes are ticked in place. "Hide done" folds the ticked ones away at the bottom.
- Pinned notes stand first in Library, and up to three show on the widget.
- "Pay the bill by Friday at 11" sets the due date by itself, as notes do today. At that time the phone rings with "A note is due". The
  words of the note show only after unlocking.

## What it builds on

- Today a note is typed into a one-line box in Stream (`app/(tabs)/index.tsx`) and edited in `NoteEditor` in `app/item.tsx`.
- Boxes: `src/nexus/checklist.ts` and `saveTick` in `src/nexus/capture.ts`. Dates: `packages/knowledge-core/src/due-date.ts`, `src/nexus/due.ts`,
  `src/nexus/pick-date.tsx`. Due times are kept in `item_due` (`packages/library-core/src/schema.ts`).
- Widget and shortcuts: `NexusWidget.kt`, `src/nexus/shortcuts.ts` (`pdfeditor://?capture=note`).
- Ringing: Nexus has none for times, only for places (`modules/place-reminders`). Inflow has it for medicines (`MedicineReminders`), with reboot
  and time changes handled. The same shape would be copied into a small Nexus module.

## Data and what leaves the phone

- New: a `pinned` mark on an item (one library step). The alarm list is worked out again from `item_due`, so nothing else is stored.
- Nothing new leaves the phone. A note still goes to AI hub to be searchable by meaning, and a note under about 40 words gets no ideas.

## What could go wrong

- The phone closes the app and alarms stop. Set them again on start, reboot and time change; ask for the exact alarm permission only when
  the first timed note is saved. A day without a time rings at 9:00, never at 23:59.
- Two reminders for one thing, when the note was also added to Inflow. Then Nexus stays silent for it: `added to Inflow` has to be remembered.
- An empty note left behind: nothing is written until the first character.

## How it is tested

- Unit tests: next alarm from a list of due times (passed, changed, deleted, moved clock), pin order, folding ticked boxes.
- On the phone: widget to typing in under two seconds; a note due in two minutes rings with the screen off; again after a restart.

## Left out

Colours, drawings, pictures inside a note, sharing a list with someone, repeating reminders, labels (folders and tags exist).

## Questions for the owner

1. Should Nexus ring by itself, or should a due note become an Inflow to-do, so that only one app ever rings?
2. Should a new note open this page every time, or should the box in Stream stay as well?
3. What time should a note with only a day ring? 9:00 is proposed.
