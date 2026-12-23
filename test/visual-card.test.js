import assert from 'node:assert/strict';
import { test } from 'node:test';
import { confidentVisualMatch, describeCard, glareAwareDescription, recoverMovingGlare,
  visualHeight, visualMatches, visualSize, visualWidth } from '../shared/visual-card.js';

function pixels(fixture) {
  return Uint8ClampedArray.from(Array.from({ length: visualWidth * visualHeight }, (_, i) => {
    const x = i % visualWidth;
    const y = Math.floor(i / visualWidth);
    return [...fixture(x, y), 255];
  }).flat());
}

const colors = fixture => describeCard(pixels(fixture), false);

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

test('a bright streak does not replace the matching artwork or make an obscured card identifiable', () => {
  const art = (x, y) => [42 + x * 3, 38 + (x + y * 2) % 105, 66 + y * 2];
  const unrelated = (x, y) => [82 + (y * 4) % 98, 135 - x, 38 + (x * y) % 70];
  const reference = { family: 'art', setCode: 'OGN', number: '276', landscape: true,
    vector: describeCard(pixels(art), true) };
  const other = { family: 'other', setCode: 'OGN', number: '279', landscape: true,
    vector: describeCard(pixels(unrelated), true) };
  const streak = pixels((x, y) => {
    const highlight = Math.max(0, 1 - Math.abs(x + y / 3 - 43) / 8) * .95;
    return art(x, y).map(value => value * (1 - highlight) + 255 * highlight);
  });
  const probe = glareAwareDescription(streak, true);
  assert.ok(probe);
  const matches = visualMatches([probe], [other, reference], { glare: true });
  assert.equal(confidentVisualMatch(matches, { maxScore: .096, margin: .018 }).best, reference);
  assert.equal(glareAwareDescription(pixels(() => [255, 253, 248]), true), null);
});

test('moving reflections reveal details only when adjacent views agree', () => {
  const art = (x, y) => [45 + x * 2, 38 + (x + y * 2) % 105, 60 + y * 2];
  const other = (x, y) => [120 + (y * 4) % 110, 194 - x * 2, 30 + (x * y) % 90];
  const shine = (draw, position) => pixels((x, y) => {
    const alpha = Math.max(0, 1 - Math.abs(x + y / 5 - position) / 15) * .94;
    return draw(x, y).map(value => value * (1 - alpha) + 255 * alpha);
  });
  const current = shine(art, 38);
  const prior = shine(art, 27);
  const recovered = recoverMovingGlare(current, prior);
  assert.ok(recovered);
  const reference = pixels(art);
  const error = sample => sample.reduce((sum, value, i) => sum + Math.abs(value - reference[i]), 0);
  assert.ok(error(recovered) < error(current) * .75);
  assert.equal(recoverMovingGlare(current, current), null);
  assert.equal(recoverMovingGlare(current, shine(other, 27)), null);
});
