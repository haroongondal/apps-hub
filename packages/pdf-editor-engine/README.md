# PDF Editor

A small offline PDF editor for the desktop and phone. Everything runs on the
device you're editing on — nothing leaves your machine.

## Repo map

```
apps-hub/
├── apps/pdf-editor-desktop/   Electron shell: main.js + Playwright tests
├── apps/pdf-editor-mobile/    Expo (SDK 54) app: Library → edit → share
└── packages/pdf-editor-engine/  the shared editor engine (this folder)
    ├── vendor/            unmodified PDF.js 3.11.174 + pdf-lib 1.17.1
    ├── textedit.js        content-stream lexer/rewriter for in-place text edits
    ├── redact.js          Black out: removes the text under a box on Save
    ├── pages.js           Save: page copies that keep links, form fields and bookmarks, turns, upright pictures and text
    ├── sign.js            the phone's signature: drawing field, see-through paper, cut to the ink
    ├── core.js            controller, booted by either shell via pdfEditorShell()
    ├── desktop.html       desktop chrome (native dialogs, download save); styled by packages/ui/web
    ├── mobile.html        mobile chrome (touch strips, toast + confirm sheet)
    └── build.mjs          inlines scripts, shared CSS and fonts into the mobile WebView asset
```

Both shells boot the same `core.js`; they differ only in the adapter they hand
it (`savePdf`, `pickPdf`, `pickImage`, `alert`, `confirm`, `emitDocumentLoaded`,
`supports`, and on mobile only `emitDocInfo`, `sign`, `command`, `supports.resize` and `supports.answersSave`). `core.js` classic-scripts PDF.js and pdf-lib — no ES modules — so
the desktop app still works from `file://` with no server and no build step.

## Features

- **Edit existing text in place.** Click a line and retype it. The editor rewrites the PDF's own text, so the result stays real, selectable text. When every character you type is already in the embedded font, the original font is reused; otherwise that line falls back to the closest standard font (Helvetica, Times or Courier, keeping bold and italic).
- **Add content:** text, freehand drawing, highlights, white-out boxes and images, in any colour and size.
- **Sign (phone only):** puts the saved signature where you tap, upright also on a turned page. The page never keeps it: `sign.js` hands the drawing to the app (`saveSignature`), and each tap asks the app for it (`sign`), which answers with `signature` only after the fingerprint. A selected picture has a corner to pull it bigger or smaller.
- **Black out** hides something for real: on Save it paints a black box and removes the text under it from the page, so it can't be selected, searched or copied. White-out only paints a white box over the text, which stays in the file.
- **Pages:** reorder, rotate, delete, and merge in pages from another PDF (Add PDF on desktop, Add on mobile, or drop a file onto the desktop window).
- Undo (Cmd/Ctrl+Z) and delete the selected item (Delete).

## Run the desktop app

From the apps-hub root:

```sh
pnpm install
pnpm --filter pdf-editor-desktop start
```

You can also open `packages/pdf-editor-engine/desktop.html` directly in Chrome, Edge or
Firefox; it works from `file://` with no server.

**Save PDF** writes a new file and never touches the original.

## Run the mobile app (Expo Go)

```sh
pnpm install
pnpm --filter pdf-editor-mobile start
```

Open the URL/QR in [Expo Go](https://expo.dev/go) — no dev client needed. The
mobile `start` script's `prestart` hook runs `packages/pdf-editor-engine/build.mjs`,
which regenerates `apps/pdf-editor-mobile/assets/editor/editor.html` (~2 MB, gitignored
like the test fixtures, never committed).

The home screen is the Library: add a PDF with **+ → Open a PDF**, or tap one already
there; the editor runs in a WebView with a native top
bar (back / file name / share). **Save** builds the PDF in the page and hands
it to the system share sheet.

## Test

```sh
pnpm --filter pdf-editor-desktop test:e2e
```

Three checks in `apps/pdf-editor-desktop/test`: an end-to-end drive of the page in Google
Chrome (expected at `/Applications/Google Chrome.app`, so macOS only as
written), a smoke test of the Electron app, and a Chromium device-viewport
drive of `mobile.html` over a fake `ReactNativeWebView` bridge. Device
behaviour (Expo Go, iOS + Android) is a manual checklist: open → replace /
merge, each tool incl. in-place text edit, rotate/move/delete pages,
save→share sheet, dark/light, keyboard readability of the tool bars.

## The `docInfo` event (mobile)

After a document finishes loading, `core.js` calls the adapter's optional `emitDocInfo`
with the page count, the text of each page and a 320 px wide cover of page 1. `mobile.html`
posts it as `{ type: 'docInfo', pages, text: string[], thumb? }`, with `thumb` as bare
base64 JPEG (no `data:` prefix). The shell uses it to make a PDF searchable in the Library
and to give it a cover; it is the only addition to the bridge since the schema was frozen.

- It runs after `documentLoaded` and never blocks it. A page whose text can't be read adds an
  empty string (a console warning only), so only that page lacks text search; the event still
  carries the page count and the cover. If anything else fails, the event is skipped.
- Text stops accumulating once it reaches 1,000,000 characters; `pages` still counts them all.
- Merging a PDF in sends another `docInfo` for the merged document. The shell ignores it for
  indexing, because the library item is still the original file.
- The desktop adapter has no `emitDocInfo`, so the Electron app is unchanged.
  `apps/pdf-editor-desktop/test/mobile.mjs` asserts one event with the fixture's page count,
  its text and a JPEG cover, and that a page whose text can't be read still sends the count
  and the cover.

## How text editing works

`textedit.js` lexes the page's content stream and pairs each text-showing
operator (`Tj`, `TJ`, `'`, `"`) with the glyphs PDF.js decodes for it. Runs on
the same baseline are grouped into editable lines. On save, the first operator
of an edited line is replaced with the new text, and the rest are replaced
with empty moves of the same width, so text after them on the page doesn't
shift.

## How Black out works

`redact.js` runs on Save for each page that has a Black out box, after `textedit.js` has read the page's text:

- Each text operator is split glyph by glyph. A glyph whose box touches a Black out box becomes an empty move of the same width, so the text around it stays where it was. A run that can't be matched to its glyphs one for one (a font with mixed-length codes, text with no font or size) is removed whole. Marked-content text that repeats it (`/ActualText`, `/Alt`, `/E`) is dropped on that page.
- Each glyph is tested from 0.3 em below its baseline to 1.1 em above it, so a box over only the tops of tall letters still removes them.
- Save stops with a plain message, and nothing is written, when a picture, text inside a grouped drawing (a form XObject, including text kept in its marked content), text in a soft mask's drawing anywhere on the page, text in a drawn (Type3) font, a tiling-pattern fill or text drawn with a tiling pattern is under a box, when the page has top-to-bottom text, or when its text can't be read.
- Annotations that overlap a box are dropped, with their popups and replies. A dropped form field also leaves its parent field's list and any reset or submit action on the page, and each dropped note or field is emptied, so a kept field next to it, a reply on another page or a button can't keep its text in the file. The saved file has no title, author, subject, keywords, producer, XMP, page thumbnails or PieceInfo, and every object nothing points to is deleted, so the old content stream does not stay in the file.
- The saved file is read back with PDF.js before it is handed over; if a glyph is still under a box, Save stops.

## Limitations

- Edits work one line at a time; paragraphs don't reflow.
- Black out can't yet remove pictures, text inside grouped drawings, Type3 text or pattern fills under a box (Save stops instead), and a text edit on a line under a Black out box is dropped. Font programs embedded in the file keep the shapes of the characters the page used, though not the removed text itself.
- Fonts are usually embedded as subsets, so characters the document never used fall back to a standard font.
- Added and fallback text are Latin-only. Lines in Arabic, Urdu, Hebrew or another right-to-left script are not offered for in-place editing (the file holds them in drawing order and already shaped, so they would read back to front), and right-to-left text typed into a line can't be saved; add it as a new text box instead.
- No form filling. Save keeps a form's fields and values (fields on deleted pages leave, and a merged file's field that shares a name gets a number, as in "Name 2"); with a Black out box on any page the saved file has no form. Save keeps bookmarks, each pointing at its page wherever it moved; a bookmark to a deleted page goes and its sections move up, and a merged file's bookmarks follow the first file's. With a Black out box the saved file has no bookmarks either. Protected (encrypted) PDFs open and show, but Save and Edit text refuse them with a plain message, because pdf-lib can't decrypt them (remove the protection first, for example with `qpdf --decrypt`).
- On mobile, saving goes through the system share sheet, so where the file lands is up to the destination app.
- The Expo bridge moves PDFs through the WebView as base64; very large documents (roughly 40 MB and up) may stall. There is no such cap on desktop.
- PDF.js is pinned to 3.x so the page keeps working from `file://`. Its known font flaw (CVE-2024-4367) is mitigated by loading documents with `isEvalSupported: false`.
- The mobile app also ships as a signed APK through the apps-hub Store (`apps/pdf-editor-mobile/releases/`, `docs/app-store.md`); its prebuilt `android/` and `ios/` folders are committed like the other apps.

## Third-party code

`packages/pdf-editor-engine/vendor/` contains unmodified builds of
[PDF.js](https://github.com/mozilla/pdf.js) 3.11.174 (Apache-2.0) and
[pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT), with their license
headers intact.
