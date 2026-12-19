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

function edges(pixels, width, height, vertical, beforeCenter) {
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
      const difference = vertical ? lumaAt(pixels, width, at + 1, offset) - lumaAt(pixels, width, at - 1, offset)
        : lumaAt(pixels, width, offset, at + 1) - lumaAt(pixels, width, offset, at - 1);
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

export function detectCardRegions(frame) {
  const sample = document.createElement('canvas');
  sample.width = 76;
  sample.height = Math.max(42, Math.round(sample.width * frame.height / frame.width));
  const { width, height } = sample;
  const context = sample.getContext('2d', { alpha: false, willReadFrequently: true });
  const frameRatio = frame.width / frame.height;
  const matches = new Map();
  for (const angle of [0, -6, 6, -12, 12]) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#171719';
    context.fillRect(0, 0, width, height);
    context.translate(width / 2, height / 2);
    context.scale(width / frame.width, height / frame.height);
    context.rotate(angle * Math.PI / 180);
    context.drawImage(frame, -frame.width / 2, -frame.height / 2);
    const pixels = context.getImageData(0, 0, width, height).data;
    const left = edges(pixels, width, height, true, true);
    const right = edges(pixels, width, height, true, false);
    const top = edges(pixels, width, height, false, true);
    const bottom = edges(pixels, width, height, false, false);
    for (const l of left) for (const r of right) for (const t of top) for (const b of bottom) {
      const w = (r.at - l.at) / width;
      const h = (b.at - t.at) / height;
      const fill = Math.max(w, h);
      if (fill < .46 || Math.min(w, h) < .27) continue;
      const ratio = w * frameRatio / h;
      const landscape = ratio > 1;
      const expected = landscape ? 1 / cardRatio : cardRatio;
      const error = Math.abs(Math.log(ratio / expected));
      if (error > .16) continue;
      const x = (l.at + r.at) / (2 * width);
      const y = (t.at + b.at) / (2 * height);
      const edge = Math.min(l.score, r.score, t.score, b.score);
      const average = (l.score + r.score + t.score + b.score) / 4;
      const score = .68 * edge + .32 * average - error * 84 - Math.abs(angle) * .15 + fill * 20;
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
