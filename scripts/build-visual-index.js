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
  art: { type: 'string' },
  'set-art': { type: 'string' },
} });
if (!options.catalog) throw new Error('Usá --catalog con el archivo bulk/cards de RiftHunt.');

const body = JSON.parse(await readFile(options.catalog, 'utf8'));
const prices = options.prices ? JSON.parse(await readFile(options.prices, 'utf8')) : {};
const byPrinting = new Map(prices.prices?.map(card => [card.printing_id, card]));
const metadata = new Map(body.cards.map(card => [card.printing_id, card]));
const rows = catalogRows(body);

function sourceUrl(value) {
  if (typeof value !== 'string') return null;
  const url = URL.parse(value);
  if (!url || url.protocol !== 'https:' || !['cmsassets.rgpub.io', 'rifthunt.com', 'images.rifthunt.com'].includes(url.hostname)) return null;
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
  async function request(url) {
    const { hostname } = url;
    const slot = Math.max(next.get(hostname) ?? 0, Date.now());
    next.set(hostname, slot + 180);
    await new Promise(resolve => setTimeout(resolve, Math.max(0, slot - Date.now())));
    const accept = hostname === 'api.rifthunt.com' ? 'application/json' : headers.Accept;
    const response = await fetch(url, { headers: { ...headers, Accept: accept }, redirect: 'error', signal: AbortSignal.timeout(13000) });
    if (response.status === 429) {
      const seconds = Math.min(60, Number(response.headers.get('retry-after')) || 10);
      next.set(hostname, Math.max(next.get(hostname), Date.now() + seconds * 1000));
    }
    return response;
  }
  let cursor = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (cursor < rows.length) {
      const row = rows[cursor++];
      if (!/^[\da-f-]{36}$/i.test(row.id)) continue;
      const file = join(options.references, `${row.id}.image`);
      if ((await stat(file).catch(() => null))?.size > 128) continue;
      try {
        const original = sourceUrl(metadata.get(row.id)?.imgUrl);
        let response = original && await request(original);
        if (!response?.ok) {
          const detail = await request(new URL(`https://api.rifthunt.com/cards/${row.id}`));
          const url = detail.ok && sourceUrl((await detail.json()).images?.normal);
          if (url) response = await request(url);
        }
        if (!response) continue;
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
const art = options.art;
const cardArt = art && join(art, 'cards');
const detailArt = art && join(art, 'details');
if (art) await Promise.all([cardArt, detailArt].map(directory => mkdir(directory, { recursive: true })));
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
    const wide = shape.width > shape.height;
    // Some Battlefield images have a portrait canvas with the name running up the right edge.
    const sidewaysBattlefield = !wide && source.orientation === 'landscape' && source.type?.toLowerCase() === 'battlefield';
    const landscape = wide || sidewaysBattlefield;
    if (source.orientation && (source.orientation === 'landscape') !== landscape) continue;
    if (sidewaysBattlefield) image.rotate(90);
    if (cardArt) {
      await image.clone().resize(192, 192, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 72 })
        .toFile(join(cardArt, `${row.id}.webp`));
      await image.clone().resize(448, 448, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 })
        .toFile(join(detailArt, `${row.id}.webp`));
    }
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
if (art && options['set-art']) {
  const covers = JSON.parse(await readFile(options['set-art'], 'utf8'));
  const setArt = join(art, 'sets');
  await mkdir(setArt, { recursive: true });
  for (const [code, path] of Object.entries(covers)) {
    if (!/^[A-Z]{3}$/.test(code)) throw new Error('Invalid set art code');
    const file = join(dirname(options['set-art']), path);
    await sharp(file, { limitInputPixels: 20_000_000 }).resize(176, 128, { fit: 'cover' }).webp({ quality: 76 })
      .toFile(join(setArt, `${code}.webp`));
  }
}
