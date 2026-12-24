import assert from 'node:assert/strict';
import test from 'node:test';
import { createHiMarket } from '../server/himarket.js';
import { openStore } from '../server/store.js';

test('HiMarket keeps Chinese editions and finishes separate and keeps a dated historical reference', async () => {
  const store = openStore(':memory:');
  try {
    const owner = store.userFromGoogle({ sub: 'fixture', email: 'fixture@example.test', name: 'Fixture' }).id;
    const card = { setCode: 'OGN', number: '001', name: 'Example', language: 'ZH', finish: 'normal' };
    store.add(owner, { ...card, operationId: 'fixture', quantity: 1, referenceCents: null });
    const printingId = 'rb-ogn-001';
    const url = 'https://www.himarket.hk/riftbound/cards/name/Example/ogn-001';
    const row = { printingId, cardName: card.name, url };
    const calls = [];
    let now = Date.parse('2026-12-23T05:00:00Z');
    let offline = false;
    const provider = createHiMarket({ store, clock: () => now, request: async url => {
      calls.push(new URL(url).pathname);
      if (offline) return new Response(null, { status: 503 });
      const metadata = { version: 1, game: 'riftbound', currency: 'HKD' };
      return Response.json(url.includes('/market?') ? { ...metadata,
        rows: [
          { ...row, language: 'en', finish: 'nonfoil', condition: 'NM', lowestAskHkd: 30 },
          { ...row, language: 'zhs', finish: 'nonfoil', condition: 'SP', lowestAskHkd: 5 },
          { ...row, language: 'ko', finish: 'foil', condition: 'NM', lowestAskHkd: 16 },
        ],
        marketPrices: { rows: [
          { ...row, language: 'zht', finish: 'foil', avg30Hkd: 11.5, lastSaleDate: '2026-12-10', sales30: 3 },
        ] },
      } : { ...metadata, printingId, cardName: card.name, basis: 'nmEquivalent', finishes: [{
        finish: 'nonfoil', trades: [
          { language: 'zht', finish: 'nonfoil', date: '2026-10-30', nmEquivalentHkd: 8 },
          { language: 'zht', finish: 'nonfoil', date: '2026-10-30', nmEquivalentHkd: 10 },
          { language: 'zht', finish: 'nonfoil', date: '2026-10-03', nmEquivalentHkd: 15 },
        ],
      }] });
    } });
    await provider.refresh();
    await provider.refresh();
    assert.deepEqual(calls, ['/api/public/v1/market', '/api/public/v1/history']);
    assert.deepEqual(provider.quotes(card).map(quote => [quote.language, quote.finish, quote.historical ?? quote.avg30 ?? quote.ask, quote.historicalDate]), [
      ['ZHT', 'normal', 900, '2026-10-30'], ['ZHT', 'foil', 1150, undefined], ['KO', 'foil', 1600, undefined],
    ]);
    assert.deepEqual(provider.quotes({ ...card, name: 'Other printing' }), []);
    now += 12 * 3_600_000;
    await provider.refresh();
    assert.equal(calls.filter(path => path.endsWith('/history')).length, 1);
    now += 12 * 3_600_000;
    offline = true;
    await assert.rejects(() => provider.refresh());
    const cached = createHiMarket({ store, clock: () => now });
    assert.deepEqual(cached.quotes(card), provider.quotes(card));
  } finally {
    store.close();
  }
});
