import React from 'react';
import { date, usd } from './api.js';
import { cardLanguages } from '../shared/account.js';

const metrics = [
  ['market', 'Market Price'], ['low', 'Low'], ['high', 'High'], ['directLow', 'Direct Low'],
];
const hkd = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'HKD', currencyDisplay: 'code' });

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

export function ChinesePrices({ quotes }) {
  return <div className="chinese-prices">
    {quotes.map(quote => {
      const values = [
        ['Promedio de ventas · 30 días', quote.avg30],
        ['Promedio de ventas · 7 días', quote.avg7],
        ['Promedio de ventas · 24 h', quote.avg1],
        ['Menor precio publicado · NM', quote.ask],
        ['Mayor oferta de compra · NM', quote.bid],
        ...(quote.avg30 == null ? [[`Última venta · ${quote.historicalDate}`, quote.historical]] : []),
      ].filter(([, value]) => value != null);
      if (!values.length) return null;
      const [[label, value], ...other] = values;
      return <div key={quote.language} className="chinese-price">
        <div className="price-source">{cardLanguages[quote.language]} · <a href={quote.url} target="_blank" rel="noreferrer">HiMarket (Hong Kong)</a></div>
        <div className="chinese-price-main"><span>{label}</span><strong>{hkd.format(value / 100)}</strong></div>
        {quote.sales30 > 0 && <div className="price-source">{quote.sales30} {quote.sales30 === 1 ? 'copia vendida' : 'copias vendidas'} en 30 días</div>}
        {other.length > 0 && <details className="price-details">
          <summary>Otros precios en HKD</summary>
          <dl className="price-metrics">
            {other.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{hkd.format(value / 100)}</dd></div>)}
          </dl>
        </details>}
      </div>;
    })}
  </div>;
}
