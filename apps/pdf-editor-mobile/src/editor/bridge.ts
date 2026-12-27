import type { RefObject } from 'react';
import type WebView from 'react-native-webview';

// The frozen bridge schema between the Expo shell and packages/pdf-editor-engine/mobile.html.
// Web -> Native: ready / documentLoaded / docInfo / pickPdf / pickImage / save / changed
// Native -> Web: open / image / toast / goto-page / mode (delivered through window.__editorCommand)
export type PageEvent =
  | { type: 'ready' }
  | { type: 'documentLoaded'; ok: boolean; name?: string; pages?: number; error?: string }
  | { type: 'docInfo'; pages: number; text: string[]; thumb?: string } // thumb: base64 JPEG of page 1, 320 px wide
  | { type: 'pickPdf'; append: boolean }
  | { type: 'pickImage'; pageIndex: number; x: number; y: number }
  | { type: 'save'; name: string; base64: string }
  | { type: 'changed'; changed: boolean }; // the answer to ASK_CHANGED

export type WebCommand =
  | { type: 'open'; name: string; base64: string; append: boolean }
  | { type: 'image'; ok: boolean; base64?: string; pageIndex: number; x: number; y: number }
  | { type: 'toast'; message: string }
  | { type: 'goto-page'; page: number } // 1-based; sent after documentLoaded, the page clamps it too
  | { type: 'mode'; read: boolean }; // read hides every editing tool; the page starts in it when its address ends in #read

// Strict JSON only: the page always posts JSON.stringify-ed payloads.
export function parseMessage(data: string): PageEvent | null {
  try {
    const msg = JSON.parse(data) as { type?: unknown } | null;
    if (msg && typeof msg.type === 'string') return msg as PageEvent;
  } catch {
    // ignore non-JSON chatter
  }
  return null;
}

// Leave asks the page whether anything a save would write changed since the file opened or was saved (core.js
// __editorChanged); a page without the check answers yes.
export const ASK_CHANGED =
  "window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'changed', changed: window.__editorChanged ? !!window.__editorChanged() : true })); true;";

// Double-encoding is load-bearing: quoting the payload as a JS string literal
// keeps newlines/quotes/backslashes in file names or base64 from breaking the
// injected one-liner.
export function injectCommand(webRef: RefObject<WebView | null>, cmd: WebCommand) {
  const literal = JSON.stringify(JSON.stringify(cmd));
  // The page's frozen signature is __editorCommand(type, payload); the literal
  // decodes to the JSON text, which the page parses back to the object.
  webRef.current?.injectJavaScript(`if (window.__editorCommand) { const c = JSON.parse(${literal}); window.__editorCommand(c.type, c); } true;`);
}

// What the owner reads when the page could not open a PDF. The engine's detail is a parser message ("Invalid PDF
// structure.", "bad XRef entry") that says neither what happened in plain words nor what to do, so it only picks
// between the two plain sentences.
export function openFailedText(detail?: string): string {
  if (detail && /password|encrypt/i.test(detail)) {
    return "This PDF is locked with a password, so it couldn't be opened. Remove the password in another app, then try again.";
  }
  return "This file couldn't be opened as a PDF. It may be damaged: check that it opens in another app, then try again.";
}
