// The phone's speech window: its languages, and what its result codes mean (RecognizerIntent: RESULT_NO_MATCH is 1, then client, server,
// network and audio errors, 2 to 5). The same words as Deputy's microphone.
export type LanguageId = 'en' | 'ur' | 'ar';

export const LANGUAGES: readonly { id: LanguageId; label: string; tag: string; english: string }[] = [
  { id: 'en', label: 'English', tag: 'en-US', english: 'English' },
  { id: 'ur', label: 'اردو', tag: 'ur-PK', english: 'Urdu' },
  { id: 'ar', label: 'عربي', tag: 'ar', english: 'Arabic' },
];

export const languageOf = (id: string | null | undefined) => LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[0];

/** Neither field: the owner closed the window, or nothing was understood. */
export function heardFrom(result: { code: number; text: string | null } | null, language: LanguageId): { text?: string; error?: string } {
  if (!result) return {};
  const text = result.text?.trim();
  switch (result.code) {
    case -1:
      return text ? { text } : {};
    case 2:
    case 3:
      // A recognizer that lacks the language usually ends with one of these and no text.
      return { error: language === 'en' ? 'The speech recognizer failed. Try again or type instead.' : `This phone can't listen in ${languageOf(language).english} yet. Try English or type instead.` };
    case 4:
      return { error: 'The speech recognizer needs a connection. Try again or type instead.' };
    case 5:
      return { error: 'The microphone did not work. Try again or type instead.' };
    default:
      return {};
  }
}
