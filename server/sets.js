import { referenceValuation } from '../shared/card-price.js';

export const sets = [
  { code: 'OGN', name: 'Origins', total: 298 },
  { code: 'SFD', name: 'Spiritforged', total: 221 },
  { code: 'UNL', name: 'Unleashed', total: 219 },
  { code: 'VEN', name: 'Vendetta', total: 166 },
  { code: 'RAD', name: 'Radiance', total: 167 },
  { code: 'OGS', name: 'Proving Grounds: Origins', total: 24 },
];

export const catalogSets = [...sets,
  { code: 'PR', name: 'Promos de Riftbound' },
  { code: 'OPP', name: 'Promos de juego organizado' },
  { code: 'JDG', name: 'Promos de jueces' },
  { code: 'RFTB', name: 'Riftbound Bundles' },
  { code: 'SGN', name: 'Secret Garden' },
  { code: 'KDA', name: 'K/DA: Couture Collection' },
  { code: 'GRFT', name: 'Gift of the Rift' },
];

export function summarize(cards) {
  const ownedNumbers = new Map(sets.map(set => [set.code, new Set()]));
  const setValues = new Map();
  let copies = 0;
  let pricedCopies = 0;
  const bySource = { listedMedian: 0, market: 0, hiMarket: 0, manual: 0 };
  let cents = 0;
  for (const card of cards) {
    const number = Number(card.number.match(/^(\d+)[A-Z]*\*?$/)?.[1]);
    const set = sets.find(item => item.code === card.setCode);
    if (number > 0 && number <= set?.total) ownedNumbers.get(set.code).add(number);
    copies += card.quantity;
    const estimate = referenceValuation(card);
    if (estimate) {
      bySource[estimate.source] += card.quantity;
      pricedCopies += card.quantity;
      cents += card.quantity * estimate.cents;
      setValues.set(card.setCode, (setValues.get(card.setCode) ?? 0) + card.quantity * estimate.cents);
    }
  }
  return {
    copies,
    listedMedianCopies: bySource.listedMedian,
    marketPriceCopies: bySource.market,
    convertedPriceCopies: bySource.hiMarket,
    manualPriceCopies: bySource.manual,
    unpricedCopies: copies - pricedCopies,
    estimatedCents: pricedCopies > 0 ? cents : null,
    sets: sets.map(set => ({ ...set, owned: ownedNumbers.get(set.code).size, estimatedCents: setValues.get(set.code) ?? 0 })),
  };
}
