import React, { useMemo, useRef, useState } from 'react';
import { ArrowDownUp, ChevronRight, Plus, Search } from 'lucide-react';
import { api, date, finishLabel, number, parsePrice } from './api.js';
import { referenceEstimate } from '../shared/card-price.js';
import { PriceBreakdown, priceText } from './prices.jsx';
import { CardArt, Failure, Modal } from './ui.jsx';

const languageLabels = {
  EN: 'Inglés', ES: 'Español', FR: 'Francés', ZH: 'Chino', KO: 'Coreano', JA: 'Japonés', OTRO: 'Otro',
};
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
            <option value="name">Por nombre</option>
            <option value="quantity">Más copias</option>
            <option value="price">Mayor precio</option>
          </select>
        </label>
      </div>
    </div>
  );
}

function CardRow({ card, setName, onOpen }) {
  return (
    <li>
      <button className="card-row" onClick={onOpen}>
        <CardArt id={card.imageId} setCode={card.setCode} />
        <span className="card-text">
          <strong>{card.name}</strong>
          <span>{setName} · {card.setCode}-{card.number} · {finishLabel[card.finish]} · {card.language}</span>
        </span>
        <span className="card-numbers">
          <span>{number.format(card.quantity)} {card.quantity === 1 ? 'copia' : 'copias'}</span>
          <strong>{priceText(referenceEstimate(card), 'Sin precio')}</strong>
        </span>
        <ChevronRight size={16} className="row-chevron" aria-hidden="true" />
      </button>
    </li>
  );
}

function CardForm({ card, sets, saving, failure, onSubmit, onClose }) {
  const [input, update] = useState(() => card ? {
    ...card, price: card.referenceCents === null ? '' : String(card.referenceCents / 100).replace('.', ','),
  } : { ...initialCard, setCode: sets[0].code });
  const replace = key => e => update(previous => ({ ...previous, [key]: e.target.value }));
  return (
    <form className="form-stack" onSubmit={e => { e.preventDefault(); onSubmit(input); }}>
      <label>Nombre de la carta<input autoFocus required maxLength={120} value={input.name} onChange={replace('name')} /></label>
      {!card && <>
        <div className="fields">
          <label>Set<select value={input.setCode} onChange={replace('setCode')}>
            {sets.map(set => <option key={set.code} value={set.code}>{set.name}</option>)}
          </select></label>
          <label>Número de coleccionista<input required placeholder="021" maxLength={28} value={input.number} onChange={replace('number')} /></label>
        </div>
        <div className="fields">
          <label>Acabado<select value={input.finish} onChange={replace('finish')}>
            {variants.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <label>Idioma<select value={input.language} onChange={replace('language')}>
            {Object.entries(languageLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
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
        <button className="button primary" disabled={saving}>{saving ? 'Guardando…' : card ? 'Guardar cambios' : 'Agregar carta'}</button>
      </div>
    </form>
  );
}

function CardDetails({ card, onEdit, onMove, saving, failure }) {
  const [kind, setKind] = useState('add');
  const [quantity, setQuantity] = useState('1');
  const [confirming, setConfirming] = useState(false);
  const quote = card.riftHuntPrice;
  const labels = { add: 'Agregar copias', remove: 'Quitar copias', sale: 'Marcar como vendidas' };
  return (
    <div className="form-stack">
      <div className="detail-card">
        <CardArt id={card.imageId} setCode={card.setCode} eager />
        <div>
          <strong>{card.setCode}-{card.number} · {finishLabel[card.finish]}</strong>
          <p>{languageLabels[card.language]} · {number.format(card.quantity)} en tu colección</p>
        </div>
      </div>
      <div className="detail-price">
        <div>
          <span>{quote ? 'Listed Median · USD' : 'Referencia manual · USD'}</span>
          <strong>{priceText(quote ? quote.listedMedian : card.referenceCents)}</strong>
          {!quote && card.referenceAt && <small>{date.format(new Date(card.referenceAt))}</small>}
        </div>
        <button className="button secondary compact" onClick={onEdit} disabled={saving || confirming}>Editar carta</button>
      </div>
      {quote && <PriceBreakdown quote={quote} referenceCents={card.referenceCents} />}
      <form className="form-stack" onSubmit={e => {
        e.preventDefault();
        if (kind !== 'add' && !confirming) setConfirming(true);
        else onMove(kind, Number(quantity));
      }}>
        <div className="fields">
          <label>Movimiento<select disabled={saving || confirming} value={kind} onChange={e => setKind(e.target.value)}>
            {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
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
          <button className="button primary" disabled={saving || (kind === 'add' && card.quantity >= 9999)}>
            {saving ? 'Guardando…' : confirming ? 'Confirmar movimiento' : labels[kind]}
          </button>
        </div>
      </form>
    </div>
  );
}

export function Collection({ inventory, onInventory, onExpired }) {
  const { cards } = inventory;
  const sets = inventory.sets ?? inventory.summary.sets;
  const [query, setQuery] = useState('');
  const [setCode, changeSet] = useState('');
  const [finish, changeFinish] = useState('');
  const [order, setOrder] = useState('name');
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
        <CardForm sets={sets} failure={failure} saving={saving} onClose={() => open(null)} onSubmit={input => {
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
