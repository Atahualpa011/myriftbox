import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRiftHunt } from '../server/rifthunt.js';
import { openStore } from '../server/store.js';
import { summarize } from '../server/sets.js';

test('RiftHunt keeps separate finishes and a persistent snapshot across the two Argentine refresh slots', async () => {
  const store = openStore(':memory:');
  let now = Date.parse('2026-06-01T03:00:00Z');
  let pricesStatus = 200;
  const requests = [];
  const card = { printing_id: 'base', set: 'OGN', riftboundId: 'ogn-001-298', tcgId: '123', name: 'Carta de prueba', finishes: ['normal', 'foil'] };
  const promo = { ...card, set: 'OPP', printing_id: 'promo', tcgId: '456' };
  const prices = {
    source: 'tcgplayer', currency: 'USD', prices: [
      { printing_id: 'base', tcgId: '123', collector: '001', updatedAt: '2026-05-31T14:00:00Z',
        finishes: { normal: { mid: .2, market: .07, low: 0, high: 15, directLow: null }, foil: { mid: .25, market: .18 } } },
      { printing_id: 'promo', tcgId: '456', collector: '001', finishes: { normal: { mid: 90 } } },
    ],
  };
  const request = async (url, options) => {
    const isCatalog = url.endsWith('/cards');
    requests.push({ isCatalog, headers: options.headers });
    if (isCatalog) return Response.json({ cards: [card, promo] });
    if (pricesStatus !== 200) return new Response(null, { status: pricesStatus });
    return Response.json(prices, { headers: { 'Last-Modified': 'Sun, 31 May 2026 14:00:00 GMT' } });
  };
  const options = { store, request, clock: () => now };
  const catalog = createRiftHunt(options);
  const owned = { setCode: 'OGN', number: '001', language: 'EN', finish: 'normal', quantity: 2, referenceCents: 800 };
  try {
    await catalog.refresh();
    const normal = catalog.price(owned);
    assert.equal(normal.listedMedian, 20);
    assert.equal(normal.market, 7);
    assert.equal(normal.low, 0);
    assert.equal(normal.directLow, null);
    assert.equal(catalog.price({ ...owned, finish: 'foil' }).listedMedian, 25);
    assert.equal(catalog.price({ ...owned, language: 'ES' }), null);
    const printings = catalog.scan('OGN', '001', 298).candidates;
    assert.deepEqual(printings.map(card => [card.setCode, card.id, card.promo]), [['OGN', 'base', false], ['OPP', 'promo', true]]);
    assert.equal(catalog.price({ ...owned, setCode: 'OPP', printingId: '' }), null);
    assert.equal(catalog.price({ ...owned, setCode: 'OPP', printingId: 'promo' }).listedMedian, 9000);
    const byName = [{ setCode: 'OGN', number: '001', name: 'Carta de prueba' }];
    assert.deepEqual(catalog.searchName('Cárta de prueba'), byName);
    assert.deepEqual(catalog.searchName('Carta de prueba -x'), byName);
    assert.deepEqual(catalog.searchName('Carta de de prueba'), byName);
    assert.deepEqual(catalog.searchName('xx Carta de prueba l', 'OGN'), byName);
    assert.deepEqual(catalog.searchName('xx Carta de prueba l', 'SFD'), []);
    assert.deepEqual(catalog.searchName('Carta'), []);
    assert.equal(summarize([{ ...owned, riftHuntPrice: normal }, { ...owned, language: 'ES' }]).estimatedCents, 1640);

    const reopened = createRiftHunt(options);
    now = Date.parse('2026-06-01T14:59:59Z');
    await reopened.refresh();
    assert.equal(requests.length, 2);
    now = Date.parse('2026-06-01T15:00:00Z');
    pricesStatus = 304;
    await reopened.refresh();
    assert.equal(requests.length, 3);
    assert.equal(requests[2].isCatalog, false);
    assert.equal(requests[2].headers['If-Modified-Since'], 'Sun, 31 May 2026 14:00:00 GMT');
    assert.deepEqual(reopened.price(owned), normal);
    assert.equal(store.readRiftHunt().slot, '2026-06-01/12');

    now = Date.parse('2026-06-02T03:00:00Z');
    pricesStatus = 503;
    await reopened.refresh();
    assert.equal(store.readRiftHunt().status, 'failed');
    assert.deepEqual(createRiftHunt(options).price(owned), normal);
  } finally {
    store.close();
  }
});
