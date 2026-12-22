import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exportPlan, gridRows, listPageSize } from '../src/deck-export.js';

test('exports use deck quantities or missing copies and group identical requests in JPGs', () => {
  const main = { section: 'main', name: 'Firestorm', code: 'OGS-002', imageId: 'base', quantity: 3, owned: 1, missing: 2 };
  const side = { ...main, section: 'sideboard', quantity: 2, owned: 0, missing: 2 };
  const alternate = { ...main, code: 'OGS-002A', imageId: 'alternate', quantity: 1, owned: 0, missing: 1 };
  const owned = { section: 'runes', name: 'Fury Rune', quantity: 6, owned: 6, missing: 0 };
  const pending = { section: 'main', name: 'Carta por revisar', quantity: 2, issue: 'unknown' };
  const invalid = { section: 'main', name: 'Línea inválida', quantity: null, issue: 'invalid' };
  const deck = { rows: [side, main, alternate, pending, invalid, owned] };
  const fullList = exportPlan(deck, 'deck', 'list');
  assert.equal(fullList.copies, 14);
  assert.equal(fullList.rows.length, 6);
  const fullProxy = exportPlan(deck, 'deck', 'proxy');
  assert.equal(fullProxy.pages, 2);
  assert.equal(fullProxy.rows.length, 5);
  const missingPdf = exportPlan(deck, 'missing', 'proxy');
  assert.equal(missingPdf.copies, 5);
  assert.equal(missingPdf.rows.length, 3);
  assert.equal(missingPdf.pages, 1);
  const missingJpg = exportPlan(deck, 'jpg', 'list');
  assert.deepEqual(missingJpg.rows.map(row => [row.code, row.count]), [['OGS-002', 4], ['OGS-002A', 1]]);
  assert.equal(exportPlan({ rows: [owned] }, 'missing', 'list').pages, 0);
});

test('JPG pages cap their grid at nine, and compact lists fit more entries than proxy sheets', () => {
  const rows = Array.from({ length: listPageSize + 1 }, (_, index) => ({
    section: 'main', name: `Carta ${index}`, quantity: 1, missing: 1,
  }));
  assert.equal(exportPlan({ rows }, 'deck', 'list').pages, 2);
  assert.equal(exportPlan({ rows: rows.slice(0, 10) }, 'jpg', 'list').pages, 2);
  assert.deepEqual(gridRows(1), [1]);
  assert.deepEqual(gridRows(4), [2, 2]);
  assert.deepEqual(gridRows(7), [3, 2, 2]);
  assert.deepEqual(gridRows(9), [3, 3, 3]);
});
