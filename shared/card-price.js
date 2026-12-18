export function referenceEstimate(card) {
  return card.riftHuntPrice?.listedMedian ?? card.referenceCents ?? null;
}
