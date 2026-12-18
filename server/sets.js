import { referenceEstimate } from '../shared/card-price.js';

export const sets = [
  { code: 'OGN', name: 'Origins', total: 298 },
  { code: 'SFD', name: 'Spiritforged', total: 221 },
  { code: 'UNL', name: 'Unleashed', total: 219 },
  { code: 'VEN', name: 'Vendetta', total: 166 },
  { code: 'RAD', name: 'Radiance', total: 167 },
  { code: 'OGS', name: 'Proving Grounds', total: 24 },
];

export function summarize(cards) {
  const ownedNumbers = new Map(sets.map(set => [set.code, new Set()]));
  let copies = 0;
  let pricedCopies = 0;
  let listedMedianCopies = 0;
  let cents = 0;
  for (const card of cards) {
    const number = Number(card.number.match(/^(\d+)[A-Z]*\*?$/)?.[1]);
    const set = sets.find(item => item.code === card.setCode);
    if (number > 0 && number <= set?.total) ownedNumbers.get(set.code).add(number);
    copies += card.quantity;
    const estimate = referenceEstimate(card);
    if (estimate !== null) {
      if (card.riftHuntPrice?.listedMedian != null) listedMedianCopies += card.quantity;
      pricedCopies += card.quantity;
      cents += card.quantity * estimate;
    }
  }
  return {
    copies,
    listedMedianCopies,
    manualPriceCopies: pricedCopies - listedMedianCopies,
    unpricedCopies: copies - pricedCopies,
    estimatedCents: pricedCopies > 0 ? cents : null,
    sets: sets.map(set => ({ ...set, owned: ownedNumbers.get(set.code).size })),
  };
}
