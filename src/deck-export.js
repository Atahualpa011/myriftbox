import { cardArtPath, number } from './api.js';

export const deckSections = {
  legend: 'Leyendas', champion: 'Campeón elegido', main: 'Mazo principal',
  runes: 'Runas', battlefields: 'Battlefields', sideboard: 'Sideboard', tokens: 'Fichas',
};
export const proxyPageSize = 9;
export const listPageSize = 42;
export const proxyCopyLimit = 450;

export const requestKey = row => row.imageId || row.code || row.name;

export function exportPlan(deck, option, layout, selection = null) {
  const rows = Object.keys(deckSections).flatMap(section => deck.rows.filter(row => row.section === section));
  const selected = option === 'deck' ? rows : rows.filter(row => row.missing > 0);
  const counted = selected.map(row => ({ ...row, count: option === 'deck' ? row.quantity : row.missing }));
  const copies = counted.reduce((total, row) => total + (row.count ?? 0), 0);

  if (option === 'jpg') {
    const grouped = new Map();
    for (const row of counted) {
      const key = requestKey(row);
      const existing = grouped.get(key);
      if (existing) existing.count += row.count;
      else grouped.set(key, row);
    }
    const requested = [...grouped.values()].filter(row => !selection || selection.has(requestKey(row)));
    return { option, layout, rows: requested, copies: requested.reduce((total, row) => total + row.count, 0),
      pages: Math.ceil(requested.length / proxyPageSize) };
  }
  const proxy = layout === 'proxy';
  return { option, layout, rows: proxy ? counted.filter(row => row.count > 0) : counted, copies,
    pages: proxy ? Math.ceil(copies / proxyPageSize) : Math.ceil(counted.length / listPageSize) };
}

export function gridRows(count) {
  const rows = Math.ceil(count / (count === 4 ? 2 : 3));
  return Array.from({ length: rows }, (_, index) => Math.floor(count / rows) + Number(index < count % rows));
}

export function exportFilename(name, suffix) {
  const base = name.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 64);
  return `${base || 'MyRiftBox'}-${suffix}`;
}

export async function loadCardArt(id, full = false) {
  if (!id) return null;
  for (const size of full ? ['full', 'details', 'cards'] : ['details', 'cards']) {
    const path = cardArtPath(id, size);
    if (!path) return null;
    const image = new Image();
    image.src = path;
    try {
      await image.decode();
      return image;
    } catch {
      // Some installations only have collection thumbnails.
    }
  }
  return null;
}

export function fitText(text, maxWidth, measure) {
  if (measure(text) <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length && measure(`${chars.join('')}…`) > maxWidth) chars.pop();
  return `${chars.join('').trimEnd()}…`;
}

export function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob);
    else reject(new Error('No pudimos convertir la imagen.'));
  }, type, quality));
}

async function jpgPage(name, cards, page, pageCount) {
  const grid = gridRows(cards.length);
  const margin = 28;
  const gap = 18;
  const tileWidth = 396;
  const images = [];
  // Keep artwork requests below the server's four concurrent full-image downloads.
  for (let index = 0; index < cards.length; index += 3) {
    images.push(...await Promise.all(cards.slice(index, index + 3).map(card => loadCardArt(card.imageId, true))));
  }
  let offset = 0;
  const captions = 70;
  const rows = grid.map(count => {
    const heights = images.slice(offset, offset + count)
      .map(image => image ? Math.round(tileWidth * image.naturalHeight / image.naturalWidth) : Math.round(tileWidth * 88 / 63));
    offset += count;
    return { heights, height: Math.max(...heights) + captions };
  });
  const columns = Math.max(...grid);
  const width = margin * 2 + tileWidth * columns + gap * (columns - 1);
  const height = 168 + rows.reduce((sum, row) => sum + row.height, 0) + (rows.length - 1) * gap;
  const canvas = document.createElement('canvas');
  const resolution = 2;
  canvas.width = width * resolution;
  canvas.height = height * resolution;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.scale(resolution, resolution);
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#101822';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#f4e4bc';
  ctx.font = '700 34px system-ui';
  ctx.fillText('Cartas que busco', margin, 54);
  ctx.font = '22px system-ui';
  ctx.fillStyle = '#d0d6e1';
  ctx.fillText(fitText(name, width - margin * 2, value => ctx.measureText(value).width), margin, 91);

  let index = 0;
  let y = 118;
  for (const row of rows) {
    const count = row.heights.length;
    for (const [column, artworkHeight] of row.heights.entries()) {
      const card = cards[index];
      const image = images[index++];
      const x = (width - count * tileWidth - (count - 1) * gap) / 2 + column * (tileWidth + gap);
      if (image) {
        ctx.drawImage(image, x, y, tileWidth, artworkHeight);
      } else {
        ctx.fillStyle = '#1b2633';
        ctx.fillRect(x, y, tileWidth, artworkHeight);
        ctx.fillStyle = '#aebaca';
        ctx.font = '24px system-ui';
        ctx.fillText('Imagen no disponible', x + 22, y + artworkHeight / 2);
      }
      ctx.fillStyle = '#f4e4bc';
      ctx.font = '700 26px system-ui';
      ctx.fillText(fitText(card.name, tileWidth, value => ctx.measureText(value).width), x, y + artworkHeight + 32);
      ctx.fillStyle = '#d0d6e1';
      ctx.font = '22px system-ui';
      if (card.code) ctx.fillText(card.code, x, y + artworkHeight + 61);
      ctx.fillStyle = '#f4e4bc';
      ctx.font = '700 30px system-ui';
      ctx.textAlign = 'right';
      ctx.fillText(`×${number.format(card.count)}`, x + tileWidth, y + artworkHeight + 61);
      ctx.textAlign = 'left';
    }
    y += row.height + gap;
  }
  ctx.fillStyle = '#d0d6e1';
  ctx.font = '17px system-ui';
  ctx.fillText('MyRiftBox · Arte de cartas © Riot Games', margin, height - 19);
  if (pageCount > 1) {
    ctx.textAlign = 'right';
    ctx.fillText(`${page}/${pageCount}`, width - margin, height - 19);
  }
  return canvasBlob(canvas, 'image/jpeg', .96);
}

export async function exportJpgBundle(name, rows) {
  const files = [];
  const pages = Math.ceil(rows.length / proxyPageSize);
  for (let page = 1; page <= pages; page++) {
    const fileName = exportFilename(name, `faltantes${pages > 1 ? `-${page}` : ''}.jpg`);
    const blob = await jpgPage(name, rows.slice((page - 1) * proxyPageSize, page * proxyPageSize), page, pages);
    files.push({ name: fileName, blob });
  }
  if (files.length > 1) files.push(await exportJpgArchive(name, files));
  return files;
}

export function canShareJpgs(files) {
  return typeof navigator.share === 'function' && navigator.canShare?.({ files }) === true;
}

export function startDownload({ url, name }) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
}

export async function createCardRequest(card) {
  const blob = await jpgPage(card.name, [{ ...card, code: `${card.setCode}-${card.number}`, count: 1 }], 1, 1);
  return new File([blob], exportFilename(card.name, 'pedido.jpg'), { type: 'image/jpeg' });
}

async function exportJpgArchive(name, files) {
  const { zipSync } = await import('fflate');
  const entries = await Promise.all(files.map(async file => [file.name, new Uint8Array(await file.blob.arrayBuffer())]));
  return { name: exportFilename(name, 'faltantes-jpg.zip'),
    blob: new Blob([zipSync(Object.fromEntries(entries), { level: 0 })], { type: 'application/zip' }) };
}
