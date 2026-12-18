import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confidentVisualMatch, describeCard, visualHeight, visualMatches, visualSize, visualWidth } from '../shared/visual-card.js';

function colors(fixture) {
  return describeCard(Uint8ClampedArray.from(Array.from({ length: visualWidth * visualHeight }, (_, i) => {
    const x = i % visualWidth;
    const y = Math.floor(i / visualWidth);
    return [...fixture(x, y), 255];
  }).flat()), false);
}

test('visual matching separates different artwork and keeps printings that cannot be distinguished by appearance', () => {
  const art = colors((x, y) => x < 22 + Math.sin(y / 9) * 7 ? [55, 100, 208] : [155, 72, 29]);
  const other = colors((x, y) => y < 19 + Math.cos(x / 8) * 3 ? [165, 110, 20] : [45, 180, 90]);
  const entry = (family, setCode, number, vector) => ({ family, setCode, number, landscape: false, vector });
  const match = entry('one', 'OGN', '001', art);
  const reprint = entry('one', 'SFD', '019', art);
  const unrelated = entry('two', 'VEN', '008', other);
  assert.equal(art.length, visualSize);
  const hits = visualMatches([{ landscape: false, vector: art }], [unrelated, match, reprint]);
  assert.equal(confidentVisualMatch(hits).best, match);
  assert.deepEqual(confidentVisualMatch(hits).codes, [match, reprint]);
  const impossible = visualMatches([{ landscape: false, vector: art }], [match, { ...unrelated, vector: art }]);
  assert.equal(confidentVisualMatch(impossible), null);
});
