import React, { useEffect, useMemo, useRef, useState } from 'react';
import { bySet } from '../shared/collection-order.js';
import { ArrowDownUp, ChevronRight, Plus, Search } from 'lucide-react';
import { api, date, finishLabel, number, parsePrice } from './api.js';
import { cardLanguages as languageLabels, cardLanguageOptions, collectionOrders, defaultPreferences, visibleCardLanguage } from '../shared/account.js';
import { collectorNumber } from '../shared/card-code.js';
import { referenceEstimate } from '../shared/card-price.js';
import { HiMarketBreakdown, hiMarketQuote, HiMarketSource, PriceBreakdown, priceText } from './prices.jsx';
import { CardArt, CardGlyph, Failure, FinishField, Modal, UpcomingLegacy } from './ui.jsx';

const variants = Object.entries(finishLabel);
const initialCard = { name: '', number: '', setCode: 'OGN', language: 'EN', finish: 'normal', quantity: '1', price: '' };

function searchable(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function Filters({ query, setQuery, setCode, changeSet, finish, changeFinish, sets, order, setOrder }) {
  return (
    <div className="filters">
      <label className="search">
        <Search size={19} aria-hidden="true" />
        <span className="sr-only">Buscar cartas</span>
        <input type="search" placeholder="Buscar por nombre o código" value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <div className="filter-row">
        <label className="select-chip">
          <span className="sr-only">Filtrar por set</span>
          <select value={setCode} onChange={e => changeSet(e.target.value)}>
            <option value="">Todos los sets</option>
            {sets.map(set => <option key={set.code} value={set.code}>{set.name}</option>)}
          </select>
        </label>
        <label className="select-chip">
          <span className="sr-only">Filtrar por acabado</span>
          <select value={finish} onChange={e => changeFinish(e.target.value)}>
            <option value="">Acabado</option>
            {variants.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="select-chip sort">
          <ArrowDownUp size={15} aria-hidden="true" />
          <span className="sr-only">Ordenar cartas</span>
          <select value={order} onChange={e => setOrder(e.target.value)}>
            {Object.entries(collectionOrders).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

function displayPrice(card, localized) {
  const quote = card.riftHuntPrice;
  if (quote?.listedMedian != null) return { amount: priceText(quote.listedMedian), label: 'Listed Median' };
  if (quote?.market != null) return { amount: priceText(quote.market), label: 'Market Price' };
  if (localized) return { amount: localized.amount, label: localized.label, localized: true };
  if (card.referenceCents != null) return { amount: priceText(card.referenceCents), label: 'Referencia manual' };
  if (card.englishPrice?.listedMedian != null) {
    return { amount: priceText(card.englishPrice.listedMedian), label: 'Listed Median · referencia en inglés', english: true };
  }
  return { amount: 'Sin precio' };
}

function CardRow({ card, setName, onOpen }) {
  const localized = hiMarketQuote(card.hiMarketPrices, card.language, card.finish);
  const price = displayPrice(card, localized);
  return (
    <li className="collection-row">
      <button className="card-row" aria-haspopup="dialog" onClick={onOpen}>
        <CardArt id={card.imageId} setCode={card.setCode} sharp />
        <span className="card-text">
          <strong>{card.name}</strong>
          <span>{setName} · {card.setCode}-{card.number} · {finishLabel[card.finish]} · {languageLabels[card.language]}</span>
        </span>
        <span className="card-numbers">
          <span>{number.format(card.quantity)} {card.quantity === 1 ? 'copia' : 'copias'}</span>
          <strong>{price.amount}</strong>
          {price.english && <small>Ref. en inglés</small>}
        </span>
        <ChevronRight size={16} className="row-chevron" aria-hidden="true" />
      </button>
      {price.localized && <p className="price-source collection-row-source"><HiMarketSource reference={localized} /></p>}
    </li>
  );
}

function usePrintings(setCode, number) {
  const key = number ? setCode + '-' + number : '';
  const [lookup, setLookup] = useState(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ setCode, number });
        const { catalog } = await api('/scan/card?' + params, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const candidates = catalog.candidates.filter(card => card.setCode === setCode && card.number === number);
        setLookup({ key, candidates });
      } catch {
        if (!controller.signal.aborted) setLookup({ key, candidates: [] });
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, setCode, number]);
  return {
    candidates: lookup?.key === key ? lookup.candidates : [],
    checking: Boolean(key && lookup?.key !== key),
  };
}

function CardForm({ card, sets, saving, failure, onSubmit, onClose, preferredLanguage }) {
  const [input, update] = useState(() => card ? {
    ...card, price: card.referenceCents === null ? '' : String(card.referenceCents / 100).replace('.', ','),
  } : { ...initialCard, setCode: sets[0].code, language: preferredLanguage });
  const number = card ? null : collectorNumber(input.setCode, input.number);
  const { candidates, checking } = usePrintings(input.setCode, number);
  const printing = candidates.length === 1 ? candidates[0] : candidates.find(item => item.id === input.printingId);
  const choosePrinting = candidates.length > 1;
  const finishes = printing?.finishes ?? [];
  const finish = finishes.length === 1 ? finishes[0]
    : finishes.length && !finishes.includes(input.finish) ? '' : input.finish;
  const ready = Boolean(card || (number && !checking && (!choosePrinting || printing) && finish));
  const replace = key => event => {
    const value = event.target.value;
    update(previous => ({
      ...previous,
      ...(key === 'setCode' || key === 'number' || key === 'printingId' ? { printingId: '', finish: initialCard.finish } : {}),
      [key]: value,
    }));
  };
  return (
    <form className="form-stack" onSubmit={event => {
      event.preventDefault();
      if (ready) onSubmit({ ...input, finish, printingId: printing?.id });
    }}>
      <label>Nombre de la carta<input autoFocus required maxLength={120} value={input.name} onChange={replace('name')} /></label>
      {!card && <>
        <div className="fields">
          <label>Set<select value={input.setCode} onChange={replace('setCode')}>
            {sets.map(set => <option key={set.code} value={set.code}>{set.name}</option>)}
          </select></label>
          <label>Número de coleccionista<input required placeholder="021" maxLength={28} value={input.number} onChange={replace('number')} /></label>
        </div>
        {choosePrinting && <label>Impresión
          <select value={printing?.id ?? ''} required onChange={replace('printingId')}>
            <option value="">Elegí la impresión</option>
            {candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <div className="fields">
          <FinishField finishes={finishes} value={finish} disabled={checking || (choosePrinting && !printing)}
            onChange={value => update(previous => ({ ...previous, finish: value }))} />
          <label>Idioma<select value={visibleCardLanguage(input.language)} onChange={replace('language')}>
            {cardLanguageOptions.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
        </div>
        <label>Cantidad<input type="number" min="1" max="9999" step="1" required value={input.quantity} onChange={replace('quantity')} /></label>
      </>}
      <label>Precio de referencia por copia <span className="hint">(USD, opcional)</span>
        <input inputMode="decimal" placeholder="4,20" value={input.price} onChange={replace('price')} />
      </label>
      {failure && <Failure>{failure}</Failure>}
      <div className="form-actions">
        <button type="button" className="button secondary" disabled={saving} onClick={onClose}>Cancelar</button>
        <button className="button primary" disabled={saving || !ready}>{saving ? 'Guardando…' : card ? 'Guardar cambios' : 'Agregar carta'}</button>
      </div>
    </form>
  );
}

function CardDetails({ card, onEdit, onMove, saving, failure }) {
  const cannotAdd = card.availableFinishes?.length > 0 && !card.availableFinishes.includes(card.finish);
  const [kind, setKind] = useState(cannotAdd ? 'remove' : 'add');
  const [quantity, setQuantity] = useState('1');
  const [confirming, setConfirming] = useState(false);
  const quote = card.riftHuntPrice;
  const localized = hiMarketQuote(card.hiMarketPrices, card.language, card.finish);
  const price = displayPrice(card, localized);
  const priceDetails = quote || localized || card.englishPrice;
  const labels = { add: 'Agregar copias', remove: 'Quitar copias', sale: 'Marcar como vendidas' };
  return (
    <div className="form-stack">
      <figure className="collection-card-art">
        <CardArt id={card.imageId} setCode={card.setCode} full eager alt={`Carta de ${card.name}`} />
        <figcaption>{card.setCode}-{card.number} · {finishLabel[card.finish]} · {languageLabels[card.language]}</figcaption>
      </figure>
      <div className="collection-card-stats">
        <div><span>En tu colección</span><strong>{number.format(card.quantity)} {card.quantity === 1 ? 'copia' : 'copias'}</strong></div>
        <div>
          <span>Precio por copia</span>
          <strong>{price.amount}</strong>
          {price.label && <small>{price.label}</small>}
          {price.localized && <small className="price-source"><HiMarketSource reference={localized} /></small>}
          {!quote && !localized && card.referenceCents != null && card.referenceAt && <small>{date.format(new Date(card.referenceAt))}</small>}
        </div>
      </div>
      {priceDetails && <details className="price-details">
        <summary>Otros precios · {finishLabel[card.finish]}</summary>
        {quote && <PriceBreakdown quote={quote} referenceCents={card.referenceCents} showListedMedian={quote.listedMedian == null} />}
        {localized && <HiMarketBreakdown reference={localized} />}
        {!quote && !card.englishPrice && card.referenceCents != null && <dl className="price-metrics">
          <div><dt>Referencia manual</dt><dd>{priceText(card.referenceCents)}</dd></div>
        </dl>}
        {card.englishPrice && <div className="collection-price-reference">
          <p className="hint">Referencia de la misma impresión en inglés</p>
          <PriceBreakdown quote={card.englishPrice} referenceCents={card.referenceCents} showListedMedian />
        </div>}
      </details>}
      <button className="button secondary compact collection-card-edit" onClick={onEdit} disabled={saving || confirming}>Editar carta</button>
      {cannotAdd && <p className="hint">El catálogo registra otro acabado para esta impresión. Podés quitar o vender las copias que ya tenés.</p>}
      <form className="form-stack" onSubmit={e => {
        e.preventDefault();
        if (kind === 'add' && cannotAdd) return;
        if (kind !== 'add' && !confirming) setConfirming(true);
        else onMove(kind, Number(quantity));
      }}>
        <div className="fields">
          <label>Movimiento<select disabled={saving || confirming} value={kind} onChange={e => setKind(e.target.value)}>
            {Object.entries(labels).map(([key, label]) => <option key={key} value={key} disabled={cannotAdd && key === 'add'}>{label}</option>)}
          </select></label>
          <label>Cantidad<input disabled={saving || confirming} required type="number" min="1"
            max={kind === 'add' ? 9999 - card.quantity : card.quantity} step="1" value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
        </div>
        {confirming && <p className="confirmation" role="status">
          {kind === 'sale' ? 'Registrás la venta' : 'Quitás'} de {number.format(Number(quantity))} de tus {number.format(card.quantity)} copias.
        </p>}
        {failure && <Failure>{failure}</Failure>}
        <div className="form-actions">
          {confirming && <button type="button" className="button secondary" disabled={saving} onClick={() => setConfirming(false)}>Atrás</button>}
          <button className="button primary" disabled={saving || (kind === 'add' && (cannotAdd || card.quantity >= 9999))}>
            {saving ? 'Guardando…' : confirming ? 'Confirmar movimiento' : labels[kind]}
          </button>
        </div>
      </form>
    </div>
  );
}

export function Collection({ inventory, onInventory, onExpired, preferences = defaultPreferences }) {
  const { cards } = inventory;
  const sets = inventory.sets ?? inventory.summary.sets;
  const [query, setQuery] = useState('');
  const [setCode, changeSet] = useState('');
  const [finish, changeFinish] = useState('');
  const [order, setOrder] = useState(preferences.collectionOrder);
  const [dialog, setDialog] = useState(null);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const operation = useRef(null);
  const selected = cards.find(card => card.id === dialog?.id);
  const setNames = Object.fromEntries(sets.map(set => [set.code, set.name]));
  const shown = useMemo(() => {
    const needle = searchable(query.trim());
    const results = cards.filter(card => (
      (!setCode || card.setCode === setCode)
      && (!finish || card.finish === finish)
      && searchable(`${card.name} ${card.setCode}-${card.number} ${card.number}`).includes(needle)
    ));
    if (order === 'quantity') results.sort((a, b) => b.quantity - a.quantity);
    if (order === 'set') results.sort(bySet);
    if (order === 'price') results.sort((a, b) => (referenceEstimate(b) ?? -1) - (referenceEstimate(a) ?? -1));
    if (order === 'name') results.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    return results;
  }, [cards, query, setCode, finish, order]);

  function open(next) {
    setFailure('');
    setNotice('');
    operation.current = null;
    setDialog(next);
  }

  async function submit(path, method, input, success) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailure('');
    try {
      let body = typeof input === 'function' ? input() : input;
      if (method === 'POST') {
        const key = JSON.stringify([path, body]);
        if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() };
        body = { ...body, operationId: operation.current.id };
      }
      const result = await api(path, { method, body });
      onInventory(result);
      operation.current = null;
      setDialog(null);
      setNotice(success);
    } catch (error) {
      if (error.status === 401) onExpired();
      setFailure(error.message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <div className="page-title title-actions">
        <h1>Mi colección</h1>
        <button className="button primary" onClick={() => open({ type: 'new' })}><Plus size={18} aria-hidden="true" /> Agregar carta</button>
      </div>
      <UpcomingLegacy />
      {notice && <p role="status" className="confirmation">{notice}</p>}
      {cards.length ? <>
        <Filters {...{ query, setQuery, setCode, changeSet, finish, changeFinish, sets, order, setOrder }} />
        <div className="section-heading"><h2>Cartas</h2><span>{number.format(shown.length)} {shown.length === 1 ? 'variante' : 'variantes'}</span></div>
        {shown.length ? <ul className="card-list">
          {shown.map(card => <CardRow key={card.id} card={card} setName={setNames[card.setCode]} onOpen={() => open({ type: 'detail', id: card.id })} />)}
        </ul> : <div className="empty-state"><Search size={27} /><h2>No encontramos cartas</h2><button className="button secondary" onClick={() => {
          setQuery('');
          changeSet('');
          changeFinish('');
        }}>Limpiar filtros</button></div>}
      </> : <div className="empty-state">
        <CardGlyph />
        <h2>Tu colección está vacía</h2>
        <p>Agregá una carta con el set y el número impresos al pie.</p>
        <button className="button secondary" onClick={() => open({ type: 'new' })}>Cargar mi primera carta</button>
      </div>}
      {dialog?.type === 'new' && <Modal title="Agregar carta" onClose={() => open(null)} busy={saving}>
        <CardForm sets={sets} preferredLanguage={preferences.cardLanguage} failure={failure} saving={saving} onClose={() => open(null)} onSubmit={input => {
          submit('/collection', 'POST', () => ({ ...input, quantity: Number(input.quantity), referenceCents: parsePrice(input.price) }), 'Carta agregada a tu colección.');
        }} />
      </Modal>}
      {dialog?.type === 'edit' && selected && <Modal title="Editar carta" onClose={() => open(null)} busy={saving}>
        <CardForm card={selected} sets={sets} failure={failure} saving={saving} onClose={() => open(null)} onSubmit={input => {
          submit(`/collection/${selected.id}`, 'PATCH', () => ({ name: input.name, referenceCents: parsePrice(input.price) }), 'Cambios guardados.');
        }} />
      </Modal>}
      {dialog?.type === 'detail' && selected && <Modal title={selected.name} onClose={() => open(null)} busy={saving}>
        <CardDetails card={selected} onEdit={() => open({ type: 'edit', id: selected.id })} failure={failure} saving={saving}
          onMove={(kind, quantity) => submit(`/collection/${selected.id}/movements`, 'POST', { kind, quantity }, {
            add: 'Copias agregadas a tu colección.', remove: 'Copias quitadas de tu colección.', sale: 'Venta registrada en tu colección.',
          }[kind])} />
      </Modal>}
    </>
  );
}
