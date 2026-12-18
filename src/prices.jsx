import React from 'react';
import { date, usd } from './api.js';

const metrics = [
  ['market', 'Market Price'], ['low', 'Low'], ['high', 'High'], ['directLow', 'Direct Low'],
];

export function priceText(cents, empty = 'Sin dato') {
  return cents == null ? empty : usd.format(cents / 100);
}

export function PriceBreakdown({ quote, referenceCents }) {
  return <>
    <dl className="price-metrics">
      {metrics.map(([id, label]) => <div key={id}><dt>{label}</dt><dd>{priceText(quote[id])}</dd></div>)}
      {referenceCents != null && <div><dt>Referencia manual</dt><dd>{priceText(referenceCents)}</dd></div>}
    </dl>
    <p className="price-source">TCGplayer vía <a href="https://rifthunt.com/api/" target="_blank" rel="noreferrer">RiftHunt</a>
      {quote.timestamp != null && <> · {date.format(quote.timestamp)}</>}
    </p>
  </>;
}
