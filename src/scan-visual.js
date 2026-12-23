import { describeCard, confidentVisualMatch, glareAwareDescription, recoverMovingGlare,
  visualHeight, visualMatches, visualSize, visualVersion, visualWidth } from '../shared/visual-card.js';
import { centeredCardRegion, detectCardRegions, detectSleeveRegion, drawCardRegion } from './scan-framing.js';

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

function cameraRegions(frame, outlines) {
  const regions = [];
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
  return regions;
}

export function rankCameraFrame(frame, index, rotation = 0, canvas = document.createElement('canvas'), outlines = detectCardRegions(frame)) {
  const context = getProbeContext(canvas);
  const sideways = Math.abs(rotation) === 90;
  const probes = cameraRegions(frame, outlines).map(region => {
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

export function matchDifficultFrame(frame, index, rotation = 0, ranked = [], canvas = document.createElement('canvas'), outlines = detectCardRegions(frame), earlierFrames = []) {
  const context = getProbeContext(canvas);
  const regions = [];
  const silhouette = detectSleeveRegion(frame);
  const silhouetteCrops = [];
  const centeredSilhouetteCrops = [];
  if (silhouette) {
    const fill = Math.max(silhouette.width, silhouette.height);
    const scales = silhouette.landscape ? [.94, .97, 1.01] : [.90, .94, .97, 1.01, 1.06];
    for (const turn of [0, -3, 3]) {
      const radians = turn * Math.PI / 180;
      const dx = (silhouette.x - .5) * frame.width;
      const dy = (silhouette.y - .5) * frame.height;
      const x = .5 + (dx * Math.cos(radians) - dy * Math.sin(radians)) / frame.width;
      const y = .5 + (dx * Math.sin(radians) + dy * Math.cos(radians)) / frame.height;
      for (const scale of scales) {
        const { width, height } = centeredCardRegion(frame, silhouette.landscape, fill * scale);
        const crop = { ...silhouette, width, height, angle: silhouette.angle + turn, x, y };
        regions.push(crop);
        silhouetteCrops.push(crop);
        if (scale === .97) centeredSilhouetteCrops.push(crop);
      }
    }
  }
  const refined = silhouette ? [] : detectCardRegions(frame, { sleeve: true });
  for (const landscape of [true, false]) {
    // The sleeve can be the strongest rectangle. Also try a crop inside it
    // and keep the same center while restoring the card proportions.
    const layouts = [...refined, ...outlines].filter(region => region.landscape === landscape);
    const sizes = layouts.filter((region, i) => !layouts.slice(0, i).some(other =>
      Math.abs(region.x - other.x) < .022 && Math.abs(region.y - other.y) < .018
      && Math.abs(region.angle - other.angle) <= 3 && Math.abs(region.width - other.width) < .035));
    sizes.sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height));
    for (const outline of sizes.slice(0, silhouette ? 1 : 2)) {
      const size = Math.max(outline.width, outline.height);
      for (const fill of [size, size * .94, size * 1.06]) {
        const { width, height } = centeredCardRegion(frame, landscape, fill);
        regions.push({ ...outline, width, height });
      }
    }
  }
  const first = ranked[0]?.region;
  if (first && !first.score) regions.push(first);
  const sideways = Math.abs(rotation) === 90;
  const probes = [];
  for (const region of regions) {
    drawCardRegion(context, frame, region, rotation);
    const landscape = sideways ? !region.landscape : region.landscape;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const description = glareAwareDescription(data, landscape, region);
    if (description) probes.push(description);
  }
  const glareRanking = visualMatches(probes, index, { glare: true });
  const reflected = confidentVisualMatch(glareRanking, { maxScore: .096, margin: .018 });
  if (reflected) return reflected;

  // A spurious crop can compete with a full silhouette on the same frame.
  const best = glareRanking[0];
  if (best?.score <= .09 && silhouetteCrops.includes(best.region)) {
    const probe = probes.find(entry => entry.region === best.region);
    const confirmed = confidentVisualMatch(visualMatches([probe], index, { glare: true }), { maxScore: .09, margin: .02 });
    if (confirmed) return confirmed;
  }

  // A sideways or off-center card can need the alternate framing even without glare.
  const clean = centeredSilhouetteCrops.map(region => {
    drawCardRegion(context, frame, region, rotation);
    const landscape = sideways ? !region.landscape : region.landscape;
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    return { landscape, vector: describeCard(data, landscape), region };
  });
  const aligned = confidentVisualMatch(visualMatches(clean, index), { maxScore: .098 });
  if (aligned || !earlierFrames.length) return aligned;

  const recovery = [];
  function pixels(source, region) {
    drawCardRegion(context, source, region, rotation);
    return context.getImageData(0, 0, canvas.width, canvas.height).data;
  }
  const framed = silhouette ? [.93, .97, 1].map(scale => {
    const { width, height } = centeredCardRegion(frame, silhouette.landscape, Math.max(silhouette.width, silhouette.height) * scale);
    return { ...silhouette, width, height };
  }) : outlines.slice(0, 2);
  if (first) framed.push(first);
  for (const region of framed) {
    const landscape = sideways ? !region.landscape : region.landscape;
    const current = pixels(frame, region);
    for (const earlier of earlierFrames) {
      if (earlier.width !== frame.width || earlier.height !== frame.height) continue;
      const restored = recoverMovingGlare(current, pixels(earlier, region));
      if (!restored) continue;
      const description = glareAwareDescription(restored, landscape, region);
      recovery.push({ landscape, region, vector: describeCard(restored, landscape), description });
    }
  }
  if (!recovery.length) return null;
  return confidentVisualMatch(visualMatches(recovery, index), { maxScore: .086, margin: .021 })
    ?? confidentVisualMatch(visualMatches(recovery.map(entry => entry.description).filter(Boolean), index, { glare: true }),
      { maxScore: .085, margin: .022 });
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function scanVisualFrames(getFrame, index, { signal, skip, duration }) {
  if (!index?.length) return null;
  const canvas = document.createElement('canvas');
  let seen;
  const recentFrames = [];
  const limit = performance.now() + duration;
  const rotations = [0, 0, -90, 0, 0, 90, 0, 0, 180];
  for (let attempt = 0; performance.now() < limit; attempt++) {
    signal.throwIfAborted();
    const rotation = seen?.next === attempt ? seen.rotation : rotations[attempt % rotations.length];
    const frame = getFrame();
    if (frame) {
      recentFrames.push(frame);
      if (recentFrames.length > 3) recentFrames.shift();
      const outlines = detectCardRegions(frame);
      const ranked = rankCameraFrame(frame, index, rotation, canvas, outlines);
      const normal = confidentVisualMatch(ranked) ?? confirmDetectedOutline(frame, ranked[0], index, rotation, canvas);
      const result = normal ?? ((attempt % 3 === 1 || rotation !== 0 || seen?.next === attempt)
        ? matchDifficultFrame(frame, index, rotation, ranked, canvas, outlines, recentFrames.slice(0, -1).reverse()) : null);
      if (result && !skip(result.best)) {
        const identity = `${result.best.setCode}-${result.best.number}`;
        const now = performance.now();
        if (seen?.identity === identity && now - seen.at < 1600) return { ...result, frame, rotation, recentFrames };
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
