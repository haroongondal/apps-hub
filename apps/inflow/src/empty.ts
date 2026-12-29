// Empty lists that say what to do next, with a button that does it (ux-audit I6).
export interface EmptyCopy {
  title: string;
  body: string;
  action: string;
}

export const EMPTY: Record<'todos' | 'suggestions' | 'party' | 'category', EmptyCopy> = {
  todos: { title: 'No to-dos yet', body: 'Inflow adds to-dos it finds in your messages, and you can add your own.', action: 'Add a to-do' },
  suggestions: {
    title: 'No suggestions yet',
    body: 'Inflow suggests replies, bills, events and payments to check as messages arrive. Choose which ones, and which chats it reads.',
    action: 'Choose what Inflow suggests',
  },
  party: { title: 'No transactions', body: 'Transactions with them will appear here as bank messages arrive.', action: 'Back to Money' },
  category: { title: 'No payments here', body: 'Nothing is in this category for this month any more.', action: 'Back to Money' },
};
