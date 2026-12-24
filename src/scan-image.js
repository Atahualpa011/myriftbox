import { exactScanTitle, reconcileScan, scanCodes, scanStamp, scanTitle } from './scan-text.js';
import { cardReadingModels } from '../shared/scan-languages.js';
import { hasFoilEvidence } from './scan-finish.js';
import { loadVisualIndex, scanVisualFrames, scanVisualPhoto } from './scan-visual.js';
import { centeredCardRegion, detectCardRegions, detectSleeveRegion, extractCardRegion } from './scan-framing.js';

function canvasFrom(source, x, y, width, height, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function captureCard(video, maxSize = 1500) {
  const view = video.getBoundingClientRect();
  if (!video.videoWidth || !video.videoHeight || !view.width || !view.height) {
    throw new Error('Dale un momento a la cámara para enfocar.');
  }
  const cover = Math.max(view.width / video.videoWidth, view.height / video.videoHeight);
  const width = view.width / cover;
  const height = view.height / cover;
  const x = (video.videoWidth - width) / 2;
  const y = (video.videoHeight - height) / 2;
  return canvasFrom(video, x, y, width, height, Math.min(1, maxSize / Math.max(width, height)));
}

export async function openCardPhoto(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('Elegí una foto de hasta 25 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    return canvasFrom(bitmap, 0, 0, bitmap.width, bitmap.height, Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)));
  } finally {
    bitmap.close();
  }
}

function strip(card, left, top, width, height, targetWidth) {
  return canvasFrom(card, card.width * left, card.height * top, card.width * width, card.height * height,
    targetWidth / (card.width * width));
}

function contrast(canvas) {
  const context = canvas.getContext('2d', { alpha: false });
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const levels = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    const value = (54 * data[i] + 183 * data[i + 1] + 19 * data[i + 2]) >> 8;
    levels[value] += 1;
    data[i] = value;
  }
  function percentile(portion) {
    let count = (data.length / 4) * portion;
    return levels.findIndex(level => (count -= level) <= 0);
  }
  const black = percentile(.025);
  const white = percentile(.997);
  const invert = percentile(.5) < (black + white) / 2;
  const scale = 255 / Math.max(45, white - black);
  for (let i = 0; i < data.length; i += 4) {
    const value = (data[i] - black) * scale;
    data[i] = data[i + 1] = data[i + 2] = invert ? 255 - value : value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function footerLine(canvas) {
  const { width, height } = canvas;
  const context = canvas.getContext('2d');
  const { data } = context.getImageData(0, 0, width, height);
  const left = Math.round(width * .07);
  const right = Math.round(width * .88);
  let bottom = -1;
  let top = -1;
  for (let y = height - 1; y >= 0; y--) {
    let runs = 0;
    let dark = 0;
    let previous = false;
    for (let x = left; x < right; x++) {
      const ink = data[(y * width + x) * 4] < 145;
      if (ink && !previous) runs++;
      if (ink) dark++;
      previous = ink;
    }
    if (runs >= 6 && dark >= width * .035 && dark <= width * .42) {
      if (bottom < 0) bottom = y;
      top = y;
    } else if (top >= 0 && top - y > 4) {
      if (bottom - top >= 5) break;
      bottom = top = -1;
    }
  }
  if (bottom - top < 5) return null;

  const before = Math.max(0, top - Math.round(width * .03));
  const after = Math.min(height, bottom + Math.round(width * .016));
  const band = document.createElement('canvas');
  band.width = right - left + 24;
  band.height = after - before + 24;
  const target = band.getContext('2d', { alpha: false });
  target.fillStyle = '#fff';
  target.fillRect(0, 0, band.width, band.height);
  target.drawImage(canvas, left, before, right - left, after - before, 12, 12, right - left, after - before);
  return band;
}

function turned(card, degrees) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = Math.abs(degrees) === 90 ? [card.height, card.width] : [card.width, card.height];
  const context = canvas.getContext('2d', { alpha: false });
  context.translate(canvas.width / 2, canvas.height / 2);
  context.rotate(degrees * Math.PI / 180);
  context.drawImage(card, -card.width / 2, -card.height / 2);
  return canvas;
}

async function withCardReader(signal, useReader, readingLanguage) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  signal.throwIfAborted();
  const path = new URL('/ocr/', window.location.origin).href;
  let worker;
  let closed = false;
  let rejectReading;
  const interrupted = new Promise((_resolve, reject) => { rejectReading = reject; });
  const interrupt = () => rejectReading(signal.reason);
  signal.addEventListener('abort', interrupt, { once: true });
  async function waitFor(operation, milliseconds) {
    let timer;
    const timeout = new Promise((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('OCR timeout')), milliseconds);
    });
    try {
      return await Promise.race([operation, interrupted, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    const model = cardReadingModels[readingLanguage] ?? 'eng';
    const models = readingLanguage === 'ZH' ? [model, 'chi_tra', 'eng'] : model === 'eng' ? 'eng' : [model, 'eng'];
    const ready = createWorker(models, OEM.LSTM_ONLY, {
      workerPath: path + 'worker.min.js',
      corePath: path,
      langPath: path,
      workerBlobURL: false,
      errorHandler: rejectReading,
    }).then(async instance => {
      if (closed) {
        await instance.terminate();
        throw new Error('OCR closed');
      }
      return instance;
    });
    worker = await waitFor(ready, 30_000);
    let currentMode;
    const read = async (image, line = false) => {
      const mode = line ? PSM.SINGLE_LINE : PSM.SPARSE_TEXT;
      if (mode !== currentMode) {
        await waitFor(worker.setParameters({ tessedit_pageseg_mode: mode }), 4000);
        currentMode = mode;
      }
      signal.throwIfAborted();
      // Tesseract defers posting canvas inputs until their blob is encoded.
      // Encode here so canceling the scan can stop before a job is posted.
      const blob = await waitFor(new Promise(resolve => image.toBlob(resolve, 'image/png')), 7000);
      if (!blob) throw new Error('Could not encode the OCR crop');
      const pixels = new Uint8Array(await waitFor(blob.arrayBuffer(), 4000));
      signal.throwIfAborted();
      return (await waitFor(worker.recognize(pixels), 7000)).data.text;
    };
    return await useReader(read);
  } finally {
    closed = true;
    signal.removeEventListener('abort', interrupt);
    if (worker) await worker.terminate().catch(() => {});
  }
}

async function readFooter(read, card, sets, broad = false) {
  const landscape = card.width > card.height;
  if (landscape) {
    const top = broad ? .916 : .941;
    const image = contrast(strip(card, .008, top, broad ? .48 : .34, .997 - top, 1050));
    return scanCodes(await read(footerLine(image) ?? image, true), sets);
  }
  const top = broad ? .79 : .89;
  const image = contrast(strip(card, .035, top, broad ? .71 : .36, .98 - top, broad ? 1050 : 740));
  const line = footerLine(image);
  if (line) return scanCodes(await read(line, true), sets);
  // A reflected patch can interrupt the horizontal ink run used to locate the footer.
  return broad ? scanCodes(await read(image), sets) : [];
}

const readTitle = async (read, card) => scanTitle(await read(strip(card, .05, .39, .90, .31, 1000)));

async function readPrintedName(read, card, broad, raw = false) {
  const landscape = card.width > card.height;
  const top = landscape ? .704 : .575;
  const image = strip(card, landscape ? .035 : .105, broad ? top - .06 : top, .715, broad ? .19 : landscape ? .104 : .074, 840);
  return scanTitle(await read(raw ? image : contrast(image), !broad));
}

async function readEditionStamp(read, card, candidates) {
  if (candidates.length < 2 || !candidates.some(printing => printing.promo)) return null;
  if (candidates.some(printing => ['top8', 'champion'].includes(printing.edition))) {
    const tight = strip(card, .586, .463, .35, .047, 670);
    const right = contrast(strip(card, .62, .405, .35, .145, 670));
    const rank = scanStamp(await read(tight, true)) || scanStamp(await read(contrast(tight), true)) || scanStamp(await read(right));
    if (rank) return rank;
  }
  if (candidates.some(printing => printing.edition === 'launch')) {
    const launch = scanStamp(await read(contrast(strip(card, .65, .54, .32, .16, 620))));
    if (launch) return launch;
  }
  const badge = contrast(strip(card, .425, .892, .15, .089, 460));
  return scanStamp(await read(badge));
}

async function matchPrintedName(read, card, findName, cache, code, { broad = false, raw = false } = {}) {
  if (!findName) return null;
  const name = await readPrintedName(read, card, broad, raw);
  if (!name) return null;
  const key = `${code?.setCode ?? ''}:${name}`;
  if (!cache.has(key)) cache.set(key, await findName(name, code?.setCode));
  const codes = cache.get(key);
  return { codes, name };
}

function sampleFinish(card) {
  const region = strip(card, .18, .10, .64, .44, 30);
  return region.getContext('2d').getImageData(0, 0, region.width, region.height).data;
}

function withFinePrint(result, frame, sets, candidates) {
  if (candidates.length > 1 && candidates.some(printing => printing.promo)) {
    result.readFinePrint = signal => withCardReader(signal, async read => {
      const [selected] = result.codes;
      const footer = await readFooter(read, frame, sets);
      const same = footer.find(code => code.setCode === selected.setCode && code.number === selected.number);
      const stamp = await readEditionStamp(read, frame, candidates);
      return { promo: same?.promo || Boolean(stamp), stamp, language: same?.language };
    });
  }
  return result;
}

async function resolvePrinting(card, result, { signal, sets, getDetails, sampleFrames, requireCatalog = false }) {
  if (result.codes.length !== 1) return result;
  const details = result.details ?? await getDetails(result.codes[0]);
  signal.throwIfAborted();
  const candidates = details?.catalog.candidates ?? [];
  if (requireCatalog && !candidates.length) return null;
  const twoFinishes = candidates.some(printing => printing.finishes?.includes('foil') && printing.finishes.includes('normal'));
  const guess = { ...result, details, name: candidates[0]?.name ?? result.name,
    foilEvidence: Boolean(twoFinishes && sampleFrames && hasFoilEvidence(sampleFrames())) };
  return withFinePrint(guess, card, sets, candidates);
}

async function visualIndex(signal) {
  const index = await Promise.race([loadVisualIndex(), new Promise(resolve => setTimeout(resolve, 700))]);
  signal.throwIfAborted();
  return index;
}

async function resolveVisualMatch(match, { signal, sets, getDetails }) {
  function crop(source) {
    const card = match.region ? extractCardRegion(source, match.region) : source;
    return match.rotation ? turned(card, match.rotation) : card;
  }
  const frame = crop(match.frame);
  const imageId = match.best.id;
  const codes = match.codes.map(({ setCode, number, total }) => ({ setCode, number, total }));
  let selected = codes.length === 1 ? codes[0] : null;
  if (!selected && !match.recentFrames) {
    selected = await withCardReader(signal, async read => {
      const narrow = await readFooter(read, frame, sets);
      const observed = narrow.length ? narrow : await readFooter(read, frame, sets, true);
      return observed.find(code => codes.some(candidate => candidate.setCode === code.setCode && candidate.number === code.number));
    }).catch(() => null);
  }
  signal.throwIfAborted();
  if (!selected) {
    const details = await getDetails(codes[0]);
    signal.throwIfAborted();
    const candidates = details?.catalog.candidates ?? [];
    const name = candidates.find(candidate => candidate.id === match.best.id)?.name ?? candidates[0]?.name ?? '';
    return { codes, name, imageId, visual: true };
  }

  const details = await getDetails(selected);
  if (!details?.catalog.candidates.length) return null;
  signal.throwIfAborted();
  const twoFinishes = details.catalog.candidates.some(printing => printing.finishes?.includes('foil') && printing.finishes.includes('normal'));
  const samples = twoFinishes && match.recentFrames ? match.recentFrames.map(source => sampleFinish(crop(source))) : [];
  const result = { codes: [selected], name: '', imageId, details, visual: true, foilEvidence: hasFoilEvidence(samples) };
  return withFinePrint(result, frame, sets, details.catalog.candidates);
}

export async function recognizeCard(card, { signal, stage, sets, getDetails, findName, readingLanguage }) {
  const index = await visualIndex(signal);
  const match = index && await scanVisualPhoto(card, index);
  if (match) {
    const visual = await resolveVisualMatch(match, { signal, sets, getDetails });
    if (visual) return visual;
  }
  return withCardReader(signal, async read => {
    stage('Leyendo la carta…');
    const names = new Map();
    let fallback;
    let observedName = '';
    for (const candidate of [card, turned(card, 180)]) {
      const codes = await readFooter(read, candidate, sets);
      const found = codes.length ? codes : await readFooter(read, candidate, sets, true);
      const code = found.length === 1 ? found[0] : undefined;
      const name = await matchPrintedName(read, candidate, findName, names, code);
      if (name && !observedName) observedName = name.name;
      const checked = reconcileScan(code, name);
      const conflict = !checked && name?.codes.some(card => exactScanTitle(card, name.name));
      const complete = code && code.observedNumber === code.number && !code.inferredSet && !conflict;
      const candidateResult = checked ?? (complete ? { codes: [code], name: '' } : null);
      if (candidateResult) {
        const result = await resolvePrinting(candidate, candidateResult, { signal, sets, getDetails, requireCatalog: true });
        if (result) return result;
      }
      if (found.length && !fallback) fallback = { frame: candidate, codes: found, conflict };
    }
    const codes = fallback?.codes ?? scanCodes(await read(card), sets);
    const frame = fallback?.frame ?? card;
    const code = codes[0];
    if (codes.length === 1 && (code.observedNumber !== code.number || code.inferredSet || fallback?.conflict)) {
      return { codes, name: observedName, needsConfirmation: true };
    }
    return resolvePrinting(frame, { codes, name: observedName || (codes.length ? await readTitle(read, frame) : '') }, { signal, sets, getDetails });
  }, readingLanguage);
}

export async function scanCamera(getFrame, options) {
  const { signal, skip, ready, getVisualFrame = getFrame, maxDuration = 12_000 } = options;
  const indexTask = loadVisualIndex();
  signal.throwIfAborted();

  const visual = new AbortController();
  const text = new AbortController();
  const stop = () => { visual.abort(); text.abort(); };
  signal.addEventListener('abort', stop, { once: true });
  ready();
  try {
    const quick = (async () => {
      const index = await indexTask;
      if (visual.signal.aborted || !index) return null;
      const match = await scanVisualFrames(getVisualFrame, index, { signal: visual.signal, skip, duration: maxDuration });
      if (!match) return null;
      return resolveVisualMatch({ ...match, frame: getFrame() ?? match.frame }, { ...options, signal: visual.signal });
    })().catch(() => null);
    const reading = (async () => {
      const start = performance.now();
      await Promise.race([
        indexTask.then(index => index ? new Promise(resolve => setTimeout(resolve, 1450)) : null),
        new Promise(resolve => setTimeout(resolve, 1450)),
      ]);
      if (text.signal.aborted) return null;
      return scanCameraText(getFrame, { ...options, signal: text.signal, maxDuration: Math.max(500, maxDuration - (performance.now() - start)) });
    })().catch(() => null);
    const result = await Promise.race([
      quick.then(found => found ?? reading),
      reading.then(found => found && !found.needsConfirmation ? found : quick.then(match => match ?? found)),
    ]);
    signal.throwIfAborted();
    return result ?? { codes: [], name: '', needsConfirmation: true };
  } finally {
    stop();
    signal.removeEventListener('abort', stop);
  }
}

function scanCameraText(getFrame, { signal, sets, ready, slow, findName, getDetails, skip, readingLanguage, maxDuration = 12_000 }) {
  return withCardReader(signal, async read => {
    ready();
    const start = performance.now();
    let attempt = 0;
    let hinted = false;
    let previous;
    let lastFooterAt = -Infinity;
    const names = new Map();
    const recentFrames = [];
    let conflictingCode;
    let observedName = '';
    while (!signal.aborted && performance.now() - start < maxDuration) {
      const frame = getFrame();
      if (frame) {
        const cycle = Math.floor(attempt / 3);
        const pass = attempt++ % 3;
        const edge = detectCardRegions(frame)[0];
        const sleeve = pass !== 0 || edge?.landscape ? detectSleeveRegion(frame) : null;
        let found = sleeve ?? edge;
        if (sleeve && !sleeve.landscape) {
          const { width, height } = centeredCardRegion(frame, false, Math.max(sleeve.width, sleeve.height) * .94);
          found = { ...sleeve, width, height };
        }
        const portrait = centeredCardRegion(frame, false, .92);
        const landscape = centeredCardRegion(frame, true, .92);
        const layouts = found?.landscape ? [found, landscape, portrait]
          : [found ?? (frame.width > frame.height ? landscape : portrait), portrait, landscape];
        const region = layouts[cycle % layouts.length];
        const rotation = [0, 180, -90, 90][Math.floor(cycle / layouts.length) % 4];
        const crop = source => {
          if (!source) return null;
          const card = extractCardRegion(source, region);
          return rotation ? turned(card, rotation) : card;
        };
        const image = crop(frame);
        recentFrames.push(frame);
        if (recentFrames.length > 3) recentFrames.shift();
        const finish = result => resolvePrinting(image, result, { signal, sets, getDetails, requireCatalog: true,
          sampleFrames: () => recentFrames.filter(sample => Math.abs(sample.width / sample.height - frame.width / frame.height) < .1)
            .map(sample => sampleFinish(crop(sample))) });
        const codes = pass === 2 ? [] : await readFooter(read, image, sets, pass === 1);
        signal.throwIfAborted();
        const code = codes.length === 1 ? codes[0] : undefined;
        if (code && !skip(code)) {
          const repeated = code.setCode === previous?.setCode && code.number === previous.number;
          const confirmed = { ...code, language: code.language ?? (repeated ? previous.language : undefined),
            promo: code.promo || (repeated && previous.promo) };
          const key = `${code.setCode}-${code.number}`;
          if (repeated && code.observedNumber === code.number && !code.inferredSet
            && conflictingCode !== key && (image.width <= image.height || code.verifiedSet)) {
            const result = await finish({ codes: [confirmed], name: '' });
            if (result) return result;
          }
          previous = code;
          lastFooterAt = attempt;
          const match = await matchPrintedName(read, image, findName, names, confirmed, { raw: pass === 1 });
          if (match && !observedName) observedName = match.name;
          const checked = reconcileScan(confirmed, match);
          if (checked && !skip(checked.codes[0])) {
            const result = await finish(checked);
            if (result) return result;
          }
          if (match?.codes.some(card => exactScanTitle(card, match.name))) conflictingCode = key;
        }
        if (pass === 2) {
          const footer = attempt - lastFooterAt <= 2 ? previous : undefined;
          const named = await matchPrintedName(read, image, findName, names, footer, { broad: true, raw: cycle % 2 !== 0 });
          if (named && !observedName) observedName = named.name;
          const match = reconcileScan(footer, named);
          if (match) {
            match.codes = match.codes.filter(card => !skip(card));
            if (match.codes.length) {
              const result = await finish(match);
              if (result) return result;
            }
          }
        }
      }
      if (!hinted && performance.now() - start >= 3500) {
        hinted = true;
        slow();
      }
      await new Promise(resolve => setTimeout(resolve, 220));
    }
    signal.throwIfAborted();
    return { codes: previous ? [previous] : [], name: observedName, needsConfirmation: true };
  }, readingLanguage);
}
