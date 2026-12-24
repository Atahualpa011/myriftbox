import React from 'react';
import { date, usd } from './api.js';
import { hkdPerUsd, hiMarketMetrics, hiMarketUsdCents, selectHiMarketQuote } from '../shared/card-price.js';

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
  const match = selectHiMarketQuote(quotes, language, finish);
  if (!match) return null;
  const { quote, rank } = match;
  const labels = ['Promedio de ventas · 30 días', 'Promedio de ventas · 7 días', 'Promedio de ventas · 24 h',
    'Menor precio publicado · NM', `Última venta · ${quote.historicalDate}`, 'Mayor oferta de compra · NM'];
  const metrics = hiMarketMetrics.map((key, i) => ({ label: labels[i], cents: quote[key] })).filter(item => item.cents != null);
  return { ...match, label: labels[rank], amount: priceText(hiMarketUsdCents(match)), metrics };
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
    <p className="price-source">Conversión estimada con {hkdPerUsd.toLocaleString('es-AR')} HKD por USD.</p>
    <dl className="price-metrics">
      {metrics.map(({ label, cents }) => <div key={label}><dt>{label}</dt><dd>{hkd.format(cents / 100)}</dd></div>)}
    </dl>
  </>;
}
