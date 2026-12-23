import { catalogSets } from './sets.js';

const setOrder = new Map(catalogSets.map(({ code }, index) => [code, index]));
const byNumber = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function collectionCatalog(riftHunt, inventory, setCode) {
  const entries = new Map();
  for (const group of riftHunt?.deckCatalog?.() ?? []) {
    for (const { id, name, number, setCode: printingSet } of group) {
      if (setCode && printingSet !== setCode) continue;
      entries.set(id, { id, imageId: id, name, number, setCode: printingSet, quantity: 0 });
    }
  }
  const catalogAvailable = entries.size > 0;
  for (const card of inventory) {
    if (setCode && card.setCode !== setCode) continue;
    const imageId = card.imageId || card.printingId || riftHunt?.artPrinting?.(card);
    const id = imageId || `${card.setCode}-${card.number}`;
    if (!entries.has(id)) {
      const { name, number, setCode } = card;
      entries.set(id, { id, ...(imageId ? { imageId } : {}), name, number, setCode, quantity: 0 });
    }
    entries.get(id).quantity += card.quantity;
  }
  const cards = [...entries.values()];
  return { cards, owned: cards.filter(card => card.quantity > 0).length, total: catalogAvailable ? cards.length : null };
}

export function sortCatalog(cards) {
  return cards.sort((a, b) => setOrder.get(a.setCode) - setOrder.get(b.setCode)
    || byNumber.compare(a.number, b.number) || byNumber.compare(a.name, b.name));
}
