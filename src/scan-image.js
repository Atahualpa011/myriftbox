import { scanCodes, scanTitle } from './scan-text.js';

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

export function captureCard(video, guide) {
  const view = video.getBoundingClientRect();
  const frame = guide.getBoundingClientRect();
  if (!video.videoWidth || !video.videoHeight || !view.width || !frame.width) {
    throw new Error('Dale un momento a la cámara para enfocar.');
  }
  const cover = Math.max(view.width / video.videoWidth, view.height / video.videoHeight);
  const left = (video.videoWidth * cover - view.width) / 2;
  const top = (video.videoHeight * cover - view.height) / 2;
  const x = Math.max(0, (frame.left - view.left + left) / cover);
  const y = Math.max(0, (frame.top - view.top + top) / cover);
  const width = Math.min(video.videoWidth - x, frame.width / cover);
  const height = Math.min(video.videoHeight - y, frame.height / cover);
  return canvasFrom(video, x, y, width, height, Math.min(1, 1500 / Math.max(width, height)));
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

async function withCardReader(signal, useReader) {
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
    const ready = createWorker('eng', OEM.LSTM_ONLY, {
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
    await waitFor(worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }), 5000);
    const read = async image => (await waitFor(worker.recognize(image), 10_000)).data.text;
    return await useReader(read);
  } finally {
    closed = true;
    signal.removeEventListener('abort', interrupt);
    if (worker) await worker.terminate().catch(() => {});
  }
}

const readCodes = async (read, card, width) => scanCodes(await read(strip(card, 0, .80, .88, .20, width)));
const readTitle = async (read, card) => scanTitle(await read(strip(card, .05, .39, .90, .31, 1000)));

export function recognizeCard(card, { signal, stage }) {
  return withCardReader(signal, async read => {
    stage('Leyendo la carta…');
    let codes = await readCodes(read, card, 1400);
    if (!codes.length) codes = scanCodes(await read(card));
    return { codes, name: codes.length ? await readTitle(read, card) : '' };
  });
}

export function scanCamera(getFrame, { signal, ready }) {
  return withCardReader(signal, async read => {
    ready();
    let previous;
    while (!signal.aborted) {
      const frame = getFrame();
      const codes = frame ? await readCodes(read, frame, 1150) : [];
      signal.throwIfAborted();
      const code = codes.length === 1 ? codes[0] : undefined;
      if (code && code.setCode === previous?.setCode && code.number === previous.number) {
        const confirmed = { ...code, language: code.language ?? previous.language };
        return { codes: [confirmed], name: await readTitle(read, frame) };
      }
      previous = code;
      await new Promise(resolve => setTimeout(resolve, 450));
    }
    signal.throwIfAborted();
  });
}
