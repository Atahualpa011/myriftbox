export const visualVersion = 1;
export const visualWidth = 48;
export const visualHeight = 68;

const layout = [
  // Artwork composition and color carry most of the score. The smaller
  // printed regions help distinguish otherwise similar artwork.
  { columns: 12, rows: 11, weight: .50, portrait: [.08, .08, .84, .43], landscape: [.07, .24, .86, .39] },
  { columns: 8, rows: 7, weight: .28, color: true, portrait: [.08, .08, .84, .43], landscape: [.07, .24, .86, .39] },
  { columns: 12, rows: 4, weight: .085, portrait: [.12, .56, .69, .09], landscape: [.07, .68, .63, .09] },
  { columns: 7, rows: 9, weight: .075, portrait: [.025, .025, .20, .29], landscape: [.07, .38, .20, .22] },
  { columns: 9, rows: 4, weight: .035, portrait: [.048, .948, .32, .042], landscape: [.035, .915, .30, .054] },
  { columns: 4, rows: 5, weight: .025, color: true, portrait: [.90, .934, .065, .047], landscape: [.84, .91, .115, .064] },
];

const segments = layout.map(region => ({ ...region, size: region.columns * region.rows * (region.color ? 2 : 1) }));
export const visualSize = segments.reduce((sum, region) => sum + region.size, 0);

function integral(values, width, height) {
  const stride = width + 1;
  const table = new Int32Array(stride * (height + 1) * 3);
  for (let y = 1; y <= height; y++) {
    for (let x = 1; x <= width; x++) {
      const i = (y * stride + x) * 3;
      const pixel = ((y - 1) * width + x - 1) * 4;
      for (let c = 0; c < 3; c++) {
        table[i + c] = values[pixel + c] + table[i + c - 3] + table[i + c - stride * 3] - table[i + c - stride * 3 - 3];
      }
    }
  }
  return (x0, x1, y0, y1, channel) => {
    const corner = (x, y) => table[(y * stride + x) * 3 + channel];
    return (corner(x1, y1) - corner(x1, y0) - corner(x0, y1) + corner(x0, y0)) / ((x1 - x0) * (y1 - y0));
  };
}

export function describeCard(values, landscape, visibility) {
  const width = visualWidth;
  const height = visualHeight;
  const average = integral(values, width, height);
  const vector = new Uint8ClampedArray(visualSize);
  let offset = 0;
  for (const region of segments) {
    const [left, top, w, h] = landscape ? region.landscape : region.portrait;
    const cells = [];
    for (let row = 0; row < region.rows; row++) {
      const y0 = Math.floor((top + row * h / region.rows) * height);
      const y1 = Math.max(y0 + 1, Math.round((top + (row + 1) * h / region.rows) * height));
      for (let column = 0; column < region.columns; column++) {
        const x0 = Math.floor((left + column * w / region.columns) * width);
        const x1 = Math.max(x0 + 1, Math.round((left + (column + 1) * w / region.columns) * width));
        const r = average(x0, x1, y0, y1, 0);
        const g = average(x0, x1, y0, y1, 1);
        const b = average(x0, x1, y0, y1, 2);
        if (visibility) {
          const dark = Math.min(r, g, b);
          const chroma = Math.max(r, g, b) - dark;
          const reflected = Math.max(0, Math.min(1, (dark - 146) / 66)) * Math.max(0, Math.min(1, (66 - chroma) / 28));
          const weight = 1 - reflected;
          const cell = offset + cells.length;
          visibility[cell] = weight;
          if (region.color) visibility[cell + 1] = weight;
        }
        if (region.color) {
          const light = Math.max(65, r + g + b);
          cells.push(128 + 150 * (r - g) / light, 128 + 150 * (b - g) / light);
        } else {
          cells.push(.2126 * r + .7152 * g + .0722 * b);
        }
      }
    }
    if (region.color) vector.set(cells, offset);
    else {
      const mean = cells.reduce((sum, cell) => sum + cell, 0) / cells.length;
      const deviation = Math.sqrt(cells.reduce((sum, cell) => sum + (cell - mean) ** 2, 0) / cells.length);
      const scale = 47 / Math.max(14, deviation);
      vector.set(cells.map(cell => 128 + (cell - mean) * scale), offset);
    }
    offset += region.size;
  }
  return new Uint8Array(vector.buffer);
}

function distance(probe, vector, cutoff) {
  let cost = 0;
  let offset = 0;
  for (const region of segments) {
    let difference = 0;
    const end = offset + region.size;
    for (; offset < end; offset++) difference += Math.abs(probe[offset] - vector[offset]);
    cost += difference * region.weight / (255 * region.size);
    // Remaining regions only add cost. Keep the exact winning score for each reference.
    if (cost >= cutoff) break;
  }
  return cost;
}

export function glareAwareDescription(pixels, landscape, region) {
  const visibility = new Float32Array(visualSize);
  const vector = describeCard(pixels, landscape, visibility);
  const directVisibility = visibility.slice();
  const visible = [];
  let offset = 0;
  for (const segment of segments) {
    let mass = 0;
    let sum = 0;
    let squares = 0;
    const end = offset + segment.size;
    const stride = segment.color ? 2 : 1;
    const rowStep = segment.columns * stride;
    for (let i = offset; i < end; i++) {
      const col = Math.floor((i - offset) / stride) % segment.columns;
      // The fade around a bright reflection can hide contrast before it looks white.
      const surrounding = Math.min(col ? directVisibility[i - stride] : 1,
        col < segment.columns - 1 ? directVisibility[i + stride] : 1,
        i - rowStep >= offset ? directVisibility[i - rowStep] : 1,
        i + rowStep < end ? directVisibility[i + rowStep] : 1);
      const weight = Math.min(directVisibility[i], .5 + .5 * surrounding);
      visibility[i] = weight;
      const value = vector[i];
      mass += weight;
      sum += value * weight;
      squares += value * value * weight;
    }
    const mean = sum / (mass || 1);
    const scale = 47 / Math.max(22, Math.sqrt(Math.max(0, squares / (mass || 1) - mean * mean)));
    visible.push({ ...segment, offset, end, mass, mean, scale });
    offset = end;
  }
  const artwork = visible[0];
  const fraction = artwork.mass / artwork.size;
  if (fraction < .48 || fraction > .96) return null;
  return { landscape, region, vector, visibility, visible };
}

function glareAt(pixels, index) {
  const { min, max } = Math;
  const dark = min(pixels[index], pixels[index + 1], pixels[index + 2]);
  const chroma = max(pixels[index], pixels[index + 1], pixels[index + 2]) - dark;
  return max(0, min(1, (dark - 145) / 77)) * max(0, min(1, (76 - chroma) / 40));
}

function compatibleColors(first, a, second, b) {
  const totalA = 765 - first[a] - first[a + 1] - first[a + 2];
  const totalB = 765 - second[b] - second[b + 1] - second[b + 2];
  if (totalA < 72 || totalB < 72) return false;
  let difference = 0;
  // White glare changes brightness more than the color ratios measured from white.
  for (let c = 0; c < 3; c++) difference += Math.abs((255 - first[a + c]) / totalA - (255 - second[b + c]) / totalB);
  return difference < .105;
}

export function recoverMovingGlare(current, earlier) {
  const width = visualWidth;
  const height = visualHeight;
  const currentGlare = new Float32Array(width * height);
  const earlierGlare = new Float32Array(width * height);
  for (let i = 0; i < currentGlare.length; i++) {
    currentGlare[i] = glareAt(current, i * 4);
    earlierGlare[i] = glareAt(earlier, i * 4);
  }

  // Align the views using the parts both frames can see.
  let shift;
  let best = .21;
  for (const dy of [0, -1, 1]) {
    for (const dx of [0, -1, 1]) {
      let count = 0;
      let same = 0;
      let compatible = 0;
      for (let y = 6; y < height - 6; y += 2) {
        for (let x = 5; x < width - 5; x += 2) {
          const a = y * width + x;
          const b = a + dy * width + dx;
          if (currentGlare[a] > .86 || earlierGlare[b] > .86) continue;
          const delta = Math.abs(current[a * 4] - earlier[b * 4])
            + Math.abs(current[a * 4 + 1] - earlier[b * 4 + 1])
            + Math.abs(current[a * 4 + 2] - earlier[b * 4 + 2]);
          count++;
          if (delta <= 55) same++;
          if (delta <= 55 || compatibleColors(current, a * 4, earlier, b * 4)) compatible++;
        }
      }
      const error = 1 - compatible / count + (dx || dy ? .024 : 0);
      if (count < 150 || same < count * .25 || error >= best) continue;
      best = error;
      shift = { dx, dy };
    }
  }
  if (!shift) return null;

  const restored = new Uint8ClampedArray(current);
  let recovered = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const a = y * width + x;
      const b = (y + shift.dy) * width + x + shift.dx;
      const difference = currentGlare[a] - earlierGlare[b];
      const p = a * 4;
      const q = b * 4;
      const darker = current[p] + current[p + 1] + current[p + 2] - earlier[q] - earlier[q + 1] - earlier[q + 2];
      if (darker < 46 || (difference < .18 && !compatibleColors(current, p, earlier, q))) continue;
      const blend = Math.min(1, Math.max(difference * 1.9, (darker - 32) / 62));
      for (let c = 0; c < 3; c++) restored[p + c] = current[p + c] + (earlier[q + c] - current[p + c]) * blend;
      recovered += blend;
    }
  }
  return recovered >= 60 ? restored : null;
}

function glareAwareDistance({ vector, visibility, visible }, reference, cutoff) {
  let cost = 0;
  for (const segment of visible) {
    const { offset, end, mass, mean, scale, size, weight, color } = segment;
    if (mass < size * .32) {
      cost += weight * .12;
      continue;
    }
    let difference = 0;
    if (color) {
      for (let i = offset; i < end; i++) {
        difference += visibility[i] * Math.abs(vector[i] - reference[i]);
      }
    } else {
      let sum = 0;
      let squares = 0;
      for (let i = offset; i < end; i++) {
        const value = reference[i];
        sum += value * visibility[i];
        squares += value * value * visibility[i];
      }
      const referenceMean = sum / mass;
      const referenceScale = 47 / Math.max(22, Math.sqrt(Math.max(0, squares / mass - referenceMean * referenceMean)));
      for (let i = offset; i < end; i++) {
        difference += visibility[i] * Math.abs((vector[i] - mean) * scale - (reference[i] - referenceMean) * referenceScale);
      }
      if (offset === 0) {
        let edges = 0;
        let edgeMass = 0;
        for (let i = offset; i < end; i++) {
          if (i % segment.columns !== 0) {
            const confidence = Math.min(visibility[i], visibility[i - 1]);
            edges += confidence * Math.abs((vector[i] - vector[i - 1]) * scale - (reference[i] - reference[i - 1]) * referenceScale);
            edgeMass += confidence;
          }
          const above = i - segment.columns;
          if (above >= offset) {
            const confidence = Math.min(visibility[i], visibility[above]);
            edges += confidence * Math.abs((vector[i] - vector[above]) * scale - (reference[i] - reference[above]) * referenceScale);
            edgeMass += confidence;
          }
        }
        if (edgeMass) difference = difference * .64 + edges * mass / edgeMass * .36;
      }
    }
    cost += difference * weight / (255 * mass);
    if (cost >= cutoff) break;
  }
  return cost;
}

export function visualMatches(probes, references, { glare = false } = {}) {
  const scores = [];
  const portrait = probes.filter(probe => !probe.landscape);
  const landscape = probes.filter(probe => probe.landscape);
  for (const reference of references) {
    let score = Infinity;
    let matchedProbe;
    for (const probe of reference.landscape ? landscape : portrait) {
      const value = glare ? glareAwareDistance(probe, reference.vector, score) : distance(probe.vector, reference.vector, score);
      if (value < score) {
        score = value;
        matchedProbe = probe;
      }
    }
    if (matchedProbe) scores.push({ reference, score, region: matchedProbe.region });
  }
  return scores.sort((first, second) => first.score - second.score);
}

export function confidentVisualMatch(scores, { maxScore = .111, margin = .022 } = {}) {
  const best = scores[0];
  if (!best || best.score > maxScore) return null;
  const different = scores.find(hit => hit.reference.family !== best.reference.family);
  if (!different || different.score - best.score < margin) return null;
  const near = scores.filter(hit => hit.reference.family === best.reference.family && hit.score < best.score + .024);
  const byCode = new Map();
  for (const { reference } of near) {
    const key = `${reference.setCode}-${reference.number}`;
    if (!byCode.has(key)) byCode.set(key, reference);
  }
  return { best: best.reference, codes: [...byCode.values()], region: best.region };
}
