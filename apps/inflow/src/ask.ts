import type { AskTurn } from 'inflow-core';
import type { Confirm } from './records.ts';

// Ask AI's words. The chat itself is kept in memory by the native side (AskChat.kt), so that nothing here can show it while Inflow is locked.
export const ASK_EXAMPLES: readonly string[] = [
  'How much did I spend on food this month?',
  'What bills are due this week?',
  'When did I last pay the electricity bill?',
  'Who messaged me about the meeting?',
];

export const TURN_ON_AI = 'Turn on AI';

export const ASK_FAILED = "Inflow didn't get an answer. Try again.";

export const CHAT_NOTE =
  'This chat is not saved. Inflow forgets it when you start a new chat or close Inflow. Your earlier questions and answers go to the AI again with the next question, so it knows what you mean. Totals Inflow adds up itself stay on the phone.';

export const isWaiting = (t: AskTurn): boolean => t.answer === null && t.error === null;

export const newChatConfirm = (questions: number): Confirm => ({
  title: 'Start a new chat?',
  message: `Inflow forgets the ${questions === 1 ? 'question in this one and its answer' : `${questions} questions in this one and their answers`}. This can’t be undone.`,
  confirmLabel: 'New chat',
});
