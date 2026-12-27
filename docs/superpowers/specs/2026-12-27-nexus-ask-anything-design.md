# Nexus: "Ask anything" (design, not built)

Date: 2026-12-27. Status: for the owner's approval. Addition 5 of the app review. Replaces the ChatGPT app for everyday questions. Size: M.

## What the person sees and does

- **First screen:** the Stream's switch gets a third choice: Capture, Ask Nexus, Ask anything. The box and the keyboard stay the same.
- **Main action:** type a question and tap Ask. The answer appears under it, and the next question continues the same talk.
- Under every answer: Copy, Share and **Save to Library**, which makes a note with the question as its title and the answer below it.
- "New talk" clears the page. A line under the box says: "Answers come from AI and can be wrong. Nothing from your Library is sent."
- When a question is about the owner's own things ("what did we decide"), a button offers "Ask Nexus instead" with the same words.

## What it builds on

- Stream: `app/(tabs)/index.tsx` already keeps a list of questions with an answer or an error (`Exchange`) and a retry.
- AI hub: `ai.complete` in `src/nexus/hub-ai.ts` sends one system text and one question. `ChatRequest` in `packages/ai-hub-client/src/contract.ts`
  already takes a list of messages, so a talk needs a new function there and no change in AI hub.
- Saving: `addNote` in `src/nexus/capture.ts`. Copy and share: `src/nexus/text-actions.tsx`. Errors: `actionError` and `askOnceMore`.
- Moving words between the two kinds of question: `handAskWords` in `src/nexus/stream-ux.ts`.
- AI hub's own chat screen was planned as P2 in `docs/ai-hub/PLAN.md` and was not built. This would take its place.

## Data and what leaves the phone

- The talk is kept in memory only and is gone when Nexus closes. Saved answers are ordinary notes.
- **New outflow:** the typed question and the talk so far go through AI hub to Groq or Gemini, whichever AI hub uses for chat. Today only
  questions about the Library go there. It needs the owner's yes, a line in Settings under "What leaves this phone", and is off until the
  first use, which asks once.
- No Library text, name, notes from About you or CV is ever added.

## What could go wrong

- A long talk grows too big for one request. Only the newest turns that fit 12,000 characters are sent (`budget.ts`), and the page says so.
- The model does not know today's news and may sound sure. The line under the box stays, and today's date is sent along.
- A saved answer is later cited by Ask Nexus as if it were a fact. The note starts with "Answer from AI, <date>", and its citation shows that.
- Someone pastes a password or a code. `looksLikeOneTimeCode` in `sources.ts` could warn, but it does not know passwords.

## How it is tested

- Unit tests: which turns are sent, that nothing from the Library is in the request, the saved note's text, every error kind.
- On the phone: ten everyday questions in English, Urdu and Roman Urdu; airplane mode; saving an answer and finding it again.

## Left out

Answers that appear word by word, pictures in a question, web search, a history of talks, a choice of model, asking or answering by voice.

## Questions for the owner

1. May typed questions that have nothing to do with the Library go to Groq or Gemini?
2. Should this live in Nexus, or in AI hub, where Jarvis is planned? One place is better than two.
3. Should talks be kept, or forgotten when Nexus closes? Forgotten is proposed.
