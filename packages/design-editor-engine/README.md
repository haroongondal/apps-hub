# Design Editor engine

The editor page: `desktop.html` (the Mac page), `app.js` (the editor: pages, objects, fonts, export),
and `vendor/` (Fabric.js, pdf-lib, fontkit and the bundled fonts). It has no build step and no
dependencies of its own; the Mac app and the Android app both load it.

- Mac: `apps/design-editor/vendor/engine` is a symlink to this folder, and `main.js` loads
  `vendor/engine/desktop.html`. Stylesheets use `../ui/web/...` (the `@apps-hub/ui` tokens), and
  the bundled fonts resolve through `vendor/fonts/` and `../ui/fonts/`.
- Android: the mobile page and its build come in Phase 3 step 2 (SPEC §14).

Brand colours from an image: `extractPalette` and `contrastOf` in `image-maths.js` (pure, tested in `test/palette.test.mjs`); the panel is in `app.js` (`#brandImg`). Nothing leaves the device.

Urdu and Arabic: `rtl.js` (pure, tested in `test/rtl.test.mjs`). When a text box's first letter is Arabic script, `app.js` switches it to the bundled Noto Naskh Arabic (OFL, `vendor/fonts/NotoNaskhArabic_*.ttf`, 158 KB each), right to left, and left alignment to right. PNG and JPG draw it from the canvas; PDF puts Arabic-script text in the image layer, because the vector text path draws one glyph per letter and cannot join them. Letter spacing is hidden for right-to-left text, because Fabric then draws each letter alone.
