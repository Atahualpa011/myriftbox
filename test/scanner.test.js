import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sets } from '../server/sets.js';
import { scanCodes } from '../src/scan-text.js';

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
    assert.deepEqual(scanCodes(text, sets), [{ setCode, number, language, verifiedSet }], text);
  }
  assert.deepEqual(scanCodes('NEWS 30/200', sets), []);
  assert.equal(scanCodes('VEN • 161/167', sets)[0].verifiedSet, false);
  assert.equal(scanCodes('VEN • 161/166\nOGN • 001/298', sets).length, 2);
});
