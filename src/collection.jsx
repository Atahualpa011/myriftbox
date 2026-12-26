import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { bySet } from '../shared/collection-order.js';
import { ArrowDownUp, ChevronRight, Download, Minus, Plus, Search, Share2 } from 'lucide-react';
import { api, finishLabel, number, parsePrice } from './api.js';
import { cardLanguages as languageLabels, cardLanguageOptions, collectionOrders, defaultPreferences, visibleCardLanguage } from '../shared/account.js';
import { collectorNumber } from '../shared/card-code.js';
import { referenceEstimate, referenceValuation } from '../shared/card-price.js';
import { HiMarketBreakdown, hiMarketQuote, HiMarketSource, PriceBreakdown, priceText } from './prices.jsx';
import { CardArt, CardGlyph, Failure, FinishField, Modal, UpcomingLegacy } from './ui.jsx';
import { canShareJpgs, createCardRequest, startDownload } from './deck-export.js';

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
          {price.localized && <small>USD estimado</small>}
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

function CardForm({ sets, saving, failure, onSubmit, onClose, preferredLanguage }) {
  const [input, update] = useState(() => ({ ...initialCard, setCode: sets[0].code, language: preferredLanguage }));
  const number = collectorNumber(input.setCode, input.number);
  const { candidates, checking } = usePrintings(input.setCode, number);
  const printing = candidates.length === 1 ? candidates[0] : candidates.find(item => item.id === input.printingId);
  const choosePrinting = candidates.length > 1;
  const finishes = printing?.finishes ?? [];
  const finish = finishes.length === 1 ? finishes[0]
    : finishes.length && !finishes.includes(input.finish) ? '' : input.finish;
  const ready = Boolean(number && !checking && (!choosePrinting || printing) && finish);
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
      <>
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
      </>
      <label>Precio de referencia por copia <span className="hint">(USD, opcional)</span>
        <input inputMode="decimal" placeholder="4,20" value={input.price} onChange={replace('price')} />
      </label>
      {failure && <Failure>{failure}</Failure>}
      <div className="form-actions">
        <button type="button" className="button secondary" disabled={saving} onClick={onClose}>Cancelar</button>
        <button className="button primary" disabled={saving || !ready}>{saving ? 'Guardando…' : 'Agregar carta'}</button>
      </div>
    </form>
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
  const selected = cards.find(card => card.id === dialog?.id) ?? dialog?.card;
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

  async function submit(path, method, input, success, keepCard = false) {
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
      if (keepCard) setDialog(current => ({ ...current, card: result.card }));
      else { setDialog(null); setNotice(success); }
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
      {dialog?.type === 'detail' && selected && <CardPreview card={selected} variants={[selected]} onClose={() => open(null)}
        saving={saving} failure={failure}
        onMove={kind => submit(`/collection/${selected.id}/movements`, 'POST', { kind, quantity: 1 }, '', true)} />}
    </>
  );
}
