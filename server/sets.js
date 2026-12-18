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
  let cents = 0;
  for (const card of cards) {
    const number = Number(card.number.match(/^(\d+)[A-Z]*\*?$/)?.[1]);
    const set = sets.find(item => item.code === card.setCode);
    if (number > 0 && number <= set?.total) ownedNumbers.get(set.code).add(number);
    copies += card.quantity;
    if (card.referenceCents !== null) {
      pricedCopies += card.quantity;
      cents += card.quantity * card.referenceCents;
    }
  }
  return {
    copies,
    unpricedCopies: copies - pricedCopies,
    estimatedCents: pricedCopies > 0 ? cents : null,
    sets: sets.map(set => ({ ...set, owned: ownedNumbers.get(set.code).size })),
  };
}
