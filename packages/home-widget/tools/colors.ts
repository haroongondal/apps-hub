import fs from 'node:fs';
import path from 'node:path';
import { colorsFile, colorsXml, TARGETS } from '../src/colors.ts';

for (const t of TARGETS) {
  for (const scheme of ['light', 'dark'] as const) {
    const file = colorsFile(t.res, scheme);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, colorsXml(t.brand, scheme));
  }
}
