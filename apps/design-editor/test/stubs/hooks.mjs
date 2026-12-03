// Module hooks for main-process tests: 'electron' (and child_process and fs/promises inside media.js) resolve to fakes,
// so node --test can load main.js and media.js without starting Electron.
const here = new URL('./', import.meta.url);
export async function resolve(specifier, context, next) {
  if (specifier === 'electron') return { url: new URL('electron.mjs', here).href, shortCircuit: true };
  if (specifier === 'node:child_process' && context.parentURL?.endsWith('/apps/design-editor/media.js')) {
    return { url: new URL('child-process.mjs', here).href, shortCircuit: true };
  }
  if (specifier === 'node:fs/promises' && context.parentURL?.endsWith('/apps/design-editor/media.js')) {
    return { url: new URL('fs-promises.mjs', here).href, shortCircuit: true };
  }
  return next(specifier, context);
}
