# Nexus: saved signature (built 2026-12-28)

Date: 2026-12-27. Status: approved and built; the owner chose the fingerprint every time and no flattening. Not checked on the phone yet.
Where the code differs: the picture is stored encrypted by expo-secure-store (already installed; no new dependency and no Kotlin), not as a PNG
file; the drawing field is its own small canvas (`sign.js`), because the Draw tool needs a loaded PDF page; pictures could be moved but not resized,
so a corner to pull was added; `RP.upright` covers the page's own turn only, so a page turned in the editor turns the signature back itself.
Addition 7 of the app review. Replaces signing in CamScanner and Adobe. Size: S.

## What the person sees and does

- **First use:** in a PDF, Edit, then the new tool "Sign". It asks once to draw a signature with a finger on a wide white field, or to take
  a photo of one on paper. "Save signature" keeps it.
- **Main action, every time after:** Edit, Sign, tap the place. The signature lands there, can be dragged and made bigger or smaller, and
  "Save" builds the signed copy and opens the share sheet, as it does today.
- A long press on Sign offers "Change signature" and "Delete signature".
- A paper letter: scan it, "Open in editor", Sign, Save.

## What it builds on

- The engine already places a picture on a page, moves it and writes it into the PDF: `placeImage` and `add` in
  `packages/pdf-editor-engine/core.js`, saved with `drawImage`. Transparent PNG is kept, so the paper shows through.
- The app hands it a picture through the bridge: `pickImage` and `image` in `src/editor/bridge.ts` and `app/editor.tsx`. Sign would answer the
  same request with the saved picture instead of opening the gallery.
- The drawing field can be the engine's own Draw tool on an empty page, so no new drawing code in the app.
- A signature on paper: `PdfScan` crops and straightens the photo; making the paper see-through is a small step on a canvas.
- The desktop editor shares the engine. A tool button there would need its own place to keep the picture, so it is left out at first.

## Data and what leaves the phone

- One PNG in Nexus's private storage, outside the Library: it never shows in search, Stream, exports or Ask, and is never sent to AI hub.
- Android backup is off for Nexus, so it stays on this phone and is gone when Nexus is removed.
- It leaves the phone only inside a PDF that the owner shares.

## What could go wrong

- Someone who holds the unlocked phone could sign with it. Ask for the fingerprint before Sign shows it. That needs a dependency or a few
  lines of Kotlin around Android's own prompt, because Nexus has the fingerprint permission switched off today.
- It is a picture of a signature, not a digital signature that proves who signed. The first use says so in one line.
- A signed copy keeps the picture as its own part of the file, so somebody could copy it out. Flattening the page would stop most of that,
  but the text could then no longer be selected.
- On a rotated page it must stand upright; `RP.upright` already does this for pictures.

## How it is tested

- Engine tests: a placed signature keeps its shape and its see-through paper, on straight and rotated pages, in `engine.test.ts`.
- App tests: the file is outside the Library folder, and no text of the app sends it.
- On the phone: sign a scanned page and a normal PDF, share both, open them in another app.

## Left out

Initials, several signatures, date stamps, form fields, certificates, sending a PDF to somebody else to sign, the desktop app.

## Questions for the owner

1. Should Sign ask for the fingerprint every time, once a day, or never?
2. Should the page be flattened after signing, which protects the signature but makes the text a picture?
