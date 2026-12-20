const cardRatio = 63 / 88;

export function centeredCardRegion(frame, landscape, fill = .88) {
  const ratio = landscape ? 1 / cardRatio : cardRatio;
  const width = Math.min(frame.width, frame.height * ratio) * fill;
  const height = width / ratio;
  return { x: .5, y: .5, width: width / frame.width, height: height / frame.height, angle: 0, landscape };
}

function lumaAt(pixels, width, x, y) {
  const i = (y * width + x) * 4;
  return (54 * pixels[i] + 183 * pixels[i + 1] + 19 * pixels[i + 2]) >> 8;
}

function edges(pixels, width, height, vertical, beforeCenter, sleeve) {
  const axis = vertical ? width : height;
  const across = vertical ? height : width;
  const from = Math.max(2, Math.floor(axis * (beforeCenter ? .025 : .51)));
  const to = Math.min(axis - 2, Math.ceil(axis * (beforeCenter ? .49 : .975)));
  const strengths = [];
  const first = Math.floor(across * .25);
  const last = Math.ceil(across * .75);
  for (let at = from; at < to; at++) {
    let change = 0;
    let consistency = 0;
    for (let offset = first; offset < last; offset++) {
      let difference = vertical ? lumaAt(pixels, width, at + 1, offset) - lumaAt(pixels, width, at - 1, offset)
        : lumaAt(pixels, width, offset, at + 1) - lumaAt(pixels, width, offset, at - 1);
      if (sleeve) difference = Math.max(-52, Math.min(52, difference));
      change += Math.abs(difference);
      consistency += difference;
    }
    strengths.push({ at, score: (change + Math.abs(consistency) * .45) / (last - first) });
  }
  strengths.sort((a, b) => b.score - a.score);
  const selected = [];
  for (const edge of strengths) {
    if (edge.score < 8 || selected.some(entry => Math.abs(entry.at - edge.at) < 3)) continue;
    selected.push(edge);
    if (selected.length === 5) break;
  }
  return selected;
}

export function detectCardRegions(frame, { sleeve = false } = {}) {
  const sample = document.createElement('canvas');
  sample.width = 76;
  sample.height = Math.max(42, Math.round(sample.width * frame.height / frame.width));
  const { width, height } = sample;
  const context = sample.getContext('2d', { alpha: false, willReadFrequently: true });
  const frameRatio = frame.width / frame.height;
  const matches = new Map();
  const angles = sleeve ? [0, -3, 3, -6, 6, -9, 9, -12, 12, -15, 15] : [0, -6, 6, -12, 12];
  for (const angle of angles) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#171719';
    context.fillRect(0, 0, width, height);
    context.translate(width / 2, height / 2);
    context.scale(width / frame.width, height / frame.height);
    context.rotate(angle * Math.PI / 180);
    context.drawImage(frame, -frame.width / 2, -frame.height / 2);
    const pixels = context.getImageData(0, 0, width, height).data;
    const left = edges(pixels, width, height, true, true, sleeve);
    const right = edges(pixels, width, height, true, false, sleeve);
    const top = edges(pixels, width, height, false, true, sleeve);
    const bottom = edges(pixels, width, height, false, false, sleeve);
    for (const l of left) for (const r of right) for (const t of top) for (const b of bottom) {
      const w = (r.at - l.at) / width;
      const h = (b.at - t.at) / height;
      const fill = Math.max(w, h);
      if (fill < .46 || Math.min(w, h) < .27) continue;
      const ratio = w * frameRatio / h;
      const landscape = ratio > 1;
      const expected = landscape ? 1 / cardRatio : cardRatio;
      const error = Math.abs(Math.log(ratio / expected));
      if (error > (sleeve ? .10 : .16)) continue;
      const x = (l.at + r.at) / (2 * width);
      const y = (t.at + b.at) / (2 * height);
      const edge = Math.min(l.score, r.score, t.score, b.score);
      const average = (l.score + r.score + t.score + b.score) / 4;
      const score = .68 * edge + .32 * average - error * 84 - Math.abs(angle) * .15 + fill * (sleeve ? 34 : 20);
      // Keep a larger candidate even if the artwork produces stronger edges than the outside border.
      const size = fill >= .82 ? 'large' : fill >= .66 ? 'medium' : 'small';
      const key = (landscape ? 'horizontal-' : 'vertical-') + size;
      if (edge >= 8 && score > (matches.get(key)?.score ?? 0)) {
        matches.set(key, { x, y, width: w, height: h, angle, landscape, score });
      }
    }
  }
  return [...matches.values()].sort((a, b) => b.score - a.score);
}


export function detectSleeveRegion(frame) {
  const sample = document.createElement('canvas');
  sample.width = 56;
  sample.height = Math.max(36, Math.round(sample.width * frame.height / frame.width));
  const { width, height } = sample;
  const context = sample.getContext('2d', { alpha: false, willReadFrequently: true });
  context.drawImage(frame, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = y * width * 4;
    const far = row + (width - 2) * 4;
    for (let x = 2; x < width - 2; x++) {
      const position = x / (width - 1);
      let difference = 0;
      for (let channel = 0; channel < 3; channel++) {
        const left = (data[row + channel] + data[row + 4 + channel]) / 2;
        const right = (data[far + channel] + data[far + 4 + channel]) / 2;
        difference += Math.abs(data[row + x * 4 + channel] - (left + (right - left) * position));
      }
      if (difference >= 66) mask[y * width + x] = 1;
    }
  }

  let main = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const points = [i];
    mask[i] = 0;
    for (let n = 0; n < points.length; n++) {
      const at = points[n];
      for (const neighbor of [at - 1, at + 1, at - width, at + width]) {
        // The unmarked left and right columns also prevent wraparound.
        if (!mask[neighbor]) continue;
        mask[neighbor] = 0;
        points.push(neighbor);
      }
    }
    if (points.length > main.length) main = points;
  }

  if (main.length < width * height * .14) return null;
  const points = main.map(at => ({ x: at % width + .5 - width / 2, y: Math.floor(at / width) + .5 - height / 2 }));
  let best;
  for (const angle of [0, -3, 3, -6, 6, -9, 9, -12, 12, -15, 15]) {
    const radians = angle * Math.PI / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const xs = points.map(({ x, y }) => x * cos - y * sin).sort((a, b) => a - b);
    const ys = points.map(({ x, y }) => x * sin + y * cos).sort((a, b) => a - b);
    const low = Math.floor(points.length * .012);
    const high = points.length - low - 1;
    const w = (xs[high] - xs[low] + 1) / width;
    const h = (ys[high] - ys[low] + 1) / height;
    const ratio = w * frame.width / (h * frame.height);
    const landscape = ratio > 1;
    const error = Math.abs(Math.log(ratio / (landscape ? 1 / cardRatio : cardRatio)));
    if (error > .18 || Math.max(w, h) > .98 || Math.min(w, h) < .28) continue;
    const score = error + w * h * .48;
    if (!best || best.score > score) {
      best = { x: .5 + (xs[high] + xs[low]) / (2 * width), y: .5 + (ys[high] + ys[low]) / (2 * height),
        width: w, height: h, angle, landscape, score };
    }
  }
  return best;
}

export function drawCardRegion(context, frame, region, rotation = 0) {
  const { width, height } = context.canvas;
  const sideways = Math.abs(rotation) === 90;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = '#171719';
  context.fillRect(0, 0, width, height);
  context.translate(width / 2, height / 2);
  context.scale(width / (sideways ? region.height * frame.height : region.width * frame.width),
    height / (sideways ? region.width * frame.width : region.height * frame.height));
  context.rotate(rotation * Math.PI / 180);
  context.translate((.5 - region.x) * frame.width, (.5 - region.y) * frame.height);
  context.rotate(region.angle * Math.PI / 180);
  context.drawImage(frame, -frame.width / 2, -frame.height / 2);
}

export function extractCardRegion(frame, region) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(region.width * frame.width));
  canvas.height = Math.max(1, Math.round(region.height * frame.height));
  drawCardRegion(canvas.getContext('2d', { alpha: false }), frame, region);
  return canvas;
}
