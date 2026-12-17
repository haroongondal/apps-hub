import TextOcr from 'text-ocr';

// Reuses the clipboard call of the linked text-ocr module, so Nexus needs no clipboard package.
export const canCopy = true;

export const copyText = (text: string): Promise<void> => TextOcr.copy(text);
