import { isChinese } from './account.js';

export const hkdPerUsd = 7.8;
export const hiMarketMetrics = ['avg30', 'avg7', 'avg1', 'ask', 'historical', 'bid'];

export function selectHiMarketQuote(quotes, language, finish) {
  const matches = (quotes ?? []).filter(quote => quote.finish === finish
    && (language === 'ZH' ? isChinese(quote.language) : quote.language === language))
    .map(quote => ({ quote, rank: hiMarketMetrics.findIndex(key => Number.isFinite(quote[key])) }))
    .filter(item => item.rank >= 0);
  matches.sort((a, b) => a.rank - b.rank || (b.quote.sales30 ?? 0) - (a.quote.sales30 ?? 0)
    || (b.quote.lastSaleDate ?? b.quote.historicalDate ?? '').localeCompare(a.quote.lastSaleDate ?? a.quote.historicalDate ?? ''));
  return matches[0] ?? null;
}

export function hiMarketUsdCents({ quote, rank }) {
  return Math.round(quote[hiMarketMetrics[rank]] / hkdPerUsd);
}

export function referenceValuation(card, localized = selectHiMarketQuote(card.hiMarketPrices, card.language, card.finish)) {
  if (card.riftHuntPrice?.listedMedian != null) return { cents: card.riftHuntPrice.listedMedian, source: 'listedMedian' };
  if (card.riftHuntPrice?.market != null) return { cents: card.riftHuntPrice.market, source: 'market' };
  if (localized) return { cents: hiMarketUsdCents(localized), source: 'hiMarket' };
  if (card.referenceCents != null) return { cents: card.referenceCents, source: 'manual' };
  return null;
}

export function referenceEstimate(card) {
  return referenceValuation(card)?.cents ?? null;
}
