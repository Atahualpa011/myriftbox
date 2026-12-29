import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookCopy, ChevronRight, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import './decks.css';
import { api, number } from './api.js';
import { CardPreview } from './collection.jsx';
import { DeckExport } from './deck-export.jsx';
import { deckSections } from './deck-export.js';
import { CardArt, Failure, Modal } from './ui.jsx';

const issues = { invalid: 'Revisá el formato', ambiguous: 'Hay varias coincidencias. Usá el código de la carta.', unknown: 'Sin coincidencia en el catálogo' };
const formats = { list: 'Lista', code: 'Código', link: 'Enlace' };

function DeckProgress({ totals }) {
  return <span className="deck-progress">
    <progress value={totals.owned} max={totals.required || 1} aria-label="Copias cubiertas por tu colección" />
    <span><strong>{number.format(totals.owned)}/{number.format(totals.required)}</strong> copias · {number.format(totals.missing)} faltantes
      {totals.pending > 0 && <> · {number.format(totals.pending)} sin resolver</>}
    </span>
  </span>;
}

function DeckCardPreview({ row, inventory, onClose, onExpired }) {
  const [card, setCard] = useState(null);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const [setCode, cardNumber] = row.code.split('-');
    api(`/collection/catalog?set=${encodeURIComponent(setCode)}`, { signal: controller.signal }).then(({ cards }) => {
      if (controller.signal.aborted) return;
      const matches = cards.filter(card => row.imageId ? card.id === row.imageId : card.number === cardNumber);
      if (matches.length === 1) setCard(matches[0]);
      else setFailure('Esta impresión no está disponible en el catálogo.');
    }).catch(error => {
      if (controller.signal.aborted) return;
      if (error.status === 401) onExpired();
      else setFailure(error.message);
    });
    return () => controller.abort();
  }, [attempt, onExpired, row]);

  if (card) return <CardPreview card={card} variants={inventory.filter(variant => card.variantIds.includes(variant.id))} onClose={onClose} />;
  return <Modal title={row.name} onClose={onClose}>
    {failure ? <><Failure>{failure}</Failure><button type="button" className="button secondary" onClick={() => {
      setFailure('');
      setAttempt(value => value + 1);
    }}>Reintentar</button></> : <p role="status">Cargando ficha…</p>}
  </Modal>;
}

function DeckCards({ rows, compact = false, onOpenCard }) {
  return <div className="deck-sections">
    {Object.entries(deckSections).map(([section, label]) => {
      const cards = rows.filter(row => row.section === section);
      if (!cards.length) return null;
      return <section key={section}>
        <h3>{label}</h3>
        <ul className="deck-cards">
          {cards.map((row, index) => {
            const canOpen = !row.issue && row.code;
            const Row = canOpen ? 'button' : 'div';
            return <li key={`${row.code ?? row.input}-${index}`}><Row className="deck-card-row"
              {...(canOpen ? { type: 'button', onClick: event => onOpenCard(row, event.currentTarget),
                'aria-label': `Ver ficha de ${row.name} · ${row.code}` } : {})}>
              {!compact && row.imageId && <CardArt id={row.imageId} setCode={row.code?.split('-')[0]} />}
              <span className="deck-card-name"><strong>{row.name || row.input}</strong>
                {(row.issue || row.code) && <small>{[row.code, issues[row.issue]].filter(Boolean).join(' · ')}</small>}
              </span>
              <span className={row.missing ? 'deck-card-count deck-missing' : 'deck-card-count'}>
                {row.issue ? row.quantity && `×${number.format(row.quantity)}` : `${number.format(row.owned)}/${number.format(row.quantity)}`}
                {row.missing > 0 && <small>Faltan {number.format(row.missing)}</small>}
              </span>
              {canOpen && <ChevronRight size={16} aria-hidden="true" />}
            </Row></li>;
          })}
        </ul>
      </section>;
    })}
  </div>;
}

function DeckEditor({ deck, onOpenCard, onClose, onSaved, onExpired }) {
  const [id] = useState(() => deck?.id ?? crypto.randomUUID());
  const [name, setName] = useState(deck?.name ?? '');
  const initialFormat = deck?.format ?? 'list';
  const [format, setFormat] = useState(initialFormat);
  const [sources, setSources] = useState({ [initialFormat]: deck?.source ?? '' });
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const source = sources[format] ?? '';

  function changeSource(event) {
    setSources({ ...sources, [format]: event.target.value });
    setPreview(null);
    setFailure('');
  }

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    try {
      if (preview) {
        const body = { name, source: preview.source ?? source };
        const result = deck ? await api(`/decks/${id}`, { method: 'PATCH', body })
          : await api('/decks', { method: 'POST', body: { ...body, id } });
        onSaved(result.deck);
      } else {
        const checked = await api('/decks/preview', { method: 'POST', body: { format, source } });
        if (checked.suggestedName) setName(current => current.trim() ? current : checked.suggestedName);
        setPreview(checked);
      }
    } catch (error) {
      if (error.status === 401) onExpired();
      else setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }

  return <Modal title={deck ? 'Editar mazo' : 'Importar mazo'} onClose={onClose} busy={busy}>
    <form className="form-stack" onSubmit={submit}>
      <label>Nombre<input value={name} onChange={event => setName(event.target.value)} maxLength={80}
        required={format !== 'link' || Boolean(preview)} disabled={busy} autoFocus /></label>
      <fieldset className="deck-format" disabled={busy}>
        <legend>Formato de importación</legend>
        <div>{Object.entries(formats).map(([value, label]) => <label key={value}>
          <input type="radio" name="deck-format" value={value} checked={format === value} onChange={() => {
            setFormat(value);
            setPreview(null);
            setFailure('');
          }} /><span>{label}</span>
        </label>)}</div>
      </fieldset>
      {format === 'list' ? <label>Lista de cartas<textarea rows={5} maxLength={10000} value={source} required
        placeholder={'3 OGN-001\n6 Fury Rune'} disabled={busy} onChange={changeSource} /></label>
        : <label>{format === 'link' ? 'Enlace de Piltover Archive' : 'Código del mazo'}
          <input value={source} maxLength={format === 'link' ? 1024 : 2062} required inputMode={format === 'link' ? 'url' : 'text'}
            placeholder={format === 'link' ? 'https://piltoverarchive.com/decks/…' : undefined}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={busy} onChange={changeSource} />
        </label>}
      {preview && <section className="deck-preview" aria-label="Vista previa del mazo">
        <DeckProgress totals={preview.totals} />
        <DeckCards rows={preview.rows} compact onOpenCard={onOpenCard} />
      </section>}
      {failure && <Failure>{failure}</Failure>}
      <div className="form-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancelar</button>
        <button className="button primary" disabled={busy}>{busy ? 'Procesando…' : preview ? 'Guardar mazo' : 'Vista previa'}</button>
      </div>
    </form>
  </Modal>;
}

function countRunesAsOwned(deck) {
  if (!deck) return deck;
  let covered = 0;
  const rows = deck.rows.map(row => {
    if (row.section !== 'runes' || !(row.missing > 0)) return row;
    covered += row.missing;
    return { ...row, owned: row.quantity, missing: 0 };
  });
  return { ...deck, rows, totals: { ...deck.totals, owned: deck.totals.owned + covered, missing: deck.totals.missing - covered } };
}

export function Decks({ inventory, onExpired, runesOwned, onRunesSaved }) {
  const [decks, setDecks] = useState(null);
  const [id, setId] = useState(null);
  const [filter, setFilter] = useState('all');
  const [editor, setEditor] = useState('');
  const [selected, setSelected] = useState(null);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [savingRunes, setSavingRunes] = useState(false);
  const [runesError, setRunesError] = useState('');
  const original = decks?.find(item => item.id === id);
  const deck = runesOwned ? countRunesAsOwned(original) : original;

  function openCard(row, trigger) {
    setSelected({ row, trigger });
  }

  function closeCard() {
    setSelected(null);
    requestAnimationFrame(() => selected.trigger.focus({ preventScroll: true }));
  }

  async function toggleRunes(runesOwned) {
    setSavingRunes(true);
    setRunesError('');
    try {
      const { preferences } = await api('/preferences', { method: 'PATCH', body: { runesOwned } });
      onRunesSaved(preferences.runesOwned);
    } catch (error) {
      if (error.status === 401) onExpired();
      else setRunesError(error.message);
    } finally {
      setSavingRunes(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    api('/decks', { signal: controller.signal }).then(result => setDecks(result.decks)).catch(error => {
      if (controller.signal.aborted) return;
      if (error.status === 401) onExpired();
      else setFailure(error.message);
    });
    return () => controller.abort();
  }, [attempt, onExpired]);

  function open(id) {
    setId(id);
    setFilter('all');
  }

  function saved(result) {
    setDecks(current => [result, ...current.filter(item => item.id !== result.id)]);
    open(result.id);
    setEditor('');
  }

  async function remove() {
    setBusy(true);
    try {
      await api(`/decks/${deck.id}`, { method: 'DELETE' });
      setDecks(current => current.filter(item => item.id !== deck.id));
      setEditor('');
      open(null);
    } catch (error) {
      if (error.status === 401) onExpired();
      else setFailure(error.message);
    } finally {
      setBusy(false);
    }
  }

  const rows = deck?.rows.filter(row => filter === 'all' || (filter === 'missing' ? row.missing > 0 : row.issue));

  return <>
    <div className="page-title page-title-centered">
      <h1>Mazos</h1>
      {decks && !deck && <button className="button primary" onClick={() => setEditor('import')}><Plus size={18} /> Importar mazo</button>}
    </div>
    {!decks && (failure
      ? <><Failure>{failure}</Failure><button className="button secondary" onClick={() => { setFailure(''); setAttempt(attempt + 1); }}>Reintentar</button></>
      : <p role="status">Cargando mazos…</p>)}
    {decks?.length === 0 && <section className="empty-state"><BookCopy size={30} aria-hidden="true" /><h2>Todavía no tenés mazos</h2>
      <p>Importá una lista, un código o un enlace para ver qué cartas te faltan.</p></section>}
    {decks?.length > 0 && !deck && <ul className="deck-list">
      {decks.map(item => <li key={item.id}><button type="button" onClick={() => open(item.id)}>
        <span><strong>{item.name}</strong><DeckProgress totals={runesOwned ? countRunesAsOwned(item).totals : item.totals} /></span><ChevronRight size={18} aria-hidden="true" />
      </button></li>)}
    </ul>}
    {deck && <section className="deck-detail" aria-label={deck.name}>
      <div className="deck-toolbar">
        <button type="button" className="button secondary" onClick={() => open(null)}><ArrowLeft size={17} aria-hidden="true" /> Todos los mazos</button>
        <button type="button" className="button secondary" disabled={savingRunes} onClick={() => setEditor('export')}><Download size={17} aria-hidden="true" /> Exportar</button>
      </div>
      <header><h2>{deck.name}</h2><div>
        <button type="button" className="icon-button" aria-label="Editar mazo" onClick={() => setEditor('edit')}><Pencil size={18} /></button>
        <button type="button" className="icon-button" aria-label="Eliminar mazo" onClick={() => { setFailure(''); setEditor('delete'); }}><Trash2 size={18} /></button>
      </div></header>
      <DeckProgress totals={deck.totals} />
      <label className="deck-runes-toggle"><input type="checkbox" role="switch" checked={runesOwned} disabled={savingRunes}
        onChange={event => toggleRunes(event.target.checked)} /> Contar runas como obtenidas</label>
      {runesError && <Failure>{runesError}</Failure>}
      <div className="deck-filters" aria-label="Filtrar cartas">
        <button type="button" className="button secondary" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>Todas</button>
        <button type="button" className="button secondary" aria-pressed={filter === 'missing'} onClick={() => setFilter('missing')}>Faltantes</button>
        {deck.totals.pending > 0 && <button type="button" className="button secondary" aria-pressed={filter === 'pending'} onClick={() => setFilter('pending')}>Sin resolver</button>}
      </div>
      {rows.length ? <DeckCards rows={rows} onOpenCard={openCard} /> : <p>{deck.totals.pending ? 'Las cartas identificadas están cubiertas.' : 'Tenés todas las cartas del mazo.'}</p>}
    </section>}
    {(editor === 'import' || editor === 'edit') && <DeckEditor deck={editor === 'edit' ? original : null}
      onOpenCard={openCard} onClose={() => setEditor('')} onSaved={saved} onExpired={onExpired} />}
    {editor === 'export' && <DeckExport deck={deck} onClose={() => setEditor('')} />}
    {editor === 'delete' && <Modal title="Eliminar mazo" busy={busy} onClose={() => setEditor('')}>
      <div className="form-stack"><p>¿Querés eliminar «{deck.name}»?</p>
        {failure && <Failure>{failure}</Failure>}
        <div className="form-actions">
          <button className="button secondary" disabled={busy} onClick={() => setEditor('')}>Cancelar</button>
          <button className="button primary" disabled={busy} onClick={remove}>{busy ? 'Eliminando…' : 'Eliminar mazo'}</button>
        </div>
      </div>
    </Modal>}
    {selected && <DeckCardPreview row={selected.row} inventory={inventory} onExpired={onExpired} onClose={closeCard} />}
  </>;
}
