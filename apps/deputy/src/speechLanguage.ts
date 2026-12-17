/** The mic's language choices. Labels are in each language's own script; `tag` is what Kotlin sends to RecognizerIntent (kept in step with `SpeechLanguage.kt`). */
export type SpeechLanguageId = 'en' | 'ur' | 'ar';

export interface SpeechLanguageChoice {
  id: SpeechLanguageId;
  label: string;
  tag: string;
}

export const SPEECH_LANGUAGES: readonly SpeechLanguageChoice[] = [
  { id: 'en', label: 'English', tag: 'en-US' },
  { id: 'ur', label: 'اردو', tag: 'ur-PK' },
  { id: 'ar', label: 'عربي', tag: 'ar' },
];

export const DEFAULT_SPEECH_LANGUAGE: SpeechLanguageId = 'en';

/** Anything unknown means English, as the mic behaved before there was a choice. */
export function speechLanguageId(id: string | null | undefined): SpeechLanguageId {
  return SPEECH_LANGUAGES.find((l) => l.id === id)?.id ?? DEFAULT_SPEECH_LANGUAGE;
}

export function speechTag(id: string | null | undefined): string {
  return SPEECH_LANGUAGES.find((l) => l.id === id)?.tag ?? 'en-US';
}
