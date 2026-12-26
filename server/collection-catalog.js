import { bySet } from '../shared/collection-order.js';
import { referenceEstimate } from '../shared/card-price.js';

export function collectionCatalog(riftHunt, inventory, setCode) {
  const entries = new Map();
  for (const group of riftHunt?.deckCatalog?.() ?? []) {
    for (const { id, name, number, setCode: printingSet, type, rarity, prices } of group) {
      if (setCode && printingSet !== setCode) continue;
      const regular = prices?.filter(price => price.language === 'EN' && referenceEstimate({ riftHuntPrice: price }) !== null) ?? [];
      const catalogPrice = regular.find(price => price.finish === 'normal') ?? regular[0];
      entries.set(id, { id, imageId: id, name, number, setCode: printingSet, quantity: 0, estimatedCents: 0, rarity,
        catalogPrice,
        landscape: type === 'Battlefield' || Boolean(riftHunt?.artwork?.(id)?.landscape), variantIds: [] });
    }
  }
  const catalogAvailable = entries.size > 0;
  for (const card of inventory) {
    if (setCode && card.setCode !== setCode) continue;
    const imageId = card.imageId || card.printingId || riftHunt?.artPrinting?.(card);
    const id = imageId || `${card.setCode}-${card.number}`;
    if (!entries.has(id)) {
      const { name, number, setCode } = card;
      entries.set(id, { id, ...(imageId ? { imageId } : {}), name, number, setCode, quantity: 0, estimatedCents: 0,
        landscape: Boolean(card.landscape), variantIds: [] });
    }
    const entry = entries.get(id);
    const price = referenceEstimate(card);
    if (price !== null) entry.unitCents = Math.min(entry.unitCents ?? price, price);
    entry.quantity += card.quantity;
    entry.estimatedCents += (price ?? 0) * card.quantity;
    entry.unpricedCopies = (entry.unpricedCopies ?? 0) + (price === null ? card.quantity : 0);
    entry.variantIds.push(card.id);
  }
  const cards = [...entries.values()];
  return { cards, owned: cards.filter(card => card.quantity > 0).length, total: catalogAvailable ? cards.length : null };
}

export function sortCatalog(cards) {
  return cards.sort(bySet);
}
