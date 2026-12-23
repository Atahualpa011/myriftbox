import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

mkdirSync('dist/licenses', { recursive: true });
for (const [name, source] of [
  ['manrope', '@fontsource-variable/manrope'],
  ['cinzel', '@fontsource/cinzel'],
  ['google-sans', '@fontsource/google-sans'],
]) {
  copyFileSync(join('node_modules', source, 'LICENSE'), `dist/licenses/${name}.txt`);
}
copyFileSync('node_modules/pdf-lib/LICENSE.md', 'dist/licenses/pdf-lib.txt');
copyFileSync('node_modules/fflate/LICENSE', 'dist/licenses/fflate.txt');
copyFileSync('node_modules/@piltoverarchive/riftbound-deck-codes/LICENSE', 'dist/licenses/riftbound-deck-codes.txt');

const files = [
  '/index.html',
  '/manifest.webmanifest',
  ...readdirSync('dist/icons').sort().map(file => `/icons/${file}`),
  ...readdirSync('dist/assets').sort().map(file => `/assets/${file}`),
];
const source = readFileSync(new URL('./worker.js', import.meta.url), 'utf8');
const shellFiles = files.filter(file => !file.startsWith('/assets/deck-export-pdf-'));
const hash = createHash('sha256').update(source);
for (const file of files) hash.update(readFileSync(join('dist', file)));
hash.update(JSON.stringify(shellFiles));
writeFileSync(
  'dist/sw.js',
  `const CACHE = "myriftbox-shell-${hash.digest('hex').slice(0, 12)}";\n`
  + `const FILES = ${JSON.stringify(shellFiles)};\n`
  + source,
);
