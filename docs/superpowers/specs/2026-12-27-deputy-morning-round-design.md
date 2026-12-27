# Deputy: Morning round (addition 8)

Status: design only, not approved, nothing built. Checked against the code on `up/deputy`, 2026-12-27.

## What the person sees and does
- **Repeating tab, New:** a choice at the top, "One task" (today's sheet) or "Morning round".
- A round has a name, a time, days and 2 to 6 **checks**. A check is one question in the owner's words and the one app it may look in:
  "Any parcel arriving today?" in the shop app, "Is my data running out?" in the phone company's app.
- At its time Deputy goes through the checks and shows **one card**: one line per check, in the owner's order. A check that failed says why
  ("The app asked you to sign in"). The main action is Close; a row in Past runs keeps the full answers.
- "Run now" does the same at any time.

## What it builds on
- `core/Schedule.kt`, `android/Schedules.kt`, `core/ScheduleLog.kt`: the time, the skip rules, the 30 minute limit and the history.
- `AgentRuntime.start` once per check, one after another. Each check is its own run with `allowedApps` set to its one app, so what one app
  shows can't steer what happens in the next.
- `core/AnswerCard.kt` and `StopChip.answer` for the card; `AnswerCheck` and `PageCheck` for right answers.
- **New in code:** a look-only switch on `Policy`. With it, every app is judged as read-only whatever the Apps screen says, and anything
  that would ask the owner is refused instead. So a round can never send, pay, type or wait for an approval.

## What it saves and where
- The round: beside the repeating tasks in Deputy's own settings, and in the tasks export (off after an import, as repeating tasks are).
- The answers: in `ScheduleLog`, at most 30 rounds or 30 days. "Clear history" clears them.

## What leaves the phone
- The same as a task today: the screens of the checked apps go to the owner's AI provider or AI hub. Nothing new and nowhere new.
- The app open before a check is not sent (P2). `phone_info` answers need no screen at all.

## What could go wrong
- **The phone is locked at 7:00.** Today the time is skipped with a "Run now" notification. The same here, for the whole round.
- **The owner is using the phone.** A round takes about 30 s a check and drives the screen. It says "Morning round starts in 10 s" on the pill,
  with Skip, before it takes over.
- **Cost:** six checks at up to 1 cent each. The daily limit covers the round, and each check has at most 10 steps.
- **A check needs a fingerprint or sign-in:** the check ends with that reason and the round goes on.
- **A wrong answer read out as fact:** each line names its app and time, and a part not found is said.

## How it is tested
- JVM: look-only refuses every action that changes something, over the random-run test's actions; one failed check doesn't stop the next;
  a stop ends the round; the card keeps the order; a round is skipped by the same rules as a repeating task.
- Phone: a round of three real checks compared with the apps by eye; locked at its time; Skip tapped.

## Size
M: look-only policy and round runner in Kotlin (about 250 lines with tests), one sheet and one list row in React Native.

## Left out of the first version
A spoken summary, checks that depend on each other, several apps in one check, a home-screen widget, checks that act ("and pay it").

## Questions only the owner can answer
1. Which checks would you want on the first morning? They decide whether read-only access is enough.
2. May a round take over the screen while you are using the phone, after the 10 s warning, or only when it is idle?
3. Money apps in a round: allowed (look only), or never?
