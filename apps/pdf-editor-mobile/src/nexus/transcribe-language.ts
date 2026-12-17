import { TRANSCRIBE_LANGUAGES, type TranscribeLanguage } from 'ai-hub-client/src/contract.ts';

// The language a recording is spoken in, chosen per recording on its screen. Auto (no file) leaves it to the service, as before.

export type LanguageChoice = 'auto' | TranscribeLanguage;

export const LANGUAGE_OPTIONS: ReadonlyArray<{ key: LanguageChoice; label: string }> = [
  { key: 'auto', label: 'Auto' },
  { key: 'en', label: 'English' },
  { key: 'ur', label: 'Urdu' },
  { key: 'ar', label: 'Arabic' },
];

export const languageLabel = (choice: LanguageChoice): string => LANGUAGE_OPTIONS.find((o) => o.key === choice)?.label ?? 'Auto';

/** Anything but a known code (no file, an old or damaged file) is Auto. */
export function parseLanguage(text: string | null | undefined): LanguageChoice {
  const code = (text ?? '').trim();
  return (TRANSCRIBE_LANGUAGES as readonly string[]).includes(code) ? (code as TranscribeLanguage) : 'auto';
}

/** What the hub request carries: nothing for Auto, so an Auto request is exactly today's. */
export const hubLanguage = (choice: LanguageChoice): TranscribeLanguage | undefined => (choice === 'auto' ? undefined : choice);

/** A finished piece is reused only for the same language; Auto keeps the key saved pieces already have. */
export const pieceKey = (base: string, choice: LanguageChoice): string => (choice === 'auto' ? base : `${base}|lang=${choice}`);

export interface LanguageFile {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  remove(): Promise<void>;
}

export async function readLanguage(file: LanguageFile): Promise<LanguageChoice> {
  return parseLanguage(await file.read().catch(() => null));
}

export async function saveLanguage(file: LanguageFile, choice: LanguageChoice): Promise<void> {
  if (choice === 'auto') await file.remove();
  else await file.write(choice);
}

/** "Transcribe again" needs a transcript to replace, an item in Nexus and no transcription already waiting or running. */
export function canTranscribeAgain(o: { kind: string; keptOut: boolean; hasTranscript: boolean; job: { stage: string; status: string } | null }): boolean {
  if (o.kind !== 'audio' || o.keptOut || !o.hasTranscript) return false;
  return !(o.job?.stage === 'text' && (o.job.status === 'queued' || o.job.status === 'running'));
}

export const transcribeAgainMessage = (choice: LanguageChoice): string =>
  `Nexus sends the recording to Groq again, through AI hub, ${choice === 'auto' ? 'and lets it find the language' : `as ${languageLabel(choice)}`}. The transcript you have now stays until the new one is ready.`;
