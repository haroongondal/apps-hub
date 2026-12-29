import type { PageEvent, WebCommand } from './bridge';
import type { SignatureStore } from './signature-store';

export type SignEvent = Extract<PageEvent, { type: 'signTool' | 'signPad' | 'sign' | 'signaturePhoto' | 'saveSignature' }>;

export interface SignPorts {
  store: SignatureStore;
  /** To the editor page. */
  send(cmd: WebCommand): void;
  /** Takes a photo of a signature on paper: JPEG base64, or null when the camera was left. */
  photo(): Promise<string | null>;
  /** "Change signature" and "Delete signature", the second after a confirm question. */
  menu(change: () => void, remove: () => void): void;
}

/** What the app does for the Sign tool. The page gets the signature only as the answer to a tap that the fingerprint allowed. */
export function signing({ store, send, photo, menu }: SignPorts) {
  let busy = false;
  let drawing = false; // the page's drawing field is open
  const say = (message: string) => send({ type: 'toast', message });
  const draw = () => send({ type: 'signature-pad' });
  const told = (work: Promise<unknown>) => work.then(() => undefined, (err: unknown) => say(err instanceof Error ? err.message : String(err)));

  const step = async (msg: Exclude<SignEvent, { type: 'signPad' }>) => {
    if (msg.type === 'saveSignature') {
      await store.save(msg.base64);
      send({ type: 'signature-saved' });
      return say('Signature saved. Tap the page where it goes.');
    }
    if (msg.type === 'signaturePhoto') {
      const base64 = await photo();
      return base64 === null ? undefined : send({ type: 'signature-photo', base64 });
    }
    if (!store.saved()) return draw();
    if (msg.type === 'signTool') {
      if (msg.held) menu(draw, () => void told(store.remove().then(() => say('Signature deleted.'))));
      return;
    }
    const base64 = await store.open();
    if (base64 !== null) return send({ type: 'signature', base64, pageIndex: msg.pageIndex, x: msg.x, y: msg.y });
    draw();
    say('The fingerprints on this phone changed, so the saved signature is gone. Draw it again.');
  };

  const onSign = async (msg: SignEvent): Promise<void> => {
    if (msg.type === 'signPad') {
      drawing = msg.open;
      return;
    }
    if (busy) return; // the fingerprint is being asked for: one yes, one signature
    busy = true;
    await told(step(msg));
    busy = false;
  };

  /** Android Back. True when it was used up by closing the drawing field, so the editor and its unsaved edits stay. */
  const onBack = (): boolean => {
    if (!drawing) return false;
    drawing = false; // not left to the page's own word: Android may have killed it
    send({ type: 'signature-close' });
    return true;
  };

  return { onSign, onBack, isDrawing: () => drawing };
}
