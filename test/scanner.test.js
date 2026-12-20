import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogSets as sets } from '../server/sets.js';
import { battlefieldTextMatch, scanCodes, scanStamp } from '../src/scan-text.js';
import { hasFoilEvidence, suggestedFinish, suggestedPrinting } from '../src/scan-finish.js';

test('printed Riftbound footers retain their set, finish-independent number and language', () => {
  const cases = [
    ['OGN • 001/298', 'OGN', '001', undefined, true],
    ['VEN • 161/166 • EN', 'VEN', '161', 'EN', true],
    ['0GN + O3O/298', 'OGN', '030', undefined, true],
    ['SFD · 227★/221', 'SFD', '227*', undefined, true],
    ['VEN · 139a/166 · FR', 'VEN', '139A', 'FR', true],
    ['RAD · R02', 'RAD', 'R02', undefined, false],
    ['161/166 • EN', 'VEN', '161', 'EN', false],
  ];
  for (const [text, setCode, number, language, verifiedSet] of cases) {
    const [{ total, promo, ...found }] = scanCodes(text, sets);
    assert.deepEqual(found, { setCode, number, language, verifiedSet }, text);
    assert.equal(total, Number(text.split('/')[1]?.slice(0, 3)) || undefined);
    assert.equal(promo, false);
  }
  assert.deepEqual(scanCodes('NEWS 30/200', sets), []);
  assert.equal(scanCodes('VEN • 161/167', sets)[0].verifiedSet, false);
  assert.equal(scanCodes('VEN • 161/166\nOGN • 001/298', sets).length, 2);
  const [reward] = scanCodes('SFD • 139/221 • P • EN', sets);
  assert.equal(reward.promo, true);
  assert.equal(reward.total, 221);
  assert.equal(reward.language, 'EN');
  assert.equal(scanStamp('CHAMPION UNIT'), null);
  assert.equal(scanStamp('CHAMPION'), 'champion');
  assert.equal(scanStamp('TOP 8'), 'top8');
});

test('printing and finish suggestions require evidence and white sleeve glare is insufficient', () => {
  const base = { id: 'base', edition: 'base', finishes: ['normal', 'foil'] };
  const champion = { id: 'champion', edition: 'champion', promo: true, finishes: ['foil'] };
  const top8 = { id: 'top8', edition: 'top8', promo: true, finishes: ['foil'] };
  assert.equal(suggestedPrinting([base, champion, top8], { promo: true }), null);
  assert.equal(suggestedPrinting([base, champion, top8], { stamp: 'champion' }), champion);
  assert.equal(suggestedPrinting([base, top8], { stamp: 'champion' }), null);
  assert.equal(suggestedPrinting([base, top8], { promo: true }), top8);
  assert.equal(suggestedPrinting([base], { promo: true }), null);
  assert.deepEqual(suggestedFinish(champion, false), { value: 'foil', by: 'catalog' });
  assert.deepEqual(suggestedFinish({ finishes: ['normal'] }, false), { value: 'normal', by: 'catalog' });
  assert.deepEqual(suggestedFinish(base, false), { value: '', by: '' });
  assert.deepEqual(suggestedFinish(base, true), { value: 'foil', by: 'camera' });
  const sample = highlight => Uint8ClampedArray.from(Array.from({ length: 100 }, (_, i) =>
    i < 10 ? [...highlight, 255] : [90, 105, 120, 255]).flat());
  const magenta = sample([240, 70, 130]);
  const cyan = sample([130, 70, 240]);
  const white = sample([240, 240, 240]);
  assert.equal(hasFoilEvidence([magenta, white, magenta]), false);
  assert.equal(hasFoilEvidence([magenta, magenta, magenta]), false);
  assert.equal(hasFoilEvidence([magenta, cyan, magenta]), true);
});

test('a doubtful Battlefield name needs the printed code to agree', () => {
  const sunkenTemple = { setCode: 'SFD', number: '218', name: 'Sunken Temple' };
  const doubtful = { codes: [sunkenTemple], name: 'Sunken Tempie' };
  const printed = { setCode: 'SFD', number: '218', language: 'EN' };
  const conflicting = { setCode: 'VEN', number: '166' };
  assert.equal(battlefieldTextMatch(undefined, doubtful), null);
  assert.equal(battlefieldTextMatch(conflicting, doubtful), null);
  assert.deepEqual(battlefieldTextMatch(printed, doubtful), { codes: [printed], name: sunkenTemple.name });
  assert.deepEqual(battlefieldTextMatch(conflicting, { codes: [sunkenTemple], name: 'Sunken Temple' }),
    { codes: [sunkenTemple], name: sunkenTemple.name });
});
