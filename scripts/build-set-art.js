import { mkdir, readFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';

const sources = JSON.parse(await readFile(new URL('./set-art-sources.json', import.meta.url), 'utf8'));
const output = resolve(process.argv[2] ?? 'data/art/sets');
const selected = process.argv.slice(3);
const codes = selected.length ? selected : Object.keys(sources);
if (codes.some(code => !Object.hasOwn(sources, code))) throw new Error('Código de set desconocido.');
await mkdir(output, { recursive: true });

for (const code of codes) {
  const { image, crop } = sources[code];
  const url = new URL(image);
  if (!crop) url.searchParams.set('w', '560');
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`${code}: Riot CDN respondió ${response.status}`);
  const picture = sharp(Buffer.from(await response.arrayBuffer()));
  if (crop) picture.extract(crop);
  const target = resolve(output, `${code}.webp`);
  const temporary = `${target}.${randomUUID()}.tmp`;
  await picture.resize(320, 176, { fit: 'cover', position: 'attention' }).webp({ quality: 83 }).toFile(temporary);
  await rename(temporary, target);
  console.log(`${code} → ${target}`);
}
