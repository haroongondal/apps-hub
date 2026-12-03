// Ask AI's session (ux-audit I1): example questions to start from, and this session's questions and answers. They live in
// the app's memory only while it is unlocked (App.tsx clears them when it locks); nothing new is stored or sent.
export const ASK_EXAMPLES: readonly string[] = [
  'How much did I spend on food this month?',
  'What bills are due this week?',
  'When did I last pay the electricity bill?',
  'Who messaged me about the meeting?',
];

export const TURN_ON_AI = 'Turn on AI';

export interface Asked {
  id: number;
  question: string;
  answer: string | null; // null while Inflow waits for the answer, or when it failed
  basis: string | null;
  error: string | null;
}

export const MAX_ASKED = 20;

// A new question goes on top; the oldest drop off past MAX_ASKED.
export function addAsked(list: readonly Asked[], question: string, id: number): Asked[] {
  return [{ id, question, answer: null, basis: null, error: null }, ...list].slice(0, MAX_ASKED);
}

// The answer (or the error) for the question with this id; other questions are untouched.
export function settleAsked(list: readonly Asked[], id: number, r: { answer: string; basis: string } | { error: string }): Asked[] {
  // An error clears any answer, so a failed question never shows an answer it did not get.
  return list.map((a) => (a.id !== id ? a : 'error' in r ? { ...a, answer: null, basis: null, error: r.error } : { ...a, answer: r.answer, basis: r.basis, error: null }));
}

// One per app run, kept in Root: question ids never restart (not even after a lock), and each lock starts a new generation,
// so an answer to a question asked before the lock is dropped instead of landing in the new session (W25 review 1).
export interface AskSessions {
  generation: number;
  nextId: number;
}

export const createAskSessions = (): AskSessions => ({ generation: 0, nextId: 1 });

export const nextAskId = (s: AskSessions): number => s.nextId++;

// Inflow locked: every call still running belongs to the session that just ended.
export function endAskSession(s: AskSessions): void {
  s.generation++;
}

// The setter for one question's call: it applies only while the session it was asked in is still the current one.
export function sessionSetter<T>(s: AskSessions, set: (f: (a: T) => T) => void): (f: (a: T) => T) => void {
  const generation = s.generation;
  return (f) => {
    if (s.generation === generation) set(f);
  };
}
