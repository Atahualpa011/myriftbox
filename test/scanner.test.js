import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalogSets as sets } from '../server/sets.js';
import { reconcileScan, scanCodes, scanStamp } from '../src/scan-text.js';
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
    const [{ total, promo, observedNumber, ...found }] = scanCodes(text, sets);
    assert.ok(observedNumber);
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

test('scanner combines a noisy name and one missing or incorrect digit only when the card is unique', () => {
  const sunkenTemple = { setCode: 'SFD', number: '218', name: 'Sunken Temple' };
  const doubtful = { codes: [sunkenTemple], name: 'Sunken Tempie' };
  const printed = { setCode: 'SFD', number: '218', language: 'EN' };
  const conflicting = { setCode: 'VEN', number: '166' };
  assert.equal(reconcileScan(undefined, doubtful), null);
  assert.equal(reconcileScan(conflicting, doubtful), null);
  assert.deepEqual(reconcileScan(printed, doubtful), { codes: [printed], name: sunkenTemple.name });
  for (const raw of ['SFD • 219/221 • EN', 'SFD • 18/221 • EN']) {
    const [scan] = scanCodes(raw, sets);
    const result = reconcileScan(scan, { ...doubtful, name: 'xx Sunken Temple n' });
    assert.equal(result.codes[0].number, '218');
    assert.equal(result.codes[0].language, 'EN');
    assert.equal(result.name, sunkenTemple.name);
  }
  const related = [{ ...sunkenTemple, number: '217' }, sunkenTemple];
  assert.equal(reconcileScan({ ...printed, number: '219' }, { ...doubtful, codes: related }), null);
  assert.equal(reconcileScan({ ...printed, number: '278' }, { ...doubtful, codes: [{ ...sunkenTemple, number: '214' }] }), null);
  assert.equal(reconcileScan({ ...printed, number: '219', total: 298 }, { ...doubtful, codes: [{ ...sunkenTemple, total: 221 }] }), null);
  const [wrongSet] = scanCodes('OGN • 002/024 EN', sets);
  assert.equal(wrongSet.setCode, 'OGS');
  assert.equal(wrongSet.verifiedSet, false);
  assert.equal(wrongSet.inferredSet, true);
  assert.equal(reconcileScan(wrongSet, { name: 'XX Firestorm', codes: [{ name: 'Firestorm', setCode: 'OGS', number: '002' }] }).name, 'Firestorm');
  assert.deepEqual(reconcileScan(undefined, { codes: [sunkenTemple], name: 'Sunken Temple' }), { codes: [sunkenTemple], name: sunkenTemple.name });
});
