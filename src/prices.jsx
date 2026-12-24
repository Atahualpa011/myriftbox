import React from 'react';
import { date, usd } from './api.js';
import { isChinese } from '../shared/account.js';

const metrics = [
  ['market', 'Market Price'], ['low', 'Low'], ['high', 'High'], ['directLow', 'Direct Low'],
];
const hkd = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'HKD', currencyDisplay: 'code' });

export function priceText(cents, empty = 'Sin dato') {
  return cents == null ? empty : usd.format(cents / 100);
}

export function PriceBreakdown({ quote, referenceCents, showListedMedian = false }) {
  return <>
    <dl className="price-metrics">
      {showListedMedian && <div><dt>Listed Median</dt><dd>{priceText(quote.listedMedian)}</dd></div>}
      {metrics.map(([id, label]) => <div key={id}><dt>{label}</dt><dd>{priceText(quote[id])}</dd></div>)}
      {referenceCents != null && <div><dt>Referencia manual</dt><dd>{priceText(referenceCents)}</dd></div>}
    </dl>
    <p className="price-source">TCGplayer vía <a href="https://rifthunt.com/api/" target="_blank" rel="noreferrer">RiftHunt</a>
      {quote.timestamp != null && <> · {date.format(quote.timestamp)}</>}
    </p>
  </>;
}

export function hiMarketQuote(quotes, language, finish) {
  const levels = ['avg30', 'avg7', 'avg1', 'ask', 'historical', 'bid'];
  const matches = (quotes ?? []).filter(quote => quote.finish === finish
    && (language === 'ZH' ? isChinese(quote.language) : quote.language === language))
    .map(quote => ({ quote, rank: levels.findIndex(key => quote[key] != null) }))
    .filter(item => item.rank >= 0);
  matches.sort((a, b) => a.rank - b.rank || (b.quote.sales30 ?? 0) - (a.quote.sales30 ?? 0)
    || (b.quote.lastSaleDate ?? b.quote.historicalDate ?? '').localeCompare(a.quote.lastSaleDate ?? a.quote.historicalDate ?? ''));
  const match = matches[0];
  if (!match) return null;
  const { quote, rank } = match;
  const labels = ['Promedio de ventas · 30 días', 'Promedio de ventas · 7 días', 'Promedio de ventas · 24 h',
    'Menor precio publicado · NM', `Última venta · ${quote.historicalDate}`, 'Mayor oferta de compra · NM'];
  const metrics = levels.map((key, i) => ({ label: labels[i], cents: quote[key] })).filter(item => item.cents != null);
  return { quote, label: labels[rank], amount: hkd.format(quote[levels[rank]] / 100), metrics };
}

export function HiMarketSource({ reference }) {
  return <a href={reference.quote.url} target="_blank" rel="noreferrer">HiMarket (Hong Kong)</a>;
}

export function HiMarketBreakdown({ reference }) {
  const { quote, metrics } = reference;
  return <>
    <p className="price-source"><HiMarketSource reference={reference} />
      {quote.sales30 > 0 && <> · {quote.sales30} {quote.sales30 === 1 ? 'copia vendida' : 'copias vendidas'} en 30 días</>}
    </p>
    <dl className="price-metrics">
      {metrics.map(({ label, cents }) => <div key={label}><dt>{label}</dt><dd>{hkd.format(cents / 100)}</dd></div>)}
    </dl>
  </>;
}
