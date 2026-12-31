import React, { useEffect, useId, useRef, useState } from 'react';
import { ClipboardCopy, Download, FileText, Image as ImageIcon, Printer, Share2 } from 'lucide-react';
import { number } from './api.js';
import { canShareJpgs, exportFilename, exportJpgBundle, exportPlan, gridRows, proxyCopyLimit, proxyPageSize, requestKey, startDownload } from './deck-export.js';
import { exportDeckCode, exportDeckList } from './deck-export-text.js';
import { Failure, Modal } from './ui.jsx';

const options = [
  { value: 'deck', title: 'Mazo completo en PDF', description: 'Todas las secciones y copias del mazo.', icon: FileText },
  { value: 'missing', title: 'Faltantes en PDF', description: 'Solo las copias que te faltan para completar el mazo.', icon: Printer },
  { value: 'jpg', title: 'Faltantes en JPG', description: 'Hasta nueve cartas distintas por imagen, con cantidades para compartir.', icon: ImageIcon },
  { value: 'text', title: 'Lista o código del mazo', description: 'Copiá el mazo para importarlo en otra app.', icon: ClipboardCopy },
];

function GridPreview({ count }) {
  return <div className="export-grid" aria-hidden="true">
    {gridRows(Math.min(count, proxyPageSize)).map((columns, index) => <div key={index}>
      {Array.from({ length: columns }, (_, cell) => <span key={cell} />)}
    </div>)}
  </div>;
}

function DeckTextExport({ deck }) {
  const [format, setFormat] = useState('list');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const field = useRef(null);
  const labelId = useId();
  const isList = format === 'list';
  const value = isList ? exportDeckList(deck) : code;
  const title = isList ? 'Lista del mazo' : 'Código del mazo';

  useEffect(() => {
    if (isList || code) return;
    let current = true;
    exportDeckCode(deck).then(result => {
      if (current) setCode(result);
    }).catch(cause => {
      if (current) setError(cause instanceof TypeError ? 'No pudimos cargar el generador. Probá de nuevo o exportá la lista.' : cause.message);
    });
    return () => { current = false; };
  }, [deck, isList, code]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(isList ? 'Lista copiada.' : 'Código copiado.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setFeedback('Usá Copiar en el menú del texto seleccionado.');
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([value, '\n'], { type: 'text/plain;charset=utf-8' }));
    startDownload({ url, name: exportFilename(deck.name, isList ? 'lista.txt' : 'codigo.txt') });
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="export-text" aria-label="Exportar lista o código">
    <fieldset className="deck-format export-layout">
      <legend>Formato de texto</legend>
      <div>{[['list', 'Lista de texto'], ['code', 'Código']].map(([id, label]) => <label key={id}>
        <input type="radio" name="export-text-format" value={id} checked={format === id} onChange={() => {
          setFormat(id);
          setFeedback('');
          setError('');
        }} /><span>{label}</span>
      </label>)}</div>
    </fieldset>
    {!isList && !code && (error ? <Failure>{error}</Failure> : <p role="status">Generando código…</p>)}
    {value && <>
      <label><span id={labelId}>{title}</span><textarea ref={field} aria-labelledby={labelId} readOnly rows={isList ? 6 : 3} value={value} /></label>
      <div className="export-text-actions">
        <button type="button" className="button primary" onClick={copy}><ClipboardCopy size={16} aria-hidden="true" /> {isList ? 'Copiar lista' : 'Copiar código'}</button>
        <button type="button" className="button secondary" onClick={download}><Download size={16} aria-hidden="true" /> Descargar TXT</button>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </>}
  </section>;
}

function JpgActions({ downloads }) {
  const [sharing, setSharing] = useState(false);
  const [failure, setFailure] = useState('');
  const panel = useRef(null);
  const photos = downloads.filter(item => item.file);
  const archive = downloads.find(item => !item.file);
  const files = photos.map(item => item.file);
  const multiple = photos.length > 1;
  const shareAll = multiple && canShareJpgs(files);
  const shareOne = photos.map(({ file }) => canShareJpgs([file]));
  const supported = shareAll || shareOne.some(Boolean);

  useEffect(() => panel.current?.focus(), []);

  async function share(selected) {
    setFailure('');
    setSharing(true);
    try {
      await navigator.share({ files: selected });
    } catch (error) {
      if (error.name !== 'AbortError') {
        setFailure(selected.length > 1 ? 'No se pudieron compartir juntas. Probá de a una o descargalas.'
          : 'No se pudo abrir el menú para compartir. Podés descargar el JPG y adjuntarlo en WhatsApp.');
      }
    } finally {
      setSharing(false);
    }
  }

  return <section ref={panel} tabIndex={-1} className="jpg-actions" aria-label="JPG listos">
    <p>{supported ? 'Elegí WhatsApp en el menú de compartir.'
      : 'Descargá los JPG para adjuntarlos en WhatsApp desde este dispositivo.'}</p>
    {multiple && <div className="jpg-actions-batch">
      {shareAll && <button type="button" className="button primary" disabled={sharing} onClick={() => share(files)}>
        <Share2 size={16} aria-hidden="true" /> Compartir todas
      </button>}
      {archive && <a className="button secondary" href={archive.url} download={archive.name}>Todos en ZIP</a>}
    </div>}
    <ul>
      {photos.map(({ url, name, file }, index) => <li key={name}>
        <strong>{multiple ? `JPG ${index + 1}` : 'JPG listo'}</strong>
        <div>
          {shareOne[index] && <button type="button" className="button secondary" disabled={sharing}
            aria-label={multiple ? `Compartir JPG ${index + 1}` : undefined} onClick={() => share([file])}>
            <Share2 size={15} aria-hidden="true" /> Compartir
          </button>}
          <a className="button secondary" href={url} download={name} aria-label={multiple ? `Descargar JPG ${index + 1}` : 'Descargar JPG'}>
            <Download size={15} aria-hidden="true" /> Descargar
          </a>
        </div>
      </li>)}
    </ul>
    {failure && <Failure>{failure}</Failure>}
  </section>;
}

function useExportDownloads() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [downloads, setDownloads] = useState([]);
  const urls = useRef([]);
  const active = useRef(true);

  function clearUrls() {
    for (const url of urls.current) URL.revokeObjectURL(url);
    urls.current = [];
  }

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      clearUrls();
    };
  }, []);

  function clear() {
    setFailure('');
    clearUrls();
    setDownloads([]);
  }

  async function generate(makeFiles, { download = false } = {}) {
    if (busy) return;
    setBusy(true);
    clear();
    try {
      const files = await makeFiles();
      if (!active.current) return;
      const links = files.map(({ name, blob }) => {
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        return { url, name, file: blob.type === 'image/jpeg' ? new File([blob], name, { type: blob.type }) : null };
      });
      setDownloads(links);
      if (download) startDownload(links[0]);
    } catch {
      if (active.current) setFailure('No pudimos preparar el archivo. Volvé a intentar.');
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return { busy, failure, downloads, clear, generate };
}

export function CatalogJpgExport({ name, rows, onClose }) {
  const { busy, failure, downloads, generate } = useExportDownloads();
  const pages = Math.ceil(rows.length / proxyPageSize);
  return <Modal title="Exportar cartas faltantes" onClose={onClose} busy={busy}>
    <form className="form-stack deck-export" onSubmit={event => {
      event.preventDefault();
      void generate(() => exportJpgBundle(name, rows));
    }}>
      <div className="export-summary">
        <GridPreview count={rows.length} />
        <p><strong>{number.format(rows.length)} {rows.length === 1 ? 'carta' : 'cartas'}</strong> · {number.format(pages)} {pages === 1 ? 'imagen' : 'imágenes'}</p>
      </div>
      {failure && <Failure>{failure}</Failure>}
      {downloads.length > 0 && <JpgActions downloads={downloads} />}
      {downloads.length === 0 && <div className="form-actions">
        <button className="button primary" disabled={busy || !pages}>
          <Download size={17} aria-hidden="true" /> {busy ? 'Preparando…' : 'Preparar JPG'}
        </button>
      </div>}
    </form>
  </Modal>;
}

export function DeckExport({ deck, onClose }) {
  const [option, setOption] = useState('deck');
  const [layout, setLayout] = useState('list');
  const [jpgSelection, setJpgSelection] = useState(null);
  const { busy, failure, downloads, clear, generate } = useExportDownloads();
  const text = option === 'text';
  const jpg = option === 'jpg';
  const allRequests = jpg ? exportPlan(deck, 'jpg', layout).rows : [];
  const plan = text ? null : exportPlan(deck, option, layout, jpg ? jpgSelection : null);
  const proxy = !text && !jpg && layout === 'proxy';
  const tooLarge = proxy && plan.copies > proxyCopyLimit;

  function change(set, value) {
    set(value);
    clear();
  }

  function submit(event) {
    event.preventDefault();
    if (tooLarge || !plan?.pages) return;
    if (jpg) {
      void generate(() => exportJpgBundle(deck.name, plan.rows));
    } else {
      void generate(async () => {
        const { exportPdf } = await import('./deck-export-pdf.js');
        return [await exportPdf(deck, plan)];
      }, { download: true });
    }
  }

  const jpgsReady = jpg && downloads.length > 0;
  return <Modal title="Exportar mazo" onClose={onClose} busy={busy}>
    <form className="form-stack deck-export" onSubmit={submit}>
      <fieldset className="export-options" disabled={busy}>
        <legend>Qué querés exportar</legend>
        {options.map(({ value, title, description, icon: Icon }) => <label key={value} className="export-option">
          <input type="radio" name="export-option" value={value} checked={option === value} onChange={() => change(setOption, value)} />
          <span><Icon size={20} aria-hidden="true" /><span><strong>{title}</strong><small>{description}</small></span></span>
        </label>)}
      </fieldset>
      {text && <DeckTextExport deck={deck} />}
      {jpg && allRequests.length > 0 && <fieldset className="form-stack" disabled={busy}>
        <legend>Cartas para pedir</legend>
        <div className="form-actions">
          <button type="button" className="button secondary compact" aria-pressed={jpgSelection === null}
            onClick={() => change(setJpgSelection, null)}>Todas las faltantes</button>
          <button type="button" className="button secondary compact" aria-pressed={jpgSelection !== null}
            onClick={() => { if (!jpgSelection) change(setJpgSelection, new Set(allRequests.map(requestKey))); }}>Elegir cartas</button>
        </div>
        {jpgSelection && <div className="jpg-request-selection">
          <button type="button" className="button secondary compact" onClick={() => change(setJpgSelection, new Set())}>Limpiar selección</button>
          {allRequests.map(row => {
            const key = requestKey(row);
            return <label key={key}><input type="checkbox" checked={jpgSelection.has(key)} onChange={event => {
              const next = new Set(jpgSelection);
              if (event.target.checked) next.add(key); else next.delete(key);
              change(setJpgSelection, next);
            }} /><span>{row.name} {row.code && `· ${row.code}`} · ×{number.format(row.count)}</span></label>;
          })}
        </div>}
      </fieldset>}
      {!text && !jpg && <fieldset className="deck-format export-layout" disabled={busy}>
        <legend>Formato del PDF</legend>
        <div>
          <label><input type="radio" name="export-layout" value="list" checked={layout === 'list'} onChange={() => change(setLayout, 'list')} /><span>Listado compacto</span></label>
          <label><input type="radio" name="export-layout" value="proxy" checked={layout === 'proxy'} onChange={() => change(setLayout, 'proxy')} /><span>Proxies A4</span></label>
        </div>
      </fieldset>}
      {!text && <div className="export-summary" aria-live="polite">
        {jpg && plan.pages > 0 && <GridPreview count={plan.rows.length} />}
        <div>
          {plan.pages ? <p><strong>{number.format(plan.copies)} {plan.copies === 1 ? 'copia' : 'copias'}</strong> · {number.format(plan.pages)} {jpg ? (plan.pages === 1 ? 'imagen' : 'imágenes') : (plan.pages === 1 ? 'hoja A4' : 'hojas A4')}</p>
            : <p>{option === 'deck' ? 'El mazo no tiene copias para imprimir.' : jpgSelection && allRequests.length ? 'Elegí las cartas que querés incluir.' : 'No hay faltantes identificados.'}</p>}
          {proxy && !tooLarge && plan.pages > 0 && <small>Una carta de 63 × 88 mm por copia, con marcas de corte. Imprimí al 100%.</small>}
          {tooLarge && <small>Para más de {proxyCopyLimit} copias, elegí Listado compacto.</small>}
          {deck.totals.pending > 0 && <small>{option === 'deck' ? proxy ? 'Las líneas sin cantidad quedan en el listado compacto.' : 'Las entradas sin resolver salen marcadas para revisar.' : 'Revisá las entradas sin resolver en el mazo.'}</small>}
        </div>
      </div>}
      {failure && <Failure>{failure}</Failure>}
      {jpgsReady && <JpgActions downloads={downloads} />}
      {!jpg && downloads.length > 0 && <a className="export-download" href={downloads[0].url} download={downloads[0].name}>Descargar de nuevo</a>}
      <div className="form-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cerrar</button>
        {!text && !jpgsReady && <button className="button primary" disabled={busy || tooLarge || !plan.pages}>
          <Download size={17} aria-hidden="true" /> {busy ? 'Preparando…' : jpg ? 'Preparar JPG' : 'Descargar PDF'}
        </button>}
      </div>
    </form>
  </Modal>;
}
