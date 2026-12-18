export function suggestedPrinting(candidates, { promo, stamp } = {}) {
  if (stamp && stamp !== 'promo') {
    const stamped = candidates.filter(card => card.edition === stamp);
    return stamped.length === 1 ? stamped[0] : null;
  }
  if (promo || stamp === 'promo') {
    const promos = candidates.filter(card => card.promo);
    return promos.length === 1 ? promos[0] : null;
  }
  return candidates.length === 1 ? candidates[0] : null;
}

export function suggestedFinish(printing, foilEvidence) {
  const finishes = printing?.finishes ?? [];
  if (finishes.length === 1) return { value: finishes[0], by: 'catalog' };
  if (foilEvidence && finishes.includes('foil')) return { value: 'foil', by: 'camera' };
  return { value: '', by: '' };
}

function chroma(values, i) {
  const red = values[i];
  const green = values[i + 1];
  const blue = values[i + 2];
  const bright = Math.max(red, green, blue);
  return { red, green, blue, bright, spread: bright - Math.min(red, green, blue) };
}

// A white flash may come from the sleeve. Look for localized changes in the
// color of bright reflections while the surrounding print stays aligned.
export function hasFoilEvidence(samples) {
  if (samples.length < 3) return false;
  let matchingPairs = 0;
  for (let j = 1; j < samples.length; j++) {
    const previous = samples[j - 1];
    const next = samples[j];
    let stable = 0;
    let iridescent = 0;
    for (let i = 0; i < previous.length; i += 4) {
      const a = chroma(previous, i);
      const b = chroma(next, i);
      const redChange = (a.red - a.green) - (b.red - b.green);
      const blueChange = (a.blue - a.green) - (b.blue - b.green);
      if (Math.abs(redChange) + Math.abs(blueChange) < 26 && Math.abs(a.bright - b.bright) < 32) stable++;
      if (a.spread >= 52 && b.spread >= 52 && a.bright > 150 && b.bright > 150
        && redChange * blueChange < 0 && Math.min(Math.abs(redChange), Math.abs(blueChange)) > 32) iridescent++;
    }
    const pixels = previous.length / 4;
    if (pixels && stable >= pixels * .72 && iridescent >= pixels * .035) matchingPairs++;
  }
  return matchingPairs >= 2;
}
