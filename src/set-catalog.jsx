import React, { useEffect, useState } from 'react';
import { ArrowDownUp, ArrowLeft, Search } from 'lucide-react';
import { api, number, usd } from './api.js';
import { CardPreview } from './collection.jsx';
import { CardArt, Failure } from './ui.jsx';

const batch = 48;
const searchKey = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function SetCatalog({ set, inventory, onExpired }) {
  const [result, setResult] = useState(null);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(batch);
  const [order, setOrder] = useState('set');
  const [ownership, setOwnership] = useState('all');
  const [opened, setOpened] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    api(`/collection/catalog${set ? `?set=${set.code}` : ''}`, { signal: controller.signal }).then(setResult).catch(error => {
      if (controller.signal.aborted) return;
      if (error.status === 401) onExpired();
      else setFailure(error.message);
    });
    return () => controller.abort();
  }, [attempt, onExpired, set]);

  const needle = searchKey(query.trim());
  const cards = result?.cards.filter(card => (ownership === 'all' || (ownership === 'owned' ? card.quantity > 0 : !card.quantity))
    && searchKey(`${card.name} ${card.setCode}-${card.number}`).includes(needle));
  if (cards && order === 'owned') cards.sort((a, b) => Number(b.quantity > 0) - Number(a.quantity > 0));
  if (cards && order === 'value') cards.sort((a, b) => b.estimatedCents - a.estimatedCents);
  const active = result?.cards.find(card => card.id === opened);
  const estimated = result?.cards.reduce((sum, card) => sum + (card.estimatedCents ?? 0), 0);

  return <>
    <a href="#inicio" className="button secondary compact catalog-back"><ArrowLeft size={16} aria-hidden="true" /> Volver a Inicio</a>
    <div className="page-title catalog-title">
      <h1>{set?.name ?? 'Todas las cartas'}</h1>
      {result?.total != null && <p>Tenés <strong>{number.format(result.owned)}</strong> de <strong>{number.format(result.total)}</strong> impresiones</p>}
      {result && <p>Valor estimado <strong>{usd.format(estimated / 100)}</strong></p>}
    </div>
    {!result && !failure && <p role="status">Cargando cartas…</p>}
    {failure && <><Failure>{failure}</Failure><button className="button secondary" onClick={() => { setFailure(''); setAttempt(value => value + 1); }}>Reintentar</button></>}
    {result && <>
      {result.total === null && <p className="catalog-status" role="status">El catálogo {set ? 'de este set ' : ''}no está disponible. Podés ver tus cartas guardadas.</p>}
      {result.cards.length > 0 && <div className="catalog-search filters">
        <label className="search">
          <Search size={18} aria-hidden="true" /><span className="sr-only">Buscar por nombre o código</span>
          <input type="search" value={query} placeholder="Buscar por nombre o código" onChange={event => { setQuery(event.target.value); setLimit(batch); }} />
        </label>
        <div className="filter-row">
          <label className="select-chip"><span className="sr-only">Filtrar por posesión</span>
            <select value={ownership} onChange={event => { setOwnership(event.target.value); setLimit(batch); }}>
              <option value="all">Todas</option><option value="owned">Las que tengo</option><option value="missing">Las que me faltan</option>
            </select>
          </label>
          <label className="select-chip sort">
          <ArrowDownUp size={15} aria-hidden="true" /><span className="sr-only">Ordenar cartas</span>
          <select value={order} onChange={event => { setOrder(event.target.value); setLimit(batch); }}>
            <option value="set">Por set</option><option value="owned">Obtenidas primero</option><option value="value">Mayor aporte</option>
          </select>
        </label></div>
      </div>}
      {cards.length > 0 ? <ul className="catalog-grid" aria-label="Cartas del catálogo">
        {cards.slice(0, limit).map(card => {
          const unit = card.unitCents ?? card.catalogPrice?.listedMedian ?? card.catalogPrice?.market;
          return <li key={card.id} className={`catalog-card ${card.quantity > 0 ? 'catalog-owned' : 'catalog-missing'}`}>
          <button className="catalog-card-open" type="button" aria-haspopup="dialog" onClick={() => setOpened(card.id)}>
            <CardArt id={card.imageId} setCode={card.setCode} sharp />
            <div className="catalog-card-info">
            <h2>{card.name}</h2>
            <div><span>{card.setCode}-{card.number}</span><strong>{card.quantity > 0 ? `${number.format(card.quantity)} ${card.quantity === 1 ? 'copia' : 'copias'}` : 'Te falta'}</strong></div>
            <div><span>Por unidad{card.unitCents == null && card.catalogPrice ? ' · ref. inglés' : ''}</span><strong>{
              unit == null ? 'Sin precio' : usd.format(unit / 100)
            }</strong></div>
            </div>
          </button>
        </li>;
        })}
      </ul> : <p role="status">No encontramos cartas que coincidan.</p>}
      {cards.length > limit && <button className="button secondary catalog-more" onClick={() => setLimit(value => value + batch)}>Mostrar más cartas</button>}
    </>}
    {active && <CardPreview key={active.id} card={active} variants={inventory.filter(card => active.variantIds?.includes(card.id))} onClose={() => setOpened(null)} />}
  </>;
}
