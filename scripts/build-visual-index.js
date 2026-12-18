import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { collectorNumber } from '../shared/card-code.js';
import { describeCard, visualHeight, visualVersion, visualWidth } from '../shared/visual-card.js';
import { catalogRows } from '../server/rifthunt.js';

const { values: options } = parseArgs({ options: {
  catalog: { type: 'string' }, prices: { type: 'string' },
  references: { type: 'string', default: 'data/visual-references' },
  out: { type: 'string', default: 'data/visual-index.json' },
  download: { type: 'boolean' },
} });
if (!options.catalog) throw new Error('Usá --catalog con el archivo bulk/cards de RiftHunt.');

const body = JSON.parse(await readFile(options.catalog, 'utf8'));
const prices = options.prices ? JSON.parse(await readFile(options.prices, 'utf8')) : {};
const byPrinting = new Map(prices.prices?.map(card => [card.printing_id, card]));
const metadata = new Map(body.cards.map(card => [card.printing_id, card]));
const rows = catalogRows(body);

function sourceUrl(value) {
  if (typeof value !== 'string') return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || !['cmsassets.rgpub.io', 'rifthunt.com'].includes(url.hostname)) return null;
  if (url.hostname === 'cmsassets.rgpub.io') {
    url.searchParams.set('w', '240');
    url.searchParams.set('auto', 'format');
  }
  return url;
}

if (options.download) {
  await mkdir(options.references, { recursive: true });
  const headers = { 'User-Agent': 'MyRiftBox visual index (https://github.com/Atahualpa011/myriftbox)', Accept: 'image/webp,image/png,image/jpeg' };
  const next = new Map();
  let cursor = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (cursor < rows.length) {
      const row = rows[cursor++];
      if (!/^[\da-f-]{36}$/i.test(row.id)) continue;
      const url = sourceUrl(metadata.get(row.id)?.imgUrl);
      if (!url) continue;
      const file = join(options.references, `${row.id}.image`);
      if ((await stat(file).catch(() => null))?.size > 128) continue;
      const slot = Math.max(next.get(url.hostname) ?? 0, Date.now());
      next.set(url.hostname, slot + 180);
      await new Promise(resolve => setTimeout(resolve, Math.max(0, slot - Date.now())));
      try {
        const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(13000) });
        if (response.status === 429) {
          const seconds = Math.min(60, Number(response.headers.get('retry-after')) || 10);
          next.set(url.hostname, Math.max(next.get(url.hostname), Date.now() + seconds * 1000));
        }
        if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) continue;
        const pixels = Buffer.from(await response.arrayBuffer());
        if (pixels.length > 128 && pixels.length <= 3_000_000) await writeFile(file, pixels);
      } catch {
        // The previous cached index remains usable when a reference is unavailable.
      }
    }
  }));
}

const entries = [];
for (const row of rows) {
  if (!/^[\da-f-]{36}$/i.test(row.id)) continue;
  const source = metadata.get(row.id);
  const number = collectorNumber(row.setCode, byPrinting.get(row.id)?.collector ?? row.printed);
  if (!number || typeof source?.oracle_id !== 'string') continue;
  try {
    const file = join(options.references, `${row.id}.image`);
    const image = sharp(await readFile(file), { limitInputPixels: 4_000_000 });
    const shape = await image.metadata();
    if (!shape.width || !shape.height) continue;
    const landscape = shape.width > shape.height;
    if (source.orientation && (source.orientation === 'landscape') !== landscape) continue;
    const pixels = await image.flatten({ background: '#171719' }).resize(visualWidth, visualHeight, { fit: 'fill' })
      .toColourspace('srgb').ensureAlpha().raw().toBuffer();
    const vector = Buffer.from(describeCard(pixels, landscape)).toString('base64');
    entries.push([row.id, source.oracle_id, row.setCode, number, row.total, landscape, vector]);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn(`Could not index ${row.setCode}-${number}: ${error.code ?? error.name}`);
  }
}
if (!entries.length) throw new Error('No se encontraron imágenes de referencia válidas.');
await mkdir(dirname(options.out), { recursive: true });
const previous = await readFile(options.out, 'utf8').then(JSON.parse).catch(() => null);
if (previous?.version === visualVersion) {
  const ids = new Set(entries.map(([id]) => id));
  const active = new Set(rows.map(card => card.id));
  entries.push(...previous.entries.filter(([id]) => active.has(id) && !ids.has(id)));
}
const temporary = `${options.out}.${process.pid}.tmp`;
await writeFile(temporary, JSON.stringify({ version: visualVersion, builtAt: new Date().toISOString(), entries }), { mode: 0o600 });
await rename(temporary, options.out);
console.log(`${entries.length} impresiones en ${options.out}`);
