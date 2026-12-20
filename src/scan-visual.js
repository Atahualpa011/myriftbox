import { describeCard, confidentVisualMatch, visualHeight, visualMatches, visualSize, visualVersion, visualWidth } from '../shared/visual-card.js';
import { centeredCardRegion, detectCardRegions, drawCardRegion } from './scan-framing.js';

let cachedIndex;
let pendingIndex;
let retryAt = 0;

export function loadVisualIndex() {
  if (cachedIndex || Date.now() < retryAt) return Promise.resolve(cachedIndex ?? null);
  if (pendingIndex) return pendingIndex;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  pendingIndex = fetch('/api/scan/visual-index', { signal: controller.signal }).then(async response => {
    if (!response.ok) return null;
    const index = unpackVisualIndex(await response.json());
    if (index.length) cachedIndex = index;
    return cachedIndex ?? null;
  }).catch(() => null).finally(() => {
    clearTimeout(timer);
    pendingIndex = null;
    if (!cachedIndex) retryAt = Date.now() + 30_000;
  });
  return pendingIndex;
}

export function unpackVisualIndex(data) {
  if (data?.version !== visualVersion || !Array.isArray(data.entries)) return [];
  return data.entries.flatMap(([id, family, setCode, number, total, landscape, packed]) => {
    const vector = Uint8Array.from(atob(packed), character => character.charCodeAt(0));
    return vector.length === visualSize ? [{ id, family, setCode, number, total, landscape, vector }] : [];
  });
}

const crops = [
  { scale: .92 }, { scale: .84 }, { scale: .99 }, { scale: .75 }, { scale: .67 },
  { scale: .84, dx: -.044 }, { scale: .84, dx: .044 },
  { scale: .84, dy: -.045 }, { scale: .84, dy: .045 },
  { scale: .84, angle: 7 }, { scale: .84, angle: -7 },
];

function probe(canvas, context, frame, { scale, scaleY = scale, dx = 0, dy = 0, angle = 0 }, rotation) {
  const sideways = Math.abs(rotation) === 90;
  const landscape = sideways ? frame.width < frame.height : frame.width > frame.height;
  const cropWidth = scale * (sideways ? frame.height : frame.width);
  const cropHeight = scaleY * (sideways ? frame.width : frame.height);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = '#171719';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.translate(canvas.width / 2, canvas.height / 2);
  context.scale(canvas.width / cropWidth, canvas.height / cropHeight);
  context.rotate((angle + rotation) * Math.PI / 180);
  context.drawImage(frame, -(0.5 + dx) * frame.width, -(0.5 + dy) * frame.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return { landscape, vector: describeCard(pixels, landscape) };
}

function level(pixels, width, x, y) {
  const i = (y * width + x) * 4;
  return (54 * pixels[i] + 183 * pixels[i + 1] + 19 * pixels[i + 2]) >> 8;
}

function edgePosition(pixels, width, height, vertical, near) {
  const axis = vertical ? width : height;
  const across = vertical ? height : width;
  const start = Math.max(2, Math.floor(axis * (near ? .015 : .68)));
  const end = Math.min(axis - 2, Math.ceil(axis * (near ? .32 : .985)));
  let best = { at: start, strength: 0 };
  for (let at = start; at < end; at++) {
    let strength = 0;
    for (let i = Math.floor(across * .23); i < across * .77; i++) {
      const difference = vertical ? level(pixels, width, at + 1, i) - level(pixels, width, at - 1, i)
        : level(pixels, width, i, at + 1) - level(pixels, width, i, at - 1);
      strength += Math.abs(difference) + Math.max(0, (near ? -difference : difference)) * .5;
    }
    if (strength > best.strength) best = { at, strength };
  }
  return { at: best.at / axis, strength: best.strength / (across * .54) };
}

function straightenFrame(frame) {
  const sample = document.createElement('canvas');
  sample.width = 70;
  sample.height = Math.round(sample.width * frame.height / frame.width);
  const context = sample.getContext('2d', { alpha: false, willReadFrequently: true });
  const { width, height } = sample;
  let best;
  for (const degrees of [0, -5, 5, -10, 10, -15, 15]) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#171719';
    context.fillRect(0, 0, width, height);
    context.translate(width / 2, height / 2);
    context.rotate(degrees * Math.PI / 180);
    context.drawImage(frame, -width / 2, -height / 2, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const left = edgePosition(pixels, width, height, true, true);
    const right = edgePosition(pixels, width, height, true, false);
    const top = edgePosition(pixels, width, height, false, true);
    const bottom = edgePosition(pixels, width, height, false, false);
    const scale = right.at - left.at;
    const scaleY = bottom.at - top.at;
    if (scale < .58 || scaleY < .58 || Math.abs(scale - scaleY) > .12) continue;
    const strength = Math.min(left.strength, right.strength, top.strength, bottom.strength);
    const score = strength - Math.abs(scale - scaleY) * 95;
    if (!best || score > best.score) best = { score, scale, scaleY, degrees,
      dx: (left.at + right.at - 1) / 2, dy: (top.at + bottom.at - 1) / 2 };
  }
  if (!best || best.score < 12) return null;
  const straightened = document.createElement('canvas');
  straightened.width = frame.width;
  straightened.height = frame.height;
  const output = straightened.getContext('2d', { alpha: false });
  output.translate(frame.width / 2, frame.height / 2);
  output.rotate(best.degrees * Math.PI / 180);
  output.drawImage(frame, -frame.width / 2, -frame.height / 2);
  return { frame: straightened, crop: best };
}

function getProbeContext(canvas) {
  if (canvas.width !== visualWidth || canvas.height !== visualHeight) {
    canvas.width = visualWidth;
    canvas.height = visualHeight;
  }
  return canvas.getContext('2d', { alpha: false, willReadFrequently: true });
}

export function rankVisualFrame(frame, index, rotation = 0, canvas = document.createElement('canvas')) {
  const context = getProbeContext(canvas);
  const observations = crops.map(crop => probe(canvas, context, frame, crop, rotation));
  const aligned = rotation === 0 ? straightenFrame(frame) : null;
  if (aligned) {
    for (const padding of [0, .04, .08]) {
      const crop = { ...aligned.crop, scale: aligned.crop.scale + padding, scaleY: aligned.crop.scaleY + padding };
      observations.push(probe(canvas, context, aligned.frame, crop, 0));
    }
  }
  return visualMatches(observations, index);
}

export function rankCameraFrame(frame, index, rotation = 0, canvas = document.createElement('canvas')) {
  const context = getProbeContext(canvas);
  const regions = [];
  const outlines = detectCardRegions(frame);
  for (const detected of outlines) {
    regions.push(detected);
    // The detector may lock onto the inner border. Compare one larger crop too.
    regions.push({ ...detected, width: detected.width * 1.05, height: detected.height * 1.05 });
  }
  for (const landscape of [false, true]) {
    const outline = outlines.find(region => region.landscape === landscape && Math.max(region.width, region.height) >= .82);
    if (outline) {
      const fill = Math.min(.97, Math.max(outline.width, outline.height) * 1.08);
      const aspect = centeredCardRegion(frame, landscape, fill);
      for (const turn of [0, -4, 4]) {
        regions.push({ ...outline, width: aspect.width, height: aspect.height, angle: outline.angle + turn });
      }
    }
    for (const fill of [.92, .79, .66]) regions.push(centeredCardRegion(frame, landscape, fill));
  }
  const sideways = Math.abs(rotation) === 90;
  const probes = regions.map(region => {
    drawCardRegion(context, frame, region, rotation);
    const landscape = sideways ? !region.landscape : region.landscape;
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    return { landscape, vector: describeCard(pixels, landscape), region };
  });
  return visualMatches(probes, index);
}

function confirmDetectedOutline(frame, best, index, rotation, canvas) {
  // A crop of the artwork alone can compete with an entire detected card in the other orientation.
  const region = best?.region;
  if (!region?.score || best.score > .094 || Math.max(region.width, region.height) < .82) return null;
  const context = getProbeContext(canvas);
  drawCardRegion(context, frame, region, rotation);
  const landscape = Math.abs(rotation) === 90 ? !region.landscape : region.landscape;
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const vector = describeCard(pixels, landscape);
  return confidentVisualMatch(visualMatches([{ landscape, vector, region }], index), { maxScore: .094, margin: .02 });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function scanVisualFrames(getFrame, index, { signal, skip, duration }) {
  if (!index?.length) return null;
  const canvas = document.createElement('canvas');
  let seen;
  const recentFrames = [];
  const limit = performance.now() + duration;
  const rotations = [0, 0, 180, 0, 0, 90, 0, 0, -90];
  for (let attempt = 0; performance.now() < limit; attempt++) {
    signal.throwIfAborted();
    const rotation = seen?.next === attempt ? seen.rotation : rotations[attempt % rotations.length];
    const frame = getFrame();
    if (frame) {
      recentFrames.push(frame);
      if (recentFrames.length > 3) recentFrames.shift();
      const ranked = rankCameraFrame(frame, index, rotation, canvas);
      const result = confidentVisualMatch(ranked) ?? confirmDetectedOutline(frame, ranked[0], index, rotation, canvas);
      if (result && !skip(result.best)) {
        const identity = `${result.best.setCode}-${result.best.number}`;
        const now = performance.now();
        if (seen?.identity === identity && now - seen.at < 950) return { ...result, frame, rotation, recentFrames };
        seen = { identity, at: now, rotation, next: attempt + 1 };
      }
    }
    if (performance.now() < limit) await sleep(75);
  }
  return null;
}

export async function scanVisualPhoto(frame, index) {
  if (!index?.length) return null;
  const canvas = document.createElement('canvas');
  for (const rotation of [0, 180, 90, -90]) {
    const result = confidentVisualMatch(rankVisualFrame(frame, index, rotation, canvas));
    if (result) return { ...result, frame, rotation };
  }
  return null;
}
