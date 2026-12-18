import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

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
copyFileSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', join(destination, 'eng.traineddata.gz'));
