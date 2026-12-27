import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { bySet } from '../shared/collection-order.js';
import { ArrowDownUp, ChevronRight, Download, LayoutGrid, List, Minus, Plus, Search, Share2 } from 'lucide-react';
import { api, finishLabel, number } from './api.js';
import { cardLanguages as languageLabels, collectionOrders, collectionViews, defaultPreferences } from '../shared/account.js';
import { referenceEstimate, referenceValuation } from '../shared/card-price.js';
import { HiMarketBreakdown, hiMarketQuote, HiMarketSource, PriceBreakdown, priceText } from './prices.jsx';
import { CardArt, CardGlyph, CardGridTile, Failure, Modal } from './ui.jsx';
import { canShareJpgs, createCardRequest, startDownload } from './deck-export.js';

const variants = Object.entries(finishLabel);
const viewIcons = { list: List, grid: LayoutGrid };

function searchable(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function readCollectionPosition() {
  const top = Math.max(0, window.scrollY);
  if (top === 0) return { top };
  for (const row of document.querySelectorAll('[data-collection-card]')) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom > 0) return { top, cardId: row.dataset.collectionCard, offset: rect.top };
  }
  return { top };
}

function Filters({ query, setCode, finish, sets, order, onChange }) {
  return (
    <div className="filters">
      <label className="search">
        <Search size={19} aria-hidden="true" />
        <span className="sr-only">Buscar cartas</span>
        <input type="search" placeholder="Buscar por nombre o código" value={query} onChange={e => onChange({ query: e.target.value })} />
      </label>
      <div className="filter-row">
        <label className="select-chip">
          <span className="sr-only">Filtrar por set</span>
          <select value={setCode} onChange={e => onChange({ setCode: e.target.value })}>
            <option value="">Todos los sets</option>
            {sets.map(set => <option key={set.code} value={set.code}>{set.name}</option>)}
          </select>
        </label>
        <label className="select-chip">
          <span className="sr-only">Filtrar por acabado</span>
          <select value={finish} onChange={e => onChange({ finish: e.target.value })}>
            <option value="">Acabado</option>
            {variants.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="select-chip sort">
          <ArrowDownUp size={15} aria-hidden="true" />
          <span className="sr-only">Ordenar cartas</span>
          <select value={order} onChange={e => onChange({ order: e.target.value })}>
            {Object.entries(collectionOrders).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

function displayPrice(card, localized) {
  const valuation = referenceValuation(card, localized);
  if (valuation) {
    const labels = { listedMedian: 'Listed Median', market: 'Market Price', hiMarket: localized?.label, manual: 'Referencia manual' };
    return { amount: priceText(valuation.cents), label: labels[valuation.source], localized: valuation.source === 'hiMarket' };
  }
  const englishReference = card.englishPrice?.listedMedian ?? card.englishPrice?.market;
  if (englishReference != null) {
    const metric = card.englishPrice.listedMedian != null ? 'Listed Median' : 'Market Price';
    return { amount: priceText(englishReference), label: metric + ' · referencia en inglés', english: true };
  }
  return { amount: 'Sin precio' };
}

function CollectionCard({ card, setName, onOpen, view }) {
  const localized = hiMarketQuote(card.hiMarketPrices, card.language, card.finish);
  const price = displayPrice(card, localized);
  const copies = `${number.format(card.quantity)} ${card.quantity === 1 ? 'copia' : 'copias'}`;
  const variant = `${finishLabel[card.finish]} · ${languageLabels[card.language]}`;
  const attribution = price.localized && <p className="price-source collection-row-source"><HiMarketSource reference={localized} /></p>;
  if (view === 'grid') return <CardGridTile card={card} onClick={onOpen} attribution={attribution} collectionCardId={card.id}>
    <div><span>{card.setCode}-{card.number}</span><strong>{copies}</strong></div>
    <div><span>{variant}</span></div>
    <div><span>{price.english ? 'Ref. en inglés' : price.localized ? 'USD estimado' : 'Por unidad'}</span><strong>{price.amount}</strong></div>
  </CardGridTile>;

  return (
    <li className="collection-row" data-collection-card={card.id}>
      <button className="card-row" aria-haspopup="dialog" onClick={onOpen}>
        <CardArt id={card.imageId} setCode={card.setCode} sharp />
        <span className="card-text">
          <strong>{card.name}</strong>
          <span>{setName} · {card.setCode}-{card.number} · {variant}</span>
        </span>
        <span className="card-numbers">
          <span>{copies}</span>
          <strong>{price.amount}</strong>
          {price.english && <small>Ref. en inglés</small>}
          {price.localized && <small>USD estimado</small>}
        </span>
        <ChevronRight size={16} className="row-chevron" aria-hidden="true" />
      </button>
      {attribution}
    </li>
  );
}

const rarityLabels = { common: 'Común', uncommon: 'Poco común', rare: 'Rara', epic: 'Épica', showcase: 'Showcase' };

function CardRequestActions({ card: { name, setCode, number, imageId }, children }) {
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const request = useRef(null);
  const shareAvailable = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
  const prepare = useCallback(() => {
    request.current ??= createCardRequest({ name, setCode, number, imageId }).catch(error => {
      request.current = null;
      throw error;
    });
    return request.current;
  }, [name, setCode, number, imageId]);

  useEffect(() => {
    if (!shareAvailable) return;
    let active = true;
    prepare().then(jpg => {
      if (active) setFile(jpg);
    }).catch(() => {
      if (active) setFailure('No pudimos preparar el JPG. Probá descargarlo.');
    });
    return () => { active = false; };
  }, [prepare, shareAvailable]);

  async function share() {
    setBusy(true);
    setFailure('');
    try {
      await navigator.share({ files: [file] });
    } catch (error) {
      if (error.name !== 'AbortError') setFailure('No se pudo compartir. Podés descargar el JPG y adjuntarlo en WhatsApp.');
    } finally {
      setBusy(false);
    }
  }

  async function download() {
    setBusy(true);
    setFailure('');
    try {
      const jpg = await prepare();
      setFile(jpg);
      const url = URL.createObjectURL(jpg);
      startDownload({ url, name: jpg.name });
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      setFailure('No pudimos preparar el JPG.');
    } finally {
      setBusy(false);
    }
  }

  const canShare = file && canShareJpgs([file]);
  return <>
    <div className="preview-actions">
      {children}
      {shareAvailable && (!file || canShare) && <button type="button" className="button secondary compact"
        disabled={!canShare || busy} onClick={share}><Share2 size={15} aria-hidden="true" /> Compartir</button>}
      <button type="button" className="button secondary compact" disabled={busy} onClick={download}>
        <Download size={15} aria-hidden="true" /> Descargar JPG
      </button>
    </div>
    {failure && <Failure>{failure}</Failure>}
  </>;
}

export function CardPreview({ card, variants = [], onClose, onMove, saving = false, failure }) {
  const [index, setIndex] = useState(0);
  const [showPrices, setShowPrices] = useState(false);
  const [source, setSource] = useState(0);
  const owned = variants[index];
  const quote = owned?.riftHuntPrice ?? (!owned ? card.catalogPrice : null);
  const localized = owned && hiMarketQuote(owned.hiMarketPrices, owned.language, owned.finish);
  const price = owned ? displayPrice(owned, localized)
    : quote ? displayPrice({ riftHuntPrice: quote }, null) : null;
  const sources = [
    quote && { label: 'TCGplayer', content: <PriceBreakdown quote={quote} referenceCents={owned?.referenceCents} showListedMedian /> },
    localized && { label: 'HiMarket', content: <HiMarketBreakdown reference={localized} /> },
    owned?.englishPrice && { label: 'Inglés (referencia)', content: <PriceBreakdown quote={owned.englishPrice} referenceCents={owned.referenceCents} showListedMedian /> },
  ].filter(Boolean);
  const total = card.estimatedCents ?? ((owned && referenceEstimate(owned)) ?? 0) * card.quantity;
  const canAdd = owned && (!owned.availableFinishes?.length || owned.availableFinishes.includes(owned.finish));
  return <Modal title={card.name} onClose={onClose} busy={saving} className="card-preview">
    <div className="preview-pane">
      {showPrices && sources.length ? <div className="preview-prices">
        {sources.length > 1 && <select aria-label="Fuente de precios" value={source} onChange={event => setSource(Number(event.target.value))}>
          {sources.map(({ label }, i) => <option key={label} value={i}>{label}</option>)}
        </select>}
        {sources[source]?.content}
      </div> : <figure className={card.landscape ? 'preview-art landscape' : 'preview-art'}>
        <CardArt id={card.imageId} setCode={card.setCode} full eager alt={`Carta de ${card.name}`} />
      </figure>}
    </div>
    <div className="preview-footer">
      <p className="preview-caption">{[card.setCode + '-' + card.number, rarityLabels[card.rarity?.toLowerCase()] ?? card.rarity,
        owned ? languageLabels[owned.language] : quote ? 'Inglés' : null].filter(Boolean).join(' · ')}</p>
      {variants.length > 1 && <select className="preview-variant" aria-label="Variante" value={index} onChange={event => {
        setIndex(Number(event.target.value));
        setShowPrices(false);
        setSource(0);
      }}>{variants.map((variant, i) => <option key={variant.id} value={i}>
        {finishLabel[variant.finish]} · {languageLabels[variant.language]} · {variant.quantity} cop.
      </option>)}</select>}
      {onMove && owned && <div className="preview-stepper">
        <button type="button" className="icon-button" aria-label="Quitar una copia" disabled={saving || !owned.quantity} onClick={() => onMove('remove')}><Minus size={18} /></button>
        <output aria-label="Cantidad en colección">{number.format(owned.quantity)}</output>
        <button type="button" className="icon-button" aria-label="Agregar una copia" disabled={saving || !canAdd || owned.quantity >= 9999} onClick={() => onMove('add')}><Plus size={18} /></button>
      </div>}
      <div className="collection-card-stats preview-value">
        <div><span>Por unidad</span><strong>{price?.amount ?? 'Sin precio'}</strong>
          {price?.label && <small>{price.label}{!owned && quote ? ' · ref. inglés' : ''}</small>}
          {localized && price.localized && <small className="price-source"><HiMarketSource reference={localized} /></small>}</div>
        <div><span>Total{!onMove ? ` · ${number.format(card.quantity)} cop.` : ''}</span><strong>{priceText(total)}</strong>
          {card.unpricedCopies > 0 && <small>{number.format(card.unpricedCopies)} sin precio</small>}</div>
      </div>
      <CardRequestActions key={card.imageId ?? card.setCode + '-' + card.number} card={card}>
        {sources.length > 0 && <button type="button" className="button secondary compact" aria-expanded={showPrices}
          onClick={() => setShowPrices(open => !open)}>{showPrices ? 'Ver carta' : 'Otros precios'}</button>}
      </CardRequestActions>
      {failure && <Failure>{failure}</Failure>}
    </div>
  </Modal>;
}

export function Collection({ inventory, filters, position, onFilters, onInventory, onExpired, onViewSaved, preferences = defaultPreferences }) {
  const { cards } = inventory;
  const sets = inventory.sets ?? inventory.summary.sets;
  const { query, setCode, finish } = filters;
  const order = filters.order ?? preferences.collectionOrder;
  const [savingView, setSavingView] = useState(null);
  const [viewFailure, setViewFailure] = useState('');
  const [opened, setOpened] = useState(null);
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const operation = useRef(null);
  const view = savingView ?? preferences.collectionView;
  const selected = opened && (cards.find(card => card.id === opened.id) ?? opened);
  const setNames = Object.fromEntries(sets.map(set => [set.code, set.name]));
  useLayoutEffect(() => {
    const anchor = position?.cardId && document.querySelector(`[data-collection-card="${CSS.escape(position.cardId)}"]`);
    const top = anchor ? window.scrollY + anchor.getBoundingClientRect().top - position.offset : position?.top ?? 0;
    window.scrollTo(0, top);
  }, [position]);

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

  async function changeView(collectionView) {
    if (savingView || collectionView === view) return;
    setSavingView(collectionView);
    setViewFailure('');
    try {
      const { preferences } = await api('/preferences/collection-view', { method: 'PUT', body: { collectionView } });
      onViewSaved(preferences.collectionView);
    } catch (error) {
      if (error.status === 401) onExpired();
      else setViewFailure(error.message);
    } finally {
      setSavingView(null);
    }
  }

  function open(card) {
    setFailure('');
    operation.current = null;
    setOpened(card);
  }

  async function move(kind) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setFailure('');
    try {
      if (operation.current?.kind !== kind) operation.current = { kind, id: crypto.randomUUID() };
      const result = await api(`/collection/${selected.id}/movements`, {
        method: 'POST', body: { kind, quantity: 1, operationId: operation.current.id },
      });
      onInventory(result);
      operation.current = null;
      setOpened(result.card);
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
      <div className="page-title page-title-centered"><h1>Mi colección</h1></div>
      <div className="collection-view-switch" role="group" aria-label="Vista de la colección">
        {Object.entries(collectionViews).map(([key, label]) => {
          const Icon = viewIcons[key];
          return <button key={key} type="button" className="button secondary compact" aria-pressed={view === key}
            disabled={Boolean(savingView)} onClick={() => void changeView(key)}><Icon size={16} aria-hidden="true" /> {label}</button>;
        })}
      </div>
      {viewFailure && <Failure>{viewFailure}</Failure>}
      {cards.length ? <>
        <Filters {...filters} sets={sets} order={order} onChange={onFilters} />
        <div className="section-heading"><h2>Cartas</h2><span>{number.format(shown.length)} {shown.length === 1 ? 'variante' : 'variantes'}</span></div>
        {shown.length ? <ul className={view === 'grid' ? 'catalog-grid' : 'card-list'} aria-label="Cartas de mi colección">
          {shown.map(card => <CollectionCard key={card.id} card={card} view={view} setName={setNames[card.setCode]} onOpen={() => open(card)} />)}
        </ul> : <div className="empty-state"><Search size={27} /><h2>No encontramos cartas</h2><button className="button secondary"
          onClick={() => onFilters({ query: '', setCode: '', finish: '' })}>Limpiar filtros</button></div>}
      </> : <div className="empty-state">
        <CardGlyph />
        <h2>Tu colección está vacía</h2>
        <p>Usá el escáner para sumar tu primera carta.</p>
      </div>}
      {selected && <CardPreview card={selected} variants={[selected]} onClose={() => open(null)}
        saving={saving} failure={failure} onMove={move} />}
    </>
  );
}
