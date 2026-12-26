import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDeckFromCode } from '@piltoverarchive/riftbound-deck-codes';
import { exportPlan, gridRows, listPageSize } from '../src/deck-export.js';
import { exportDeckCode, exportDeckList } from '../src/deck-export-text.js';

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
  const selectedJpg = exportPlan(deck, 'jpg', 'list', new Set(['base']));
  assert.deepEqual(selectedJpg.rows.map(row => row.code), ['OGS-002']);
  assert.equal(selectedJpg.copies, 4);
  assert.equal(selectedJpg.pages, 1);
  assert.equal(exportPlan(deck, 'jpg', 'list', new Set()).pages, 0);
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

test('text and code exports preserve full quantities, sections, and the chosen champion', async () => {
  const row = (section, code, quantity, name = code) => ({ section, code, quantity, name, missing: 0 });
  const deck = { format: 'list', rows: [
    row('legend', 'OGN-301', 1), row('legend', 'VEN-153', 1),
    row('champion', 'OGN-030A', 1), row('main', 'OGN-030A', 2, 'Jinx, Demolitionist'),
    row('runes', 'LGC-R01', 12), row('battlefields', 'OGN-290', 1), row('sideboard', 'OGN-030A', 1),
  ] };
  const list = exportDeckList(deck);
  assert.match(list, /Legend:\n1 OGN-301\n1 VEN-153/);
  assert.match(list, /Champion:\n1 OGN-030A/);
  assert.match(list, /MainDeck:\n2 Jinx, Demolitionist \(OGN-030A\)/);
  assert.match(list, /Runes:\n12 LGC-R01/);
  assert.match(list, /Sideboard:\n1 OGN-030A/);
  const code = await exportDeckCode(deck);
  const decoded = getDeckFromCode(code);
  assert.equal(decoded.chosenChampion, 'OGN-030a');
  assert.deepEqual(decoded.additionalLegends, ['VEN-153']);
  assert.deepEqual(decoded.sideboard, [{ cardCode: 'OGN-030a', count: 1 }]);
  assert.deepEqual(new Map(decoded.mainDeck.map(card => [card.cardCode, card.count])),
    new Map([['OGN-301', 1], ['OGN-030a', 3], ['LGC-R01', 12], ['OGN-290', 1]]));
  assert.equal(await exportDeckCode({ format: 'code', source: `Código: ${code.toLowerCase()}` }), code);
});

test('the plain list retains pending entries and code export reports incompatible cards', async () => {
  const pending = { section: 'main', name: 'Carta pendiente', quantity: 2, issue: 'unknown' };
  const invalid = { section: 'main', input: 'renglón inválido', quantity: null, issue: 'invalid' };
  assert.equal(exportDeckList({ rows: [pending, invalid] }), 'MainDeck:\n2 Carta pendiente\nrenglón inválido');
  await assert.rejects(exportDeckCode({ rows: [pending, invalid] }), /Revisá las cartas sin resolver/);
  await assert.rejects(exportDeckCode({ rows: [{ ...pending, code: 'PR-025' }] }), /no admite PR-025/);
});
