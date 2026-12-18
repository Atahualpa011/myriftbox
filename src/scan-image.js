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

export async function recognizeCard(card, { signal, stage }) {
  const { createWorker, OEM, PSM } = await import('tesseract.js');
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30_000)]);
  deadline.throwIfAborted();
  const path = new URL('/ocr/', window.location.origin).href;
  let worker;
  let rejectReading;
  const interrupted = new Promise((_resolve, reject) => { rejectReading = reject; });
  const interrupt = () => rejectReading(deadline.reason);
  deadline.addEventListener('abort', interrupt, { once: true });
  try {
    const ready = createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: path + 'worker.min.js',
      corePath: path,
      langPath: path,
      workerBlobURL: false,
      errorHandler: rejectReading,
    }).then(async instance => {
      if (deadline.aborted) {
        await instance.terminate();
        deadline.throwIfAborted();
      }
      return instance;
    });
    worker = await Promise.race([ready, interrupted]);
    stage('Leyendo la carta…');
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }), interrupted]);
    const read = async image => (await Promise.race([worker.recognize(image), interrupted])).data.text;
    const lower = await read(strip(card, 0, .80, .88, .20, 1400));
    let codes = scanCodes(lower);
    if (!codes.length) codes = scanCodes(await read(card));
    const name = codes.length ? scanTitle(await read(strip(card, .05, .39, .90, .31, 1000))) : '';
    return { codes, name };
  } finally {
    deadline.removeEventListener('abort', interrupt);
    if (worker) await worker.terminate().catch(() => {});
  }
}
