import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { cardReadingModels } from '../shared/scan-languages.js';

const destination = process.argv[2] || 'dist/ocr';
const core = 'node_modules/tesseract.js-core';
const engine = 'node_modules/tesseract.js';
mkdirSync(destination, { recursive: true });
for (const file of readdirSync(core).filter(file => /^tesseract-core-(?:(?:simd|relaxedsimd)-)?lstm\.wasm\.js$/.test(file))) {
  copyFileSync(join(core, file), join(destination, file));
}
copyFileSync(join(engine, 'dist/worker.min.js'), join(destination, 'worker.min.js'));
copyFileSync(join(engine, 'LICENSE.md'), join(destination, 'tesseract-license.txt'));
copyFileSync(join(core, 'LICENSE'), join(destination, 'tesseract-core-license.txt'));
for (const model of new Set(Object.values(cardReadingModels))) {
  const file = model + '.traineddata.gz';
  copyFileSync(join('node_modules/@tesseract.js-data', model, '4.0.0_best_int', file), join(destination, file));
}
