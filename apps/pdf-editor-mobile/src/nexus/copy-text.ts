// iOS has no clipboard module in this app; the share sheet offers Copy there.
export const canCopy = false;

export function copyText(_text: string): Promise<void> {
  return Promise.reject(new Error('Copy works on Android only. Use Share, then Copy.'));
}
