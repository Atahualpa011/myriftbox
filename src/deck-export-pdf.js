import { PDFDocument, PageSizes, PrintScaling, StandardFonts, rgb } from 'pdf-lib';
import { number } from './api.js';
import { canvasBlob, contain, deckSections, exportFilename, fitText, listPageSize, loadCardArt, proxyPageSize } from './deck-export.js';

const mm = value => value * 72 / 25.4;
const black = rgb(.09, .11, .14);
const muted = rgb(.33, .37, .42);
const pale = rgb(.94, .95, .96);
const [pageWidth, pageHeight] = PageSizes.A4;

async function label(pdf, page, text, x, y, width, font, size, color = black) {
  try {
    const line = fitText(text, width, value => font.widthOfTextAtSize(value, size));
    page.drawText(line, { x, y, font, size, color });
  } catch {
    // The PDF's built-in typefaces cover Latin. Render other scripts with the browser's fonts.
    const canvas = document.createElement('canvas');
    const scale = 3;
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(size * 1.5 * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.font = `${size}px system-ui`;
    ctx.fillStyle = '#171c24';
    ctx.fillText(fitText(text, width, value => ctx.measureText(value).width), 0, size);
    const image = await pdf.embedPng(await (await canvasBlob(canvas, 'image/png')).arrayBuffer());
    page.drawImage(image, { x, y: y - size * .5, width, height: canvas.height / scale });
  }
}

function footer(page, font, index, total) {
  page.drawText(`${index}/${total}`, { x: pageWidth - 58, y: 22, font, size: 8, color: muted });
}

async function listPages(pdf, deck, plan, fonts) {
  const { regular, bold } = fonts;
  const title = plan.option === 'deck' ? 'Mazo completo' : 'Cartas faltantes';
  const columns = [28, 72, 365, 460];
  for (let index = 0; index < plan.pages; index++) {
    const page = pdf.addPage(PageSizes.A4);
    page.drawText(title, { x: 28, y: 802, font: bold, size: 19, color: black });
    await label(pdf, page, deck.name, 28, 780, pageWidth - 56, regular, 12, muted);
    page.drawText(`${number.format(plan.copies)} copias · ${number.format(plan.rows.length)} entradas`,
      { x: 28, y: 761, font: regular, size: 9, color: muted });
    page.drawRectangle({ x: 28, y: 729, width: pageWidth - 56, height: 18, color: pale });
    ['Cant.', 'Carta', 'Código', 'Sección'].forEach((heading, column) => {
      page.drawText(heading, { x: columns[column], y: 735, font: bold, size: 9, color: black });
    });
    const rows = plan.rows.slice(index * listPageSize, (index + 1) * listPageSize);
    for (const [line, row] of rows.entries()) {
      const y = 715 - line * 16.25;
      if (line % 2 === 1) page.drawRectangle({ x: 28, y: y - 3.5, width: pageWidth - 56, height: 16, color: pale });
      page.drawText(row.count == null ? '-' : number.format(row.count), { x: columns[0], y, font: bold, size: 9, color: black });
      await label(pdf, page, row.name, columns[1], y, 282, regular, 9.5);
      if (row.code) await label(pdf, page, row.code, columns[2], y, 88, regular, 9, muted);
      page.drawText(row.issue ? 'Por revisar' : deckSections[row.section], { x: columns[3], y, font: regular, size: 9, color: muted });
    }
    page.drawText('MyRiftBox', { x: 28, y: 22, font: bold, size: 8, color: muted });
    footer(page, regular, index + 1, plan.pages);
  }
}

function cutMarks(page, x, y, width, height) {
  for (const dx of [0, width]) {
    for (const dy of [0, height]) {
      const start = { x: x + dx, y: y + dy };
      const style = { start, color: muted, thickness: .4 };
      page.drawLine({ ...style, end: { x: start.x + mm(dx ? .95 : -.95), y: start.y } });
      page.drawLine({ ...style, end: { x: start.x, y: start.y + mm(dy ? .95 : -.95) } });
    }
  }
}

async function proxyImage(pdf, id) {
  const image = await loadCardArt(id);
  if (!image) return null;
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0);
  const blob = await canvasBlob(canvas, 'image/jpeg', .94);
  return pdf.embedJpg(await blob.arrayBuffer());
}

async function proxyPages(pdf, plan, fonts) {
  const { regular, bold } = fonts;
  const width = mm(63);
  const height = mm(88);
  const gutter = mm(2);
  const marginX = (pageWidth - width * 3 - gutter * 2) / 2;
  const marginY = (pageHeight - height * 3 - gutter * 2) / 2;
  const cards = plan.rows.flatMap(row => Array.from({ length: row.count }, () => row));
  const cache = new Map();
  for (let index = 0; index < plan.pages; index++) {
    const page = pdf.addPage(PageSizes.A4);
    const rows = cards.slice(index * proxyPageSize, (index + 1) * proxyPageSize);
    const art = await Promise.all(rows.map(row => {
      if (!row.imageId) return null;
      if (!cache.has(row.imageId)) cache.set(row.imageId, proxyImage(pdf, row.imageId));
      return cache.get(row.imageId);
    }));
    for (const [slot, row] of rows.entries()) {
      const x = marginX + (width + gutter) * (slot % 3);
      const y = pageHeight - marginY - height - (height + gutter) * Math.floor(slot / 3);
      cutMarks(page, x, y, width, height);
      page.drawRectangle({ x: x + 3, y: y + 3, width: width - 6, height: height - 6, borderColor: muted, borderWidth: .5 });
      page.drawRectangle({ x: x + 3, y: y + 3, width: width - 6, height: 20, color: pale });
      page.drawText('PROXY', { x: x + 11, y: y + 10, font: bold, size: 9, color: black });
      if (row.code) await label(pdf, page, row.code, x + 63, y + 10, width - 75, regular, 8, muted);
      await label(pdf, page, row.name, x + 11, y + height - 21, width - 22, bold, 10.5);
      const image = art[slot];
      const artHeight = height - 60;
      if (image) {
        const size = contain(image.width, image.height, width - 30, artHeight);
        page.drawImage(image, { x: x + (width - size.width) / 2, y: y + 29 + (artHeight - size.height) / 2, ...size });
      } else {
        const notice = row.issue ? 'Carta por revisar' : 'Imagen no disponible';
        page.drawText(notice, { x: x + 11, y: y + height / 2, font: regular, size: 9, color: muted });
      }
    }
    page.drawText('MyRiftBox · Imprimir A4 al 100% · Arte de cartas © Riot Games', { x: marginX, y: 22, font: regular, size: 8, color: muted });
    footer(page, regular, index + 1, plan.pages);
  }
}

export async function exportPdf(deck, plan) {
  const pdf = await PDFDocument.create();
  const title = plan.option === 'deck' ? 'Mazo completo' : 'Cartas faltantes';
  pdf.setTitle(`${title} - ${deck.name}`);
  pdf.setCreator('MyRiftBox');
  pdf.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const fonts = { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const proxy = plan.layout === 'proxy';
  if (proxy) await proxyPages(pdf, plan, fonts);
  else await listPages(pdf, deck, plan, fonts);
  const suffix = `${plan.option === 'deck' ? 'mazo' : 'faltantes'}-${proxy ? 'proxies' : 'listado'}.pdf`;
  return { name: exportFilename(deck.name, suffix), blob: new Blob([await pdf.save()], { type: 'application/pdf' }) };
}
